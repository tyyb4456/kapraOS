import { useState, useEffect } from 'react';
import { Pencil, Search } from 'lucide-react';
import {
  PageContainer,
  PageHeader,
} from '../../components/layout/index.ts';
import {
  Button,
  Dialog,
  Input,
  Select,
  Card,
  CardContent,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  Badge,
  Skeleton,
} from '../../components/ui/index.ts';
import { formatCurrency, formatQuantity } from '../../lib/formatters.ts';
import { getInventory, updateReorderLevel } from '../../lib/api/inventory.ts';
import type { InventoryItem } from '../../types/index.ts';

export function InventoryPage() {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editing, setEditing] = useState<InventoryItem | null>(null);
  const [levelInput, setLevelInput] = useState('');
  const [levelError, setLevelError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const openEditor = (item: InventoryItem) => {
    const level = Number(item.low_stock_threshold ?? 0);
    setEditing(item);
    setLevelInput(level > 0 ? String(level) : '');
    setLevelError(null);
  };

  const saveLevel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || saving) return;
    const value = levelInput.trim() || '0';
    if (!/^\d+(\.\d{1,3})?$/.test(value)) {
      setLevelError('Enter a number of 0 or more, with up to 3 decimals.');
      return;
    }
    try {
      setSaving(true);
      setLevelError(null);
      const updated = await updateReorderLevel(editing.variant_id, value);
      setInventory((prev) =>
        prev.map((item) => (item.variant_id === updated.variant_id ? updated : item)),
      );
      setEditing(null);
    } catch (err) {
      setLevelError(err instanceof Error ? err.message : 'Failed to save reorder level');
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const loadInventory = async () => {
      try {
        setLoading(true);
        const data = await getInventory();
        setInventory(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load inventory');
      } finally {
        setLoading(false);
      }
    };
    loadInventory();
  }, []);

  const filteredInventory = inventory.filter((item) => {
    const matchesSearch =
      (item.sku || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (item.product_name || '').toLowerCase().includes(searchTerm.toLowerCase());

    if (!matchesSearch) return false;

    const qty = Number(item.quantity_on_hand ?? item.quantity ?? 0);
    const threshold = Number(item.low_stock_threshold ?? 0);

    if (statusFilter === 'out') {
      return qty <= 0;
    }
    if (statusFilter === 'low') {
      return threshold > 0 ? qty > 0 && qty <= threshold : false;
    }
    if (statusFilter === 'in') {
      return threshold > 0 ? qty > threshold : qty > 0;
    }
    return true;
  });

  const getStockStatusBadge = (qty: number, threshold?: number) => {
    if (qty <= 0) {
      return <Badge variant="destructive" size="sm">Out of Stock</Badge>;
    }
    if (threshold && qty <= threshold) {
      return <Badge variant="warning" size="sm">Low Stock</Badge>;
    }
    return <Badge variant="success" size="sm">Healthy</Badge>;
  };

  return (
    <PageContainer>
      <PageHeader
        title="Stock & Yardage Inventory"
        description="Monitor physical cloth rolls, meters on hand, piece quantities, and reorder levels."
        breadcrumbs={[
          { label: 'Inventory', href: '/inventory' },
          { label: 'Stock Levels' },
        ]}
      />

      <Card>
        <CardContent className="p-3.5 sm:p-4">
          <div className="flex flex-col sm:flex-row items-center gap-3">
            <div className="flex-1 w-full">
              <Input
                placeholder="Filter inventory by SKU or product name..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                leftIcon={<Search className="w-4 h-4" />}
              />
            </div>
            <div className="w-full sm:w-44">
              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All Stock Status</option>
                <option value="low">Low Stock Only</option>
                <option value="out">Out of Stock</option>
                <option value="in">Sufficient Stock</option>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {error && (
        <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-md text-sm text-rose-700">
          {error}
        </div>
      )}

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Variant SKU</TableHead>
              <TableHead>Fabric / Item Name</TableHead>
              <TableHead>Color / Specs</TableHead>
              <TableHead align="right">Qty On Hand</TableHead>
              <TableHead align="right">Reorder At</TableHead>
              <TableHead align="right">Cost Value</TableHead>
              <TableHead align="right">Retail Value</TableHead>
              <TableHead>Stock Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-32" /></TableCell>
                  <TableCell align="right"><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell align="right"><Skeleton className="h-4 w-16" /></TableCell>
                  <TableCell align="right"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell align="right"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-20" /></TableCell>
                </TableRow>
              ))
            ) : filteredInventory.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="text-center py-8 text-zinc-500">
                  {searchTerm || statusFilter !== 'all' ? 'No matching inventory items found' : 'No inventory items yet'}
                </TableCell>
              </TableRow>
            ) : (
              filteredInventory.map((item) => {
                const qty = Number(item.quantity_on_hand ?? item.quantity ?? 0);
                const cost = Number(item.cost_price ?? 0);
                const price = Number(item.selling_price ?? 0);
                const threshold = Number(item.low_stock_threshold ?? 0);

                return (
                  <TableRow key={item.id}>
                    <TableCell className="font-mono text-xs text-zinc-500">
                      {item.sku}
                    </TableCell>
                    <TableCell className="font-medium text-zinc-900">
                      {item.product_name}
                    </TableCell>
                    <TableCell className="text-xs text-zinc-600">
                      {Object.entries(item.attributes || {})
                        .map(([k, v]) => `${k}: ${v}`)
                        .join(', ') || '—'}
                    </TableCell>
                    <TableCell align="right" className="font-tabular font-semibold text-zinc-900">
                      {formatQuantity(qty, item.unit)}
                    </TableCell>
                    <TableCell align="right" className="font-tabular text-zinc-600">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-xs"
                        rightIcon={<Pencil className="w-3 h-3" />}
                        aria-label={`Set reorder level for ${item.product_name} ${item.sku}`}
                        onClick={() => openEditor(item)}
                      >
                        {threshold > 0 ? formatQuantity(threshold, item.unit) : 'Set'}
                      </Button>
                    </TableCell>
                    <TableCell align="right" className="font-tabular text-zinc-600">
                      {formatCurrency(qty * cost)}
                    </TableCell>
                    <TableCell align="right" className="font-tabular font-semibold text-zinc-900">
                      {formatCurrency(qty * price)}
                    </TableCell>
                    <TableCell>
                      {getStockStatusBadge(qty, threshold)}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>

      <Dialog
        open={editing !== null}
        onClose={() => {
          if (!saving) setEditing(null);
        }}
        title="Reorder level"
        description={editing ? `${editing.product_name} · ${editing.sku}` : undefined}
        maxWidth="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setEditing(null)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" form="reorder-level-form" isLoading={saving}>
              Save
            </Button>
          </>
        }
      >
        <form id="reorder-level-form" onSubmit={saveLevel}>
          <Input
            label={`Mark as low stock at or below (${editing?.unit ?? ''})`}
            id="reorder-level"
            inputMode="decimal"
            autoFocus
            value={levelInput}
            onChange={(e) => setLevelInput(e.target.value)}
            error={levelError ?? undefined}
            helperText="Leave empty for no alert."
          />
        </form>
      </Dialog>
    </PageContainer>
  );
}