import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Bell, ClipboardCheck, FolderPlus, Pencil, Plus, Search, ShoppingBag, Trash2 } from 'lucide-react';
import { PageContainer, PageHeader } from '../../components/layout/index.ts';
import {
  Alert,
  Badge,
  Button,
  Card,
  Dialog,
  Input,
  RowMenu,
  Select,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/index.ts';
import { AddCategoryDialog } from '../../components/products/AddCategoryDialog.tsx';
import { AddProductDialog } from '../../components/products/AddProductDialog.tsx';
import { EditProductDialog } from '../../components/products/EditProductDialog.tsx';
import { formatCurrency, formatQuantity, roundQuantity } from '../../lib/formatters.ts';
import { ApiError } from '../../lib/api/client.ts';
import { adjustStock, getInventory, updateReorderLevel } from '../../lib/api/inventory.ts';
import { deleteProduct, getCategories, getProducts } from '../../lib/api/products.ts';
import type { Category, InventoryItem, Product, ProductVariant } from '../../types/index.ts';

interface StockRow {
  key: string;
  product: Product;
  variant?: ProductVariant;
  stock?: InventoryItem;
  quantity: number;
  level: number;
}

/** Rows drawn at a time: a big shop has thousands of products. */
const ROWS = 100;

/** Same rule as the server: without an alert level, one unreserved unit left is low. */
const isLow = (row: StockRow) => {
  const limit = row.level > 0 ? row.level : Number(row.stock?.reserved_quantity ?? 0) + 1;
  return row.quantity > 0 && row.quantity <= limit;
};

const hasStatus = (row: StockRow, status: string) => {
  if (status === 'low') return row.quantity <= 0 || isLow(row);
  if (status === 'out') return row.quantity <= 0;
  return true;
};

/** Products, their prices and what is on the shelf, in one list. */
export function InventoryPage() {
  const navigate = useNavigate();
  const [shown, setShown] = useState(ROWS);
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'all';
  const [searchTerm, setSearchTerm] = useState('');
  const [category, setCategory] = useState('all');
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addingCategory, setAddingCategory] = useState(false);
  const [lastCategory, setLastCategory] = useState<string>();
  const [editing, setEditing] = useState<Product | null>(null);
  const [countRow, setCountRow] = useState<StockRow | null>(null);
  const [levelRow, setLevelRow] = useState<StockRow | null>(null);

  const load = useCallback(async () => {
    try {
      const [productList, stockList, categoryList] = await Promise.all([
        getProducts(),
        getInventory(),
        getCategories(),
      ]);
      setProducts(productList);
      setInventory(stockList);
      setCategories(categoryList);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load stock.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const stockByVariant = new Map(inventory.map((item) => [item.variant_id, item]));
  const rows: StockRow[] = products.flatMap((product) => {
    const variants = product.variants?.length ? product.variants : [undefined];
    return variants.map((variant) => {
      const stock = variant && stockByVariant.get(variant.id);
      return {
        key: variant?.id ?? product.id,
        product,
        variant,
        stock,
        quantity: Number(stock?.quantity_on_hand ?? stock?.quantity ?? 0),
        level: Number(stock?.low_stock_threshold ?? 0),
      };
    });
  });

  const tabs = [
    { value: 'all', label: 'All' },
    { value: 'low', label: 'Low or finished' },
    { value: 'out', label: 'Finished' },
  ].map((tab) => ({ ...tab, count: rows.filter((row) => hasStatus(row, tab.value)).length }));

  const words = searchTerm.toLowerCase().split(/\s+/).filter(Boolean);
  const filteredRows = rows.filter((row) => {
    if (category !== 'all' && row.product.category_id !== category) return false;
    if (!hasStatus(row, status)) return false;
    const text =
      `${row.product.name} ${row.product.code ?? ''} ${row.variant?.sku ?? ''} ${row.variant?.barcode ?? ''}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });

  const worth = (price: 'cost_price' | 'selling_price') =>
    rows.reduce((sum, row) => sum + row.quantity * Number(row.stock?.[price] ?? 0), 0);

  const updateStock = (updated: InventoryItem) =>
    setInventory((prev) => [
      ...prev.filter((item) => item.variant_id !== updated.variant_id),
      updated,
    ]);

  const handleDelete = async (product: Product) => {
    if (!window.confirm(`Delete "${product.name}"?`)) return;
    setError(null);
    try {
      await deleteProduct(product.id);
    } catch (err) {
      const hasHistory =
        err instanceof ApiError && err.status === 409 && /history|movement/i.test(err.message);
      if (
        !hasHistory ||
        !window.confirm(
          `"${product.name}" has old stock records.\n\n${err.message}\n\n` +
            'Delete the product AND its stock history forever? This cannot be undone.',
        )
      ) {
        setError(err instanceof Error ? err.message : 'Could not delete the product.');
        return;
      }
      try {
        await deleteProduct(product.id, true);
      } catch (retryErr) {
        setError(retryErr instanceof Error ? retryErr.message : 'Could not delete the product.');
        return;
      }
    }
    await load();
  };

  return (
    <PageContainer>
      <PageHeader
        title="Stock"
        description={
          loading
            ? undefined
            : `Worth ${formatCurrency(worth('cost_price'))} at cost, ${formatCurrency(worth('selling_price'))} at sale price`
        }
        actions={
          <>
            <Button
              variant="outline"
              leftIcon={<FolderPlus className="w-4 h-4" />}
              onClick={() => setAddingCategory(true)}
            >
              Add category
            </Button>
            <Button leftIcon={<Plus className="w-4 h-4" />} onClick={() => setAdding(true)}>
              Add product
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-[1fr_12rem] gap-3">
        <div>
          <Input
            type="search"
            aria-label="Search stock"
            placeholder="Search name, code or barcode"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            leftIcon={<Search className="w-4 h-4" />}
          />
        </div>
        <Select
          aria-label="Category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="all">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map((tab) => (
          <Button
            key={tab.value}
            variant={status === tab.value ? 'primary' : 'outline'}
            aria-pressed={status === tab.value}
            onClick={() =>
              setParams(tab.value === 'all' ? {} : { status: tab.value }, { replace: true })
            }
          >
            {loading ? tab.label : `${tab.label} (${tab.count})`}
          </Button>
        ))}
      </div>

      {error && <Alert variant="danger">{error}</Alert>}

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead align="right">In stock</TableHead>
              <TableHead align="right" className="cell-desktop">
                Cost price
              </TableHead>
              <TableHead align="right">Sale price</TableHead>
              <TableHead className="w-14" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={5}>
                    <Skeleton className="h-5 w-full" />
                  </TableCell>
                </TableRow>
              ))
            ) : filteredRows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center py-8 text-zinc-500">
                  {rows.length === 0 ? 'No products yet. Add your first product.' : 'Nothing found'}
                </TableCell>
              </TableRow>
            ) : (
              filteredRows.slice(0, shown).map((row) => {
                const unit = row.stock?.unit ?? row.variant?.unit ?? row.product.unit;
                const attributes = Object.values(row.stock?.attributes ?? {}).join(', ');
                return (
                  <TableRow key={row.key}>
                    <TableCell className="cell-title">
                      <div className="font-semibold">{row.product.name}</div>
                      <div className="text-xs text-zinc-500">
                        {[attributes, row.variant?.sku ?? row.product.code, row.product.category?.name, row.variant?.is_active === false && 'Not for sale']
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </TableCell>
                    <TableCell align="right" label="In stock" className="font-tabular">
                      <span className="inline-flex flex-wrap items-center justify-end gap-2">
                        {row.quantity <= 0 ? (
                          <Badge variant="destructive">Finished</Badge>
                        ) : (
                          isLow(row) && <Badge variant="warning">Low</Badge>
                        )}
                        <span className="font-semibold">{formatQuantity(row.quantity, unit)}</span>
                      </span>
                    </TableCell>
                    <TableCell align="right" className="cell-desktop font-tabular text-zinc-600">
                      {row.variant ? formatCurrency(Number(row.variant.purchase_price)) : 'Not set'}
                    </TableCell>
                    <TableCell align="right" label="Sale price" className="font-tabular font-semibold">
                      {row.variant ? formatCurrency(Number(row.variant.selling_price)) : 'Not set'}
                      {row.variant && <span className="font-normal text-zinc-500"> / {unit}</span>}
                    </TableCell>
                    <TableCell align="right" className="cell-menu">
                      <RowMenu
                        label={`Actions for ${row.product.name} ${row.variant?.sku ?? ''}`.trim()}
                        actions={[
                          {
                            label: 'Edit or change price',
                            icon: <Pencil className="w-4 h-4" />,
                            onSelect: () => setEditing(row.product),
                          },
                          ...(row.variant
                            ? [
                                // A product taken off sale cannot be bought either.
                                ...(row.variant.is_active === false
                                  ? []
                                  : [
                                      {
                                        label: 'Buy more',
                                        icon: <ShoppingBag className="w-4 h-4" />,
                                        onSelect: () => navigate(`/purchases/new?variant=${row.key}`),
                                      },
                                    ]),
                                {
                                  label: 'Correct stock count',
                                  icon: <ClipboardCheck className="w-4 h-4" />,
                                  onSelect: () => setCountRow(row),
                                },
                                {
                                  label: 'Low stock alert',
                                  icon: <Bell className="w-4 h-4" />,
                                  onSelect: () => setLevelRow(row),
                                },
                              ]
                            : []),
                          {
                            label: 'Delete product',
                            icon: <Trash2 className="w-4 h-4" />,
                            danger: true,
                            onSelect: () => void handleDelete(row.product),
                          },
                        ]}
                      />
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
        {filteredRows.length > shown && (
          <div className="flex justify-center p-3">
            <Button variant="outline" size="sm" onClick={() => setShown(shown + ROWS)}>
              Show more ({filteredRows.length - shown} left)
            </Button>
          </div>
        )}
      </Card>

      {adding && (
        <AddProductDialog
          categories={categories}
          initialCategoryId={lastCategory}
          onClose={() => setAdding(false)}
          onSaved={load}
        />
      )}
      {addingCategory && (
        <AddCategoryDialog
          categories={categories}
          onClose={() => setAddingCategory(false)}
          onCreated={(category) => {
            setLastCategory(category.id);
            void load();
          }}
        />
      )}
      {editing && (
        <EditProductDialog
          product={editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={load}
        />
      )}
      {levelRow?.variant && (
        <LowStockDialog
          row={levelRow}
          variantId={levelRow.variant.id}
          onClose={() => setLevelRow(null)}
          onSaved={updateStock}
        />
      )}
      {countRow?.variant && (
        <StockCountDialog
          row={countRow}
          variantId={countRow.variant.id}
          onClose={() => setCountRow(null)}
          onSaved={updateStock}
        />
      )}
    </PageContainer>
  );
}

const REASONS = ['Damaged', 'Lost or stolen', 'Used in the shop', 'Counted wrong before', 'Found again'];

function StockCountDialog({
  row,
  variantId,
  onClose,
  onSaved,
}: {
  row: StockRow;
  variantId: string;
  onClose: () => void;
  onSaved: (updated: InventoryItem) => void;
}) {
  const unit = row.stock?.unit ?? row.variant?.unit ?? row.product.unit;
  const [count, setCount] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  const typed = count.trim();
  const isValid = /^\d+(\.\d{1,3})?$/.test(typed);
  // Sent as a difference, so a sale made meanwhile is not undone.
  const difference = isValid ? roundQuantity(Number(typed) - row.quantity) : 0;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!isValid) return setError('Enter how much is on the shelf: 0 or more, with up to 3 decimals.');
    if (difference === 0) return setError('This is the same as the app, so there is nothing to correct.');
    if (!reason) return setError('Choose a reason.');
    setSaving(true);
    setError(undefined);
    try {
      onSaved(await adjustStock(variantId, difference, reason));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not correct the stock.');
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Correct stock count"
      description={`${row.product.name}. The app shows ${formatQuantity(row.quantity, unit)}.`}
      maxWidth="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="stock-count" isLoading={saving}>
            Save
          </Button>
        </>
      }
    >
      <form id="stock-count" onSubmit={save} className="space-y-4 px-1">
        {error && <p role="alert" className="text-sm font-medium text-rose-600">{error}</p>}
        <Input
          label={`How much is on the shelf now? (${unit})`}
          id="stock-count-now"
          inputMode="decimal"
          autoFocus
          value={count}
          onChange={(e) => setCount(e.target.value)}
          helperText="New stock from a supplier? Use Buy more instead."
        />
        <Select label="Reason" value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="">Choose a reason</option>
          {REASONS.map((text) => (
            <option key={text} value={text}>
              {text}
            </option>
          ))}
        </Select>
        {difference !== 0 && (
          <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">
            {formatQuantity(Math.abs(difference), unit)}{' '}
            {difference < 0
              ? 'less. Its cost is taken off your profit as a stock loss.'
              : 'more. Its cost is added back to your profit.'}
          </p>
        )}
      </form>
    </Dialog>
  );
}

function LowStockDialog({
  row,
  variantId,
  onClose,
  onSaved,
}: {
  row: StockRow;
  variantId: string;
  onClose: () => void;
  onSaved: (updated: InventoryItem) => void;
}) {
  const [level, setLevel] = useState(row.level > 0 ? String(row.level) : '');
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const value = level.trim() || '0';
    if (!/^\d+(\.\d{1,3})?$/.test(value)) {
      setError('Enter a number of 0 or more, with up to 3 decimals.');
      return;
    }
    setSaving(true);
    setError(undefined);
    try {
      onSaved(await updateReorderLevel(variantId, value));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the alert.');
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Low stock alert"
      description={row.product.name}
      maxWidth="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="low-stock" isLoading={saving}>
            Save
          </Button>
        </>
      }
    >
      <form id="low-stock" onSubmit={save} className="px-1">
        <Input
          label={`Tell me when stock reaches (${row.stock?.unit ?? row.product.unit})`}
          id="low-stock-level"
          inputMode="decimal"
          autoFocus
          value={level}
          onChange={(e) => setLevel(e.target.value)}
          error={error}
          helperText="Leave empty for no alert."
        />
      </form>
    </Dialog>
  );
}
