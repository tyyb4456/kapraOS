import { useState, useEffect } from 'react';
import { Trash2, AlertCircle, ShoppingCart, UserPlus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { PageContainer, PageHeader } from '../../components/layout/index.ts';
import {
  Button,
  Select,
  Card,
  CardContent,
  Dialog,
  NumberInput,
  QuantityInput,
} from '../../components/ui/index.ts';
import { PartyDialog } from '../../components/khata/PartyDialog.tsx';
import { useAddToCatalog } from '../../components/products/useAddToCatalog.tsx';
import { ProductSearch } from '../../components/products/ProductSearch.tsx';
import { flattenVariants, type VariantWithProduct } from '../../components/products/variants.ts';
import { formatCurrency, roundMoney, roundQuantity } from '../../lib/formatters.ts';
import { createSale, type CreateSaleRequest } from '../../lib/api/sales.ts';
import { getProducts } from '../../lib/api/products.ts';
import { createCustomer, getCustomers } from '../../lib/api/customers.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { isOwnerRole } from '../../context/identity.ts';
import { usePrintReceipt } from '../../components/sales/usePrintReceipt.tsx';
import type { Customer, PaymentMethod, Sale } from '../../types/index.ts';

type SettlementOption = PaymentMethod | 'khata';

const OTHER_METHODS: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'jazzcash', label: 'JazzCash' },
  { value: 'easypaisa', label: 'Easypaisa' },
  { value: 'bank', label: 'Bank' },
  { value: 'card', label: 'Card' },
];

interface SaleItem {
  id: string;
  variant_id: string;
  product_name: string;
  sku: string;
  unit: string;
  quantity: number;
  unit_price: number;
  discount: number;
}

export function NewSalePage() {
  const navigate = useNavigate();
  const { user, role } = useAuth();
  const [paymentMethod, setPaymentMethod] = useState<SettlementOption>('cash');
  // null means the bill is paid in full.
  const [amountReceived, setAmountReceived] = useState<number | null>(null);
  const [customerId, setCustomerId] = useState<string>('walk_in');
  const [items, setItems] = useState<SaleItem[]>([]);
  const [discountOpen, setDiscountOpen] = useState<string[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [variants, setVariants] = useState<VariantWithProduct[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customersFailed, setCustomersFailed] = useState(false);
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState<Sale | null>(null);
  const { printReceipt, printingId, error: printError, receipt } = usePrintReceipt();

  useEffect(() => {
    getProducts()
      .then((products) => setVariants(flattenVariants(products)))
      .catch(() => setError('Could not load products. Check the internet and reopen this page.'))
      .finally(() => setLoadingProducts(false));
  }, []);

  // Runs again after each sale, because a khata sale changes the balances.
  useEffect(() => {
    getCustomers()
      .then((list) => {
        setCustomers(list);
        setCustomersFailed(false);
      })
      .catch(() => setCustomersFailed(true));
  }, [completed]);

  const startNewSale = () => {
    setCompleted(null);
    setItems([]);
    setCustomerId('walk_in');
    setPaymentMethod('cash');
    setAmountReceived(null);
    setDiscountOpen([]);
    setError(null);
  };

  const lineTotal = (item: SaleItem) =>
    roundMoney(
      roundQuantity(item.quantity) * roundMoney(item.unit_price) - roundMoney(item.discount),
    );

  const subtotal = roundMoney(
    items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0),
  );
  const totalDiscount = roundMoney(items.reduce((sum, item) => sum + item.discount, 0));
  // Mirror the backend line math exactly (per-line round(qty*price - discount, 2)),
  // so the payment amount sent for a "full payment" can never disagree with the
  // server-computed total by a cent.
  const netTotal = roundMoney(items.reduce((sum, item) => sum + lineTotal(item), 0));

  const received =
    paymentMethod === 'khata'
      ? 0
      : amountReceived === null
      ? netTotal
      : roundMoney(amountReceived);
  // Only cash has change: a Rs 1,000 note for a Rs 800 bill gives back Rs 200.
  const change = paymentMethod === 'cash' ? Math.max(0, roundMoney(received - netTotal)) : 0;
  const paidNow = roundMoney(received - change);
  const dueOnKhata = roundMoney(netTotal - paidNow);

  // A limit of 0 or none means the shop has not set one for this customer.
  const khataCustomer = dueOnKhata > 0 ? customers.find(c => c.id === customerId) : undefined;
  const creditLimit = Number(khataCustomer?.credit_limit ?? 0);
  const khataAfterSale = roundMoney(Number(khataCustomer?.current_balance ?? 0) + dueOnKhata);
  const overLimitBy = creditLimit > 0 ? roundMoney(khataAfterSale - creditLimit) : 0;

  const handleAddItem = (variant: VariantWithProduct) => {
    const existingIndex = items.findIndex(i => i.variant_id === variant.id);
    if (existingIndex >= 0) {
      const updated = [...items];
      updated[existingIndex] = {
        ...updated[existingIndex],
        quantity: updated[existingIndex].quantity + 1,
      };
      setItems(updated);
    } else {
      setItems([
        ...items,
        {
          id: crypto.randomUUID(),
          variant_id: variant.id,
          product_name: variant.product_name,
          sku: variant.sku,
          unit: variant.unit || 'meters',
          quantity: 1,
          unit_price: Number(variant.selling_price) || 0,
          discount: 0,
        },
      ]);
    }
    setError(null);
  };

  const isOwner = isOwnerRole(role); // the server lets only owners add to the catalog
  const catalog = useAddToCatalog({
    askStock: true,
    onError: setError,
    onProduct: (product, hasStock) => {
      const added = flattenVariants([product]);
      setVariants((list) => [...added, ...list]);
      // With several colours the shopkeeper picks one.
      if (hasStock && added.length === 1) handleAddItem(added[0]);
    },
  });

  const updateItem = (itemId: string, change: Partial<SaleItem>) => {
    setItems(items.map(i => (i.id === itemId ? { ...i, ...change } : i)));
  };

  const handleRemoveItem = (itemId: string) => {
    setItems(items.filter(i => i.id !== itemId));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) {
      setError('Add at least one product first.');
      return;
    }
    const incomplete = items.find(item => item.quantity <= 0);
    if (incomplete) {
      setError(`Enter the quantity of ${incomplete.product_name}.`);
      return;
    }
    const overDiscounted = items.find(item => lineTotal(item) < 0);
    if (overDiscounted) {
      setError(`The discount on ${overDiscounted.product_name} is more than its price.`);
      return;
    }
    if (!user?.shopId) {
      setError('Shop not found');
      return;
    }

    if (paidNow < 0 || dueOnKhata < 0) {
      setError(`Amount received must be between 0 and ${formatCurrency(netTotal)}.`);
      return;
    }

    if (dueOnKhata > 0 && (customerId === 'walk_in' || !customerId)) {
      setError(
        `Choose a customer first: ${formatCurrency(dueOnKhata)} of this bill is unpaid and goes on khata.`,
      );
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const payload: CreateSaleRequest = {
        items: items.map(item => ({
          variant_id: item.variant_id,
          quantity: item.quantity,
          unit_price: item.unit_price,
          discount: item.discount,
        })),
        customer_id: customerId === 'walk_in' ? undefined : customerId,
        discount: 0,
        payments:
          paymentMethod === 'khata' || paidNow === 0
            ? []
            : [
                {
                  amount: paidNow,
                  method: paymentMethod,
                },
              ],
      };

      setCompleted(await createSale(payload));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create sale';
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  const isOther = OTHER_METHODS.some(m => m.value === paymentMethod);
  const paymentLabel =
    paymentMethod === 'khata'
      ? 'On khata'
      : paymentMethod === 'cash'
      ? 'Cash'
      : OTHER_METHODS.find(m => m.value === paymentMethod)?.label;

  const choiceClass = (selected: boolean) =>
    `h-12 rounded-xl border text-sm font-semibold cursor-pointer ${
      selected
        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-ink)]'
        : 'border-[var(--clay-border)] text-zinc-700 dark:text-zinc-200 hover:bg-[var(--clay-surface-soft)]'
    }`;

  return (
    <PageContainer maxWidth="full" className="has-checkout-bar">
      <PageHeader title="New Sale" />

      <form onSubmit={handleSubmit}>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-6 items-start">
          <div className="lg:col-span-2 space-y-4">
            <Card>
              <CardContent className="p-4">
                <ProductSearch
                  hasItems={items.length > 0}
                  variants={variants}
                  loading={loadingProducts}
                  onPick={handleAddItem}
                  price={v => Number(v.selling_price) || 0}
                  onAddProduct={isOwner ? catalog.addProduct : undefined}
                  onAddCategory={isOwner ? catalog.addCategory : undefined}
                />
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-0">
                {items.length === 0 ? (
                  <div className="p-8 text-center text-sm text-zinc-500">
                    <ShoppingCart className="w-6 h-6 mx-auto mb-2" />
                    Tap a product to add it to the bill
                  </div>
                ) : (
                  <ul className="divide-y divide-[var(--clay-border)]">
                    {items.map((item) => (
                      <li key={item.id} className="p-4 space-y-3">
                        <div className="flex items-start gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold break-words">{item.product_name}</div>
                            <div className="text-xs text-zinc-500">{item.sku}</div>
                          </div>
                          <div className="font-tabular text-base font-bold whitespace-nowrap">
                            {formatCurrency(lineTotal(item))}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(item.id)}
                            className="flex items-center justify-center w-10 h-10 -my-2 -mr-2 rounded-xl text-zinc-500 hover:text-rose-600 cursor-pointer"
                            aria-label={`Remove ${item.product_name}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
                          <div>
                            <div className="mb-1 text-xs text-zinc-500">Quantity ({item.unit})</div>
                            <QuantityInput
                              value={item.quantity}
                              unit={item.unit}
                              onChange={quantity => updateItem(item.id, { quantity })}
                            />
                          </div>
                          <div className="w-28">
                            <div className="mb-1 text-xs text-zinc-500">Price (Rs)</div>
                            <NumberInput
                              value={item.unit_price}
                              onChange={unit_price => updateItem(item.id, { unit_price })}
                              aria-label="Price in Rs"
                            />
                          </div>
                          {item.discount > 0 || discountOpen.includes(item.id) ? (
                            <div className="w-28">
                              <div className="mb-1 text-xs text-zinc-500">Discount (Rs)</div>
                              <NumberInput
                                value={item.discount}
                                onChange={discount => updateItem(item.id, { discount })}
                                aria-label="Discount in Rs"
                              />
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setDiscountOpen([...discountOpen, item.id])}
                              className="h-11 text-sm font-medium text-[var(--accent-ink)] hover:underline cursor-pointer"
                            >
                              Add discount
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          <Card className="lg:sticky lg:top-6">
            <CardContent className="p-4 space-y-4">
              <Select
                label="Customer"
                value={customerId}
                onChange={e => setCustomerId(e.target.value)}
              >
                <option value="walk_in">Walk-in customer</option>
                {customers.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}{c.phone ? ` (${c.phone})` : ''}{c.current_balance > 0 ? `, owes ${formatCurrency(c.current_balance)}` : ''}
                  </option>
                ))}
              </Select>
              {customersFailed && (
                <p role="status" className="text-sm text-rose-600">
                  Could not load customers. Check the internet and reopen this page.
                </p>
              )}
              {isOwner && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  leftIcon={<UserPlus className="w-4 h-4" />}
                  onClick={() => setAddingCustomer(true)}
                >
                  New customer
                </Button>
              )}

              <div className="space-y-2">
                <div className="text-sm font-medium text-zinc-700">Payment</div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    aria-pressed={paymentMethod === 'cash'}
                    onClick={() => setPaymentMethod('cash')}
                    className={choiceClass(paymentMethod === 'cash')}
                  >
                    Cash
                  </button>
                  <button
                    type="button"
                    aria-pressed={paymentMethod === 'khata'}
                    onClick={() => setPaymentMethod('khata')}
                    className={choiceClass(paymentMethod === 'khata')}
                  >
                    Khata
                  </button>
                  <button
                    type="button"
                    aria-pressed={isOther}
                    onClick={() => !isOther && setPaymentMethod('jazzcash')}
                    className={choiceClass(isOther)}
                  >
                    Other
                  </button>
                </div>
                {isOther && (
                  <Select
                    aria-label="Other payment method"
                    value={paymentMethod}
                    onChange={e => setPaymentMethod(e.target.value as PaymentMethod)}
                    options={OTHER_METHODS}
                  />
                )}
              </div>

              {paymentMethod !== 'khata' && (
                <div>
                  <NumberInput
                    key={completed ? 'done' : 'open'}
                    label="Amount received (Rs)"
                    value={amountReceived ?? 0}
                    onChange={(amount, text) => setAmountReceived(text === '' ? null : amount)}
                    placeholder={String(netTotal)}
                    helperText="Leave empty if paid in full."
                    error={
                      dueOnKhata < 0
                        ? `More than the bill of ${formatCurrency(netTotal)}.`
                        : undefined
                    }
                  />
                </div>
              )}

              <div className="space-y-1.5 text-sm">
                {totalDiscount > 0 && (
                  <>
                    <div className="flex justify-between text-zinc-600">
                      <span>Before discount</span>
                      <span className="font-tabular">{formatCurrency(subtotal)}</span>
                    </div>
                    <div className="flex justify-between text-zinc-600">
                      <span>Discount</span>
                      <span className="font-tabular">-{formatCurrency(totalDiscount)}</span>
                    </div>
                  </>
                )}
                {change > 0 && items.length > 0 && (
                  <div className="flex justify-between text-base font-semibold">
                    <span>Give back</span>
                    <span className="font-tabular">{formatCurrency(change)}</span>
                  </div>
                )}
                {dueOnKhata > 0 && (
                  <div className="flex justify-between font-semibold text-amber-700 dark:text-amber-300">
                    <span>Goes on khata</span>
                    <span className="font-tabular">{formatCurrency(dueOnKhata)}</span>
                  </div>
                )}
              </div>

              {dueOnKhata > 0 && customerId === 'walk_in' && (
                <p className="text-sm text-amber-700">Choose a customer above to use khata.</p>
              )}
              {overLimitBy > 0 && khataCustomer && (
                <div
                  role="alert"
                  className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"
                >
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>
                    {khataCustomer.name} will owe {formatCurrency(khataAfterSale)}, which is{' '}
                    {formatCurrency(overLimitBy)} over the {formatCurrency(creditLimit)} khata limit.
                    You can still save this sale.
                  </span>
                </div>
              )}

              {/* Pinned above the bottom menu on phones, so it is always in reach. */}
              <div className="checkout-bar space-y-3">
                {error && (
                  <p role="status" className="flex gap-2 text-sm font-medium text-rose-600">
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                    {error}
                  </p>
                )}
                <div className="flex items-center gap-4 lg:block lg:space-y-3">
                  <div className="lg:flex lg:items-baseline lg:justify-between">
                    <div className="text-xs lg:text-base lg:font-semibold">
                      Total
                      <span className="lg:hidden text-zinc-500"> · {paymentLabel}</span>
                    </div>
                    <div className="font-tabular text-xl lg:text-2xl font-bold whitespace-nowrap">
                      {formatCurrency(netTotal)}
                    </div>
                  </div>
                  <Button
                    type="submit"
                    size="lg"
                    className="flex-1 lg:w-full font-semibold"
                    disabled={items.length === 0}
                    isLoading={submitting}
                  >
                    {paymentMethod === 'khata' ? 'Save on Khata' : 'Complete Sale'}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </form>

      <Dialog
        open={completed !== null}
        onClose={startNewSale}
        title="Sale saved"
        description={completed?.invoice_number ? `Bill ${completed.invoice_number}` : undefined}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => navigate('/sales')}>
              Sales list
            </Button>
            <Button variant="outline" size="sm" onClick={startNewSale}>
              New sale
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={printingId !== null}
              onClick={() => completed && printReceipt(completed.id)}
            >
              Print receipt
            </Button>
          </>
        }
      >
        <div className="flex justify-between">
          <span>Received</span>
          <span className="font-tabular font-semibold">{formatCurrency(received)}</span>
        </div>
        {change > 0 && (
          <div className="flex justify-between">
            <span>Give back</span>
            <span className="font-tabular font-semibold">{formatCurrency(change)}</span>
          </div>
        )}
        {dueOnKhata > 0 && (
          <div className="flex justify-between text-amber-700 dark:text-amber-300">
            <span>Goes on khata</span>
            <span className="font-tabular font-semibold">{formatCurrency(dueOnKhata)}</span>
          </div>
        )}
        {printError && <p className="mt-2 text-xs text-rose-600">{printError}</p>}
      </Dialog>
      {catalog.dialogs}
      {addingCustomer && (
        <PartyDialog
          kind="customer"
          onClose={() => setAddingCustomer(false)}
          onSave={async (form) => {
            const customer = await createCustomer({
              name: form.name,
              phone: form.phone || undefined,
              email: form.email || undefined,
              credit_limit: form.credit_limit || undefined,
            });
            setCustomers((list) => [...list, customer]);
            setCustomerId(customer.id);
            setError(null);
          }}
        />
      )}
      {receipt}
    </PageContainer>
  );
}