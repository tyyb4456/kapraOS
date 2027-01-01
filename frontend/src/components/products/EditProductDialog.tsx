import { useState } from 'react';
import { Button, Dialog, Input, NumberInput, Select } from '../ui/index.ts';
import { updateProduct, updateVariant } from '../../lib/api/products.ts';
import type { Category, Product } from '../../types/index.ts';
import { UNITS } from './units.ts';

interface EditProductDialogProps {
  product: Product;
  categories: Category[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

/** Older products may be stored as "meter" instead of "meters". */
const toPlural = (unit: string) => UNITS.find((u) => u.value.startsWith(unit))?.value ?? unit;

/** Mounted only while open, so it starts from the saved product. */
export function EditProductDialog({ product, categories, onClose, onSaved }: EditProductDialogProps) {
  const [form, setForm] = useState({
    name: product.name,
    code: product.code ?? '',
    description: product.description ?? '',
    unit: toPlural(product.unit),
    category_id: product.category_id ?? '',
  });
  const [prices, setPrices] = useState(() =>
    (product.variants ?? []).map((v) => ({
      id: v.id,
      sku: v.sku,
      barcode: v.barcode ?? '',
      selling: Number(v.selling_price) || 0,
      cost: Number(v.purchase_price) || 0,
    })),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setPrice = (id: string, change: Partial<(typeof prices)[number]>) =>
    setPrices((prev) => prev.map((p) => (p.id === id ? { ...p, ...change } : p)));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!form.name.trim()) return setError('Enter the product name.');
    setSaving(true);
    setError(null);
    try {
      const unitChanged = form.unit !== toPlural(product.unit);
      await updateProduct(product.id, {
        name: form.name.trim(),
        code: form.code.trim() || null,
        description: form.description.trim() || null,
        category_id: form.category_id || undefined,
        ...(unitChanged ? { unit: form.unit } : {}),
      });
      for (const price of prices) {
        const saved = product.variants?.find((v) => v.id === price.id);
        const change = {
          ...(price.selling !== Number(saved?.selling_price) ? { selling_price: price.selling } : {}),
          ...(price.cost !== Number(saved?.purchase_price) ? { purchase_price: price.cost } : {}),
          ...(price.barcode.trim() !== (saved?.barcode ?? '')
            ? { barcode: price.barcode.trim() || null }
            : {}),
          ...(unitChanged ? { unit: form.unit } : {}),
        };
        if (Object.keys(change).length > 0) await updateVariant(price.id, change);
      }
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the product.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Edit product"
      maxWidth="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="edit-product" isLoading={saving}>
            Save
          </Button>
        </>
      }
    >
      <form id="edit-product" onSubmit={save} className="space-y-4 px-1">
        {error && <p role="alert" className="text-sm font-medium text-rose-600">{error}</p>}
        <Input
          label="Product name"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
        {prices.map((price) => (
          <fieldset key={price.id} className="space-y-2">
            {prices.length > 1 && (
              <legend className="text-sm font-semibold text-zinc-600">{price.sku}</legend>
            )}
            <div className="grid grid-cols-2 gap-3">
              <NumberInput
                label="Sale price (Rs)"
                id={`sale-${price.id}`}
                value={price.selling}
                onChange={(selling) => setPrice(price.id, { selling })}
              />
              <NumberInput
                label="Cost price (Rs)"
                id={`cost-${price.id}`}
                value={price.cost}
                onChange={(cost) => setPrice(price.id, { cost })}
              />
            </div>
          </fieldset>
        ))}
        <p className="text-sm text-zinc-500">
          New prices are used from the next bill. Old bills do not change.
        </p>
        <details className="rounded-xl border border-[var(--clay-border)] px-4">
          <summary className="py-3 text-sm font-medium cursor-pointer">More options</summary>
          <div className="grid grid-cols-2 gap-3 pb-4">
            <Select
              label="Category"
              value={form.category_id}
              onChange={(e) => setForm({ ...form, category_id: e.target.value })}
            >
              {!form.category_id && <option value="">None</option>}
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            <Select
              label="Sold in"
              value={form.unit}
              onChange={(e) => setForm({ ...form, unit: e.target.value })}
              options={[...UNITS]}
            />
            <Input
              label="Product code"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
            />
            <Input
              label="Description"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
            {prices.map((price) => (
              <Input
                key={price.id}
                id={`barcode-${price.id}`}
                label={prices.length > 1 ? `Barcode (${price.sku})` : 'Barcode'}
                value={price.barcode}
                onChange={(e) => setPrice(price.id, { barcode: e.target.value })}
              />
            ))}
          </div>
        </details>
      </form>
    </Dialog>
  );
}
