import { useCallback, useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search, Pencil, Trash2, Undo2 } from 'lucide-react';
import {
  PageContainer,
  PageHeader,
} from '../../components/layout/index.ts';
import {
  Button,
  Input,
  Select,
  Alert,
  Card,
  NumberInput,
  RowMenu,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  Badge,
  Skeleton,
  Dialog,
  PeriodFilter,
} from '../../components/ui/index.ts';
import { formatCurrency, formatDate } from '../../lib/formatters.ts';
import { getPurchases, updatePurchase, deletePurchase } from '../../lib/api/purchases.ts';
import { getSuppliers } from '../../lib/api/suppliers.ts';
import { PurchaseReturnDialog } from '../../components/returns/PurchaseReturnDialog.tsx';
import type { Purchase, Supplier } from '../../types/index.ts';
import { daysAgo, periodRange, usePeriod } from '../../lib/usePeriod.ts';
import { useDebounced, usePagedList } from '../../lib/usePagedList.ts';

export function PurchasesPage() {
  const [searchTerm, setSearchTerm] = useState('');
  const [unpaidOnly, setUnpaidOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [editing, setEditing] = useState<Purchase | null>(null);
  const [editData, setEditData] = useState({ supplier_id: '', invoice_number: '', discount: 0 });
  const [submitting, setSubmitting] = useState(false);
  const [returning, setReturning] = useState<Purchase | null>(null);

  const search = useDebounced(searchTerm.trim());
  const { period, hasChosen, setPeriod } = usePeriod('30days', search, searchTerm);
  const load = useCallback(
    (limit: number, offset: number) =>
      getPurchases({
        search: search || undefined,
        unpaid: unpaidOnly || undefined,
        ...periodRange(period),
        limit,
        offset,
      }),
    [search, unpaidOnly, period],
  );
  const {
    items: purchases,
    hasMore,
    loading,
    loadingMore,
    error: listError,
    reload,
    loadMore,
  } = usePagedList<Purchase>(load);

  useEffect(() => {
    getSuppliers()
      .then(setSuppliers)
      .catch(() => undefined);
  }, []);

  const toNum = (v: number | string | null | undefined): number => {
    const n = Number(v ?? 0);
    return Number.isFinite(n) ? n : 0;
  };

  const getPurchaseAmounts = (purchase: Purchase) => {
    const gross = toNum(purchase.total_amount);
    const returned = toNum(purchase.returned_total);
    const netRaw = purchase.net_total;
    const net = netRaw === null || netRaw === undefined ? gross - returned : toNum(netRaw);
    return { gross, returned, net };
  };

  /** Only what is unusual: a received purchase shows nothing extra. */
  const getStatusBadge = (purchase: Purchase) => {
    const { gross, returned, net } = getPurchaseAmounts(purchase);
    if (purchase.status === 'cancelled') return <Badge variant="destructive">Cancelled</Badge>;
    if (purchase.status === 'pending' || purchase.status === 'ordered') {
      return <Badge variant="warning">Not arrived</Badge>;
    }
    if (returned > 0.005 && net <= 0.005 && gross > 0) {
      return <Badge variant="secondary">Returned</Badge>;
    }
    if (returned > 0.005) {
      return <Badge variant="neutral">{formatCurrency(returned)} returned</Badge>;
    }
    return null;
  };

  let emptyMessage = 'No purchases in these days';
  if (search) emptyMessage = 'No purchases found';
  else if (unpaidOnly) emptyMessage = 'No unpaid bills in these days';
  else if (period === daysAgo(0)) emptyMessage = 'No purchases today';

  const openEdit = (purchase: Purchase) => {
    setEditing(purchase);
    setEditData({
      supplier_id: purchase.supplier_id ?? '',
      invoice_number: purchase.order_number ?? '',
      // Round-trip the stored discount: PATCH replaces it, so seeding 0
      // here silently wiped any existing discount on unrelated edits.
      discount: toNum(purchase.discount),
    });
    setError(null);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSubmitting(true);
    setError(null);
    try {
      await updatePurchase(editing.id, {
        supplier_id: editData.supplier_id || undefined,
        invoice_number: editData.invoice_number || null,
        discount: editData.discount,
      });
      setEditing(null);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update purchase');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (purchase: Purchase) => {
    if (!window.confirm(
      `Delete purchase ${purchase.order_number || ''}? Its stock is taken off your shelf. ` +
      `This does not work if the goods are already sold. This cannot be undone.`
    )) {
      return;
    }
    setError(null);
    try {
      await deletePurchase(purchase.id);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete purchase');
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="Purchases"
        actions={
          <Link to="/purchases/new">
            <Button leftIcon={<Plus className="w-4 h-4" />}>New Purchase</Button>
          </Link>
        }
      />

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex-1">
          <Input
            type="search"
            aria-label="Search purchases"
            placeholder="Search all purchases by bill number or supplier"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            leftIcon={<Search className="w-4 h-4" />}
          />
        </div>
        <div className="sm:w-44">
          <Select
            aria-label="Payment"
            value={unpaidOnly ? 'unpaid' : 'all'}
            onChange={(e) => setUnpaidOnly(e.target.value === 'unpaid')}
          >
            <option value="all">All bills</option>
            <option value="unpaid">Not paid yet</option>
          </Select>
        </div>
      </div>

      <PeriodFilter period={period} onChange={setPeriod} />

      {!editing && (error ?? listError) && <Alert variant="danger">{error ?? listError}</Alert>}

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Purchase</TableHead>
              <TableHead>Payment</TableHead>
              <TableHead align="right">Total</TableHead>
              <TableHead className="w-14" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={4}>
                    <Skeleton className="h-5 w-full" />
                  </TableCell>
                </TableRow>
              ))
            ) : purchases.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="text-center py-8 text-zinc-500">
                  <p>{emptyMessage}</p>
                  {search && hasChosen && (
                    <Button variant="outline" size="sm" className="mt-3" onClick={() => setPeriod('')}>
                      Search all dates
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ) : (
              purchases.map((purchase) => (
                <TableRow key={purchase.id}>
                  <TableCell className="cell-title">
                    {purchase.supplier_id ? (
                      <Link
                        to={`/suppliers/${purchase.supplier_id}`}
                        className="font-semibold hover:underline"
                      >
                        {purchase.supplier_name || 'Supplier'}
                      </Link>
                    ) : (
                      <span className="font-semibold">{purchase.supplier_name || 'No supplier'}</span>
                    )}
                    <div className="text-xs text-zinc-500">
                      {[
                        purchase.order_number,
                        formatDate(purchase.created_at),
                        `${purchase.items_count} ${purchase.items_count === 1 ? 'item' : 'items'}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </TableCell>
                  <TableCell label="Payment">
                    <span className="inline-flex flex-wrap items-center justify-end sm:justify-start gap-2">
                      {toNum(purchase.khata_due) > 0 ? (
                        <Badge variant="warning">{formatCurrency(toNum(purchase.khata_due))} left to pay</Badge>
                      ) : (
                        getPurchaseAmounts(purchase).net > 0.005 && <Badge variant="success">Paid</Badge>
                      )}
                      {getStatusBadge(purchase)}
                    </span>
                  </TableCell>
                  <TableCell align="right" label="Total" className="font-tabular font-semibold">
                    {formatCurrency(getPurchaseAmounts(purchase).net)}
                  </TableCell>
                  <TableCell align="right" className="cell-menu">
                    <RowMenu
                      label={`Actions for purchase ${purchase.order_number || ''}`.trim()}
                      actions={[
                        {
                          label: 'Return to supplier',
                          icon: <Undo2 className="w-4 h-4" />,
                          onSelect: () => {
                            setReturning(purchase);
                            setError(null);
                          },
                        },
                        {
                          label: 'Edit',
                          icon: <Pencil className="w-4 h-4" />,
                          onSelect: () => openEdit(purchase),
                        },
                        {
                          label: 'Delete purchase',
                          icon: <Trash2 className="w-4 h-4" />,
                          danger: true,
                          onSelect: () => void handleDelete(purchase),
                        },
                      ]}
                    />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        {hasMore && !loading && (
          <div className="flex justify-center p-3">
            <Button variant="outline" size="sm" onClick={loadMore} isLoading={loadingMore}>
              Load more
            </Button>
          </div>
        )}
      </Card>

      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title="Edit purchase"
        description="To change the products or quantities, delete this purchase and make it again."
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={handleEditSubmit} disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Changes'}
            </Button>
          </>
        }
      >
        <form onSubmit={handleEditSubmit} className="space-y-4 px-1">
          {error && <p role="alert" className="text-sm font-medium text-rose-600">{error}</p>}
          <Select
            label="Supplier"
            value={editData.supplier_id}
            onChange={(e) => setEditData({ ...editData, supplier_id: e.target.value })}
          >
            <option value="">Keep current supplier</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Input
            label="Bill or bilty number"
            value={editData.invoice_number}
            onChange={(e) => setEditData({ ...editData, invoice_number: e.target.value })}
          />
          <NumberInput
            label="Discount (Rs)"
            value={editData.discount}
            onChange={(discount) => setEditData({ ...editData, discount })}
          />
        </form>
      </Dialog>

      <PurchaseReturnDialog
        purchase={returning}
        onClose={() => setReturning(null)}
        onSuccess={() => reload()}
      />
    </PageContainer>
  );
}