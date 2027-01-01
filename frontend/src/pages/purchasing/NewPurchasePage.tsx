import { useState, useEffect } from 'react';
import { AlertCircle, Trash2 } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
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
import { ProductSearch } from '../../components/products/ProductSearch.tsx';
import { flattenVariants, type VariantWithProduct } from '../../components/products/variants.ts';
import { formatCurrency, roundMoney, roundQuantity } from '../../lib/formatters.ts';
import { createPurchase, type CreatePurchaseRequest } from '../../lib/api/purchases.ts';
import { getProducts } from '../../lib/api/products.ts';
import { getSuppliers } from '../../lib/api/suppliers.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import type { Supplier } from '../../types/index.ts';

interface PurchaseItem {
  id: string;
  variant_id: string;
  product_name: string;
  sku: string;
  unit: string;
  quantity: number;
  unit_cost: number;
}

const usualCost = (variant: VariantWithProduct) => Number(variant.purchase_price) || 0;

export function NewPurchasePage() {
  const navigate = useNavigate();
  const { user } = useAuth();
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
        setVariants(flattenVariants(products));
        setSuppliers(supplierList);
      })
      .catch(() => setError('Could not load products and suppliers. Reopen this page.'))
      .finally(() => setLoading(false));
  }, []);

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
      {
        id: crypto.randomUUID(),
        variant_id: variant.id,
        product_name: variant.product_name,
        sku: variant.sku,
        unit: variant.unit,
        quantity: 1,
        unit_cost: usualCost(variant),
      },
    ]);
  };

  const total = roundMoney(items.reduce((sum, i) => sum + roundMoney(i.quantity * i.unit_cost), 0));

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
              {!loading && suppliers.length === 0 && (
                <p className="mt-1 text-sm text-zinc-500">
                  No suppliers yet.{' '}
                  <Link to="/suppliers" className="underline">
                    Add a supplier
                  </Link>
                </p>
              )}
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
    </PageContainer>
  );
}
