import { useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button, Dialog, Input, NumberInput, Select } from '../ui/index.ts';
import { createCategory, createProduct } from '../../lib/api/products.ts';
import { postOpeningInventory } from '../../lib/api/openingInventory.ts';
import type { Category, OpeningInventoryCostStatus, Product } from '../../types/index.ts';
import { UNITS } from './units.ts';

type Unit = (typeof UNITS)[number]['value'];

interface VariantForm {
  key: string;
  sku: string;
  barcode: string;
  cost_price: number;
  selling_price: number;
  /** What is already in the shop. */
  stock: number;
}

const NEW_CATEGORY = 'new';

const emptyVariant = (): VariantForm => ({
  key: crypto.randomUUID(),
  sku: '',
  barcode: '',
  cost_price: 0,
  selling_price: 0,
  stock: 0,
});

interface AddProductDialogProps {
  categories: Category[];
  initialName?: string;
  /** The category to start on, e.g. one just added. */
  initialCategoryId?: string;
  askStock?: boolean;
  onClose: () => void;
  /** Something was saved, so lists should load again. */
  onSaved?: () => Promise<void> | void;
  /** Called once with the finished product. */
  onCreated?: (product: Product, hasStock: boolean) => void;
}

/** Mounted only while open, so it always starts empty. */
export function AddProductDialog({
  categories,
  initialName = '',
  initialCategoryId,
  askStock = true,
  onClose,
  onSaved,
  onCreated,
}: AddProductDialogProps) {
  const [name, setName] = useState(initialName);
  const [unit, setUnit] = useState<Unit>('meters');
  const [categoryId, setCategoryId] = useState(
    () => (categories.find((c) => c.id === initialCategoryId) ?? categories[0])?.id ?? NEW_CATEGORY,
  );
  const [newCategory, setNewCategory] = useState(categories.length === 0 ? 'General' : '');
  const [description, setDescription] = useState('');
  const [variants, setVariants] = useState<VariantForm[]>([emptyVariant()]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Set once the product is saved: trying again must only add its stock.
  const [created, setCreated] = useState<Product | null>(null);
  const stockKey = useRef(crypto.randomUUID());

  const close = () => {
    if (created) onCreated?.(created, false);
    onClose();
  };

  const updateVariant = (key: string, change: Partial<VariantForm>) =>
    setVariants((prev) => prev.map((v) => (v.key === key ? { ...v, ...change } : v)));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!name.trim()) return setError('Enter the product name.');
    if (categoryId === NEW_CATEGORY && !newCategory.trim()) {
      return setError('Enter a name for the new category.');
    }
    if (variants.some((v) => v.selling_price <= 0)) return setError('Enter the sale price.');
    const stocked = askStock ? variants.filter((v) => v.stock > 0) : [];
    if (stocked.some((v) => v.cost_price <= 0)) {
      return setError('Enter the cost price too, so your profit is right.');
    }

    setSaving(true);
    setError(null);
    try {
      let category = categoryId;
      if (category === NEW_CATEGORY) {
        category = (await createCategory({ name: newCategory.trim() })).id;
        setCategoryId(category); // a retry must not create it twice
        await onSaved?.();
      }
      const code = variants[0].sku.trim();
      const prefix = name.trim().slice(0, 3).toUpperCase();
      const suffix = Date.now().toString(36).slice(-4).toUpperCase();
      // Kept in the form, so a saved colour can be matched to its stock.
      const withCodes = variants.map((v, i) => ({
        ...v,
        sku:
          v.sku.trim() || `${code || `${prefix}-${suffix}`}${i > 0 || !code ? `-${i + 1}` : ''}`,
      }));
      if (!created) setVariants(withCodes);
      const product = created ?? (await createProduct({
        name: name.trim(),
        code: code || undefined,
        category_id: category,
        unit,
        description: description.trim() || undefined,
        variants: withCodes.map((v) => ({
          sku: v.sku,
          barcode: v.barcode.trim() || undefined,
          purchase_price: v.cost_price,
          selling_price: v.selling_price,
          unit,
        })),
      }));
      setCreated(product);
      if (stocked.length > 0) {
        try {
          await postOpeningInventory({
            idempotency_key: stockKey.current,
            lines: withCodes
              .filter((v) => v.stock > 0)
              .map((v) => ({
                variant_id: product.variants!.find((saved) => saved.sku === v.sku)!.id,
                quantity: v.stock,
                unit_cost: v.cost_price,
                cost_status: 'known' satisfies OpeningInventoryCostStatus,
              })),
          });
        } catch (err) {
          await onSaved?.();
          const why = err instanceof Error ? err.message : 'Check the internet.';
          setError(`The product is saved, but its stock is not. ${why} Press Save to try again.`);
          return;
        }
      }
      await onSaved?.();
      onCreated?.(product, stocked.length > 0);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the product.');
    } finally {
      setSaving(false);
    }
  };

  const [first, ...others] = variants;

  return (
    <Dialog
      open
      onClose={close}
      title="Add product"
      maxWidth="lg"
      footer={
        <>
          <Button variant="outline" onClick={close} disabled={saving}>
            {created ? 'Close' : 'Cancel'}
          </Button>
          <Button type="submit" form="add-product" isLoading={saving}>
            Save product
          </Button>
        </>
      }
    >
      <form id="add-product" onSubmit={save} className="space-y-4 px-1">
        {error && <p role="alert" className="text-sm font-medium text-rose-600">{error}</p>}
        <Input
          label="Product name"
          placeholder="e.g. Wash & Wear Black"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="grid grid-cols-2 gap-3">
          <NumberInput
            label="Sale price (Rs)"
            value={first.selling_price}
            onChange={(selling_price) => updateVariant(first.key, { selling_price })}
          />
          <NumberInput
            label="Cost price (Rs)"
            value={first.cost_price}
            onChange={(cost_price) => updateVariant(first.key, { cost_price })}
          />
          <Select
            label="Sold in"
            value={unit}
            onChange={(e) => setUnit(e.target.value as Unit)}
            options={[...UNITS]}
          />
          <Select label="Category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            {!categories.some((c) => c.id === categoryId) && categoryId !== NEW_CATEGORY && (
              <option value={categoryId}>{newCategory}</option>
            )}
            <option value={NEW_CATEGORY}>+ New category</option>
          </Select>
        </div>
        {categoryId === NEW_CATEGORY && (
          <Input
            label="New category name"
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value)}
          />
        )}
        {askStock && (
          <NumberInput
            label={`How much do you have now? (${unit})`}
            decimals={3}
            value={first.stock}
            onChange={(stock) => updateVariant(first.key, { stock })}
            helperText="You can only sell what is in stock. Leave empty if you have none yet."
          />
        )}

        <details className="rounded-xl border border-[var(--clay-border)] px-4">
          <summary className="py-3 text-sm font-medium cursor-pointer">
            More options (code, barcode, colours)
          </summary>
          <div className="space-y-4 pb-4">
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Product code"
                placeholder="Made for you if empty"
                value={first.sku}
                onChange={(e) => updateVariant(first.key, { sku: e.target.value })}
              />
              <Input
                label="Barcode"
                value={first.barcode}
                onChange={(e) => updateVariant(first.key, { barcode: e.target.value })}
              />
            </div>
            <Input
              label="Description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            {others.map((variant, i) => (
              <div key={variant.key} className="space-y-3 border-t border-[var(--clay-border)] pt-3">
                <div className="flex items-center justify-between text-sm font-medium">
                  Colour / design {i + 2}
                  <button
                    type="button"
                    aria-label={`Remove colour ${i + 2}`}
                    onClick={() => setVariants(variants.filter((v) => v.key !== variant.key))}
                    className="flex items-center justify-center w-10 h-10 text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="Code"
                    id={`code-${variant.key}`}
                    placeholder="e.g. WNW-BLACK"
                    value={variant.sku}
                    onChange={(e) => updateVariant(variant.key, { sku: e.target.value })}
                  />
                  <Input
                    label="Barcode"
                    id={`barcode-${variant.key}`}
                    value={variant.barcode}
                    onChange={(e) => updateVariant(variant.key, { barcode: e.target.value })}
                  />
                  <NumberInput
                    label="Sale price (Rs)"
                    id={`sale-${variant.key}`}
                    value={variant.selling_price}
                    onChange={(selling_price) => updateVariant(variant.key, { selling_price })}
                  />
                  <NumberInput
                    label="Cost price (Rs)"
                    id={`cost-${variant.key}`}
                    value={variant.cost_price}
                    onChange={(cost_price) => updateVariant(variant.key, { cost_price })}
                  />
                  {askStock && (
                    <NumberInput
                      label={`In stock now (${unit})`}
                      id={`stock-${variant.key}`}
                      decimals={3}
                      value={variant.stock}
                      onChange={(stock) => updateVariant(variant.key, { stock })}
                    />
                  )}
                </div>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<Plus className="w-4 h-4" />}
              onClick={() =>
                setVariants([
                  ...variants,
                  { ...emptyVariant(), cost_price: first.cost_price, selling_price: first.selling_price },
                ])
              }
            >
              Add another colour / design
            </Button>
          </div>
        </details>
      </form>
    </Dialog>
  );
}
