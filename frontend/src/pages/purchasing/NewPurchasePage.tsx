import { useState, useEffect } from 'react';
import { AlertCircle, Trash2, UserPlus } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageContainer, PageHeader } from '../../components/layout/index.ts';
import {
  Button,
  Input,
  Select,
  Card,
  CardContent,
  NumberInput,
  QuantityInput,
} from '../../components/ui/index.ts';
import { PartyDialog } from '../../components/khata/PartyDialog.tsx';
import { useAddToCatalog } from '../../components/products/useAddToCatalog.tsx';
import { ProductSearch } from '../../components/products/ProductSearch.tsx';
import { flattenVariants, type VariantWithProduct } from '../../components/products/variants.ts';
import { formatCurrency, roundMoney, roundQuantity } from '../../lib/formatters.ts';
import { createPurchase, type CreatePurchaseRequest } from '../../lib/api/purchases.ts';
import { getProducts } from '../../lib/api/products.ts';
import { createSupplier, getSuppliers } from '../../lib/api/suppliers.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import type { PaymentMethod, Supplier } from '../../types/index.ts';

interface PurchaseItem {
  id: string;
  variant_id: string;
  product_name: string;
  sku: string;
  unit: string;
  quantity: number;
  unit_cost: number;
}

const PAYMENT_OPTIONS: Array<{ value: PaymentMethod | 'khata'; label: string }> = [
  { value: 'khata', label: 'Pay later (khata)' },
  { value: 'cash', label: 'Cash' },
  { value: 'bank', label: 'Bank' },
  { value: 'jazzcash', label: 'JazzCash' },
  { value: 'easypaisa', label: 'Easypaisa' },
  { value: 'card', label: 'Card' },
  { value: 'other', label: 'Other' },
];

const newLine = (variant: VariantWithProduct): PurchaseItem => ({
  id: crypto.randomUUID(),
  variant_id: variant.id,
  product_name: variant.product_name,
  sku: variant.sku,
  unit: variant.unit,
  quantity: 1,
  unit_cost: usualCost(variant),
});

const usualCost = (variant: VariantWithProduct) => Number(variant.purchase_price) || 0;

export function NewPurchasePage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  // "Buy more" on the Stock page opens this page with the product already added.
  const [searchParams] = useSearchParams();
  const startWith = searchParams.get('variant');
  const [method, setMethod] = useState<PaymentMethod | 'khata'>('khata');
  // null means the bill is paid in full.
  const [amountPaid, setAmountPaid] = useState<number | null>(null);
  const [addingSupplier, setAddingSupplier] = useState(false);
  const [supplierId, setSupplierId] = useState<string>('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [items, setItems] = useState<PurchaseItem[]>([]);
  const [variants, setVariants] = useState<VariantWithProduct[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    Promise.all([getProducts(), getSuppliers()])
      .then(([products, supplierList]) => {
        const list = flattenVariants(products);
        setVariants(list);
        const wanted = list.find((v) => v.id === startWith);
        if (wanted) setItems((prev) => (prev.length > 0 ? prev : [newLine(wanted)]));
        setSuppliers(supplierList);
      })
      .catch(() => setError('Could not load products and suppliers. Reopen this page.'))
      .finally(() => setLoading(false));
  }, [startWith]);

  const updateItem = (itemId: string, change: Partial<PurchaseItem>) => {
    setItems(items.map(i => (i.id === itemId ? { ...i, ...change } : i)));
  };

  const handleAddItem = (variant: VariantWithProduct) => {
    setError(null);
    const existing = items.find(i => i.variant_id === variant.id);
    if (existing) {
      updateItem(existing.id, { quantity: roundQuantity(existing.quantity + 1) });
      return;
    }
    setItems([
      ...items,
      newLine(variant),
    ]);
  };

  const catalog = useAddToCatalog({
    askStock: false, // this purchase is what brings the stock
    onError: setError,
    onProduct: (product) => {
      const added = flattenVariants([product]);
      setVariants((list) => [...added, ...list]);
      if (added.length === 1) handleAddItem(added[0]);
    },
  });

  const total = roundMoney(items.reduce((sum, i) => sum + roundMoney(i.quantity * i.unit_cost), 0));

  const paidNow = method === 'khata' ? 0 : roundMoney(amountPaid ?? total);
  const onKhata = roundMoney(total - paidNow);

  const handleRemoveItem = (itemId: string) => {
    setItems(items.filter(i => i.id !== itemId));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) {
      setError('Add at least one product first.');
      return;
    }
    if (!supplierId) {
      setError('Choose a supplier first.');
      return;
    }
    const incomplete = items.find(item => item.quantity <= 0);
    if (incomplete) {
      setError(`Enter the quantity of ${incomplete.product_name}.`);
      return;
    }
    if (onKhata < 0) {
      setError(`Amount paid cannot be more than the bill of ${formatCurrency(total)}.`);
      return;
    }
    if (!user?.shopId) {
      setError('Shop not found');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const payload: CreatePurchaseRequest = {
        supplier_id: supplierId,
        items: items.map(item => ({
          variant_id: item.variant_id,
          quantity: item.quantity,
          unit_cost: item.unit_cost,
        })),
        invoice_number: invoiceNumber || undefined,
        payment: method !== 'khata' && paidNow > 0 ? { amount: paidNow, method } : undefined,
      };

      await createPurchase(payload);
      navigate('/purchases');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create purchase';
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageContainer className="has-checkout-bar">
      <PageHeader title="New Purchase" description="Stock you are buying from a supplier." />

      <form onSubmit={handleSubmit} className="space-y-4">
        <Card>
          <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Select
                label="Supplier"
                value={supplierId}
                onChange={e => setSupplierId(e.target.value)}
              >
                <option value="">Choose supplier</option>
                {suppliers.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2"
                leftIcon={<UserPlus className="w-4 h-4" />}
                onClick={() => setAddingSupplier(true)}
              >
                New supplier
              </Button>
            </div>
            <Input
              label="Bill or bilty number (optional)"
              placeholder="e.g. BL-89421"
              value={invoiceNumber}
              onChange={e => setInvoiceNumber(e.target.value)}
            />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <ProductSearch
              hasItems={items.length > 0}
              variants={variants}
              loading={loading}
              onPick={handleAddItem}
              price={usualCost}
              onAddProduct={catalog.addProduct}
              onAddCategory={catalog.addCategory}
            />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-0">
            {items.length === 0 ? (
              <p className="p-8 text-center text-sm text-zinc-500">
                Tap a product to add it to this purchase
              </p>
            ) : (
              <ul className="divide-y divide-[var(--clay-border)]">
                {items.map(item => (
                  <li key={item.id} className="p-4 space-y-3">
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold break-words">{item.product_name}</div>
                        <div className="text-xs text-zinc-500">{item.sku}</div>
                      </div>
                      <div className="font-tabular text-base font-bold whitespace-nowrap">
                        {formatCurrency(roundMoney(item.quantity * item.unit_cost))}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(item.id)}
                        aria-label={`Remove ${item.product_name}`}
                        className="flex items-center justify-center w-10 h-10 -my-2 -mr-2 rounded-xl text-zinc-500 hover:text-rose-600 cursor-pointer"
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
                      <div className="w-32">
                        <div className="mb-1 text-xs text-zinc-500">Cost price (Rs)</div>
                        <NumberInput
                          value={item.unit_cost}
                          onChange={unit_cost => updateItem(item.id, { unit_cost })}
                          aria-label="Cost price in Rs"
                        />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label="Payment"
              value={method}
              onChange={e => setMethod(e.target.value as PaymentMethod | 'khata')}
              options={PAYMENT_OPTIONS}
            />
            {method !== 'khata' && (
              <NumberInput
                label="Amount paid (Rs)"
                value={amountPaid ?? 0}
                onChange={(amount, text) => setAmountPaid(text === '' ? null : amount)}
                placeholder={String(total)}
                helperText="Leave empty if paid in full."
                error={onKhata < 0 ? `More than the bill of ${formatCurrency(total)}.` : undefined}
              />
            )}
            {onKhata > 0 && (
              <p className="sm:col-span-2 text-sm font-semibold text-amber-700 dark:text-amber-300">
                {formatCurrency(onKhata)} goes on the supplier khata. You pay it later.
              </p>
            )}
          </CardContent>
        </Card>

        <div className="checkout-bar space-y-3">
          {error && (
            <p role="status" className="flex gap-2 text-sm font-medium text-rose-600">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              {error}
            </p>
          )}
          <div className="flex items-center lg:justify-end gap-4">
            <div>
              <div className="text-xs">Total</div>
              <div className="font-tabular text-xl font-bold whitespace-nowrap">
                {formatCurrency(total)}
              </div>
            </div>
            <Button
              type="submit"
              size="lg"
              className="flex-1 lg:flex-none font-semibold"
              disabled={items.length === 0}
              isLoading={submitting}
            >
              Save Purchase
            </Button>
          </div>
        </div>
      </form>

      {catalog.dialogs}
      {addingSupplier && (
        <PartyDialog
          kind="supplier"
          onClose={() => setAddingSupplier(false)}
          onSave={async (form) => {
            const supplier = await createSupplier({
              name: form.name,
              phone: form.phone || undefined,
              address: form.address || undefined,
              notes: form.notes || undefined,
            });
            setSuppliers((list) => [...list, supplier]);
            setSupplierId(supplier.id);
            setError(null);
          }}
        />
      )}
    </PageContainer>
  );
}
