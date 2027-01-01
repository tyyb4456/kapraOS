import { useCallback, useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Printer, Search, Pencil, Trash2, Undo2 } from 'lucide-react';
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
import { getSales, updateSale, deleteSale } from '../../lib/api/sales.ts';
import { getCustomers } from '../../lib/api/customers.ts';
import { SaleReturnDialog } from '../../components/returns/SaleReturnDialog.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { isOwnerRole } from '../../context/identity.ts';
import type { Sale, Customer, PaymentMethod } from '../../types/index.ts';
import { usePrintReceipt } from '../../components/sales/usePrintReceipt.tsx';
import { daysAgo, isDay, periodRange, usePeriod } from '../../lib/usePeriod.ts';
import { useDebounced, usePagedList } from '../../lib/usePagedList.ts';

type PaymentFilter = PaymentMethod | 'khata' | 'all';

export function SalesPage() {
  const { role } = useAuth();
  const isOwner = isOwnerRole(role); // staff may only view and print
  const [searchTerm, setSearchTerm] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('all');
  const [error, setError] = useState<string | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [editing, setEditing] = useState<Sale | null>(null);
  const [editData, setEditData] = useState({ customer_id: '', invoice_number: '', discount: 0 });
  const [submitting, setSubmitting] = useState(false);
  const [returning, setReturning] = useState<Sale | null>(null);

  const { printReceipt, printingId, error: printError, receipt } = usePrintReceipt();
  const search = useDebounced(searchTerm.trim());

  const { period, hasChosen, setPeriod } = usePeriod('today', search, searchTerm);
  const today = daysAgo(0);

  const load = useCallback(
    (limit: number, offset: number) => {
      return getSales({
        search: search || undefined,
        payment: paymentFilter === 'all' ? undefined : paymentFilter,
        ...periodRange(period),
        limit,
        offset,
      });
    },
    [search, paymentFilter, period],
  );
  const {
    items: sales,
    hasMore,
    loading,
    loadingMore,
    error: listError,
    reload,
    loadMore,
  } = usePagedList<Sale>(load);

  useEffect(() => {
    getCustomers()
      .then(setCustomers)
      .catch(() => undefined);
  }, []);

  const getPaymentLabel = (sale: Sale) => {
    const labels: Record<string, string> = {
      cash: 'Cash',
      card: 'Card',
      bank: 'Bank',
      jazzcash: 'JazzCash',
      easypaisa: 'Easypaisa',
      other: 'Other',
    };
    const methods = sale.payment_methods ?? (sale.payment_method ? [sale.payment_method] : []);
    const names = methods.map((method) => labels[method] ?? method);
    // Whatever was not paid at the counter went on khata, even if it is cleared now.
    if (toNum(sale.due_amount) > 0) names.push('Khata');
    return names.join(' + ') || 'Nothing to pay';
  };

  const toNum = (v: number | string | null | undefined): number => {
    const n = Number(v ?? 0);
    return Number.isFinite(n) ? n : 0;
  };

  const getSaleAmounts = (sale: Sale) => {
    const gross = toNum(sale.total_amount);
    const returned = toNum(sale.returned_total);
    const netRaw = sale.net_total;
    const net = netRaw === null || netRaw === undefined ? gross - returned : toNum(netRaw);
    return { gross, returned, net };
  };

  /** Only what is unusual about a bill: a plain paid bill shows nothing extra. */
  const getStatusBadge = (sale: Sale) => {
    const { gross, returned, net } = getSaleAmounts(sale);
    if (sale.status === 'cancelled') return <Badge variant="destructive">Cancelled</Badge>;
    // Fully returned bills keep their completed/partial status on the server.
    if (sale.status === 'returned' || (returned > 0.005 && net <= 0.005 && gross > 0)) {
      return <Badge variant="secondary">Returned</Badge>;
    }
    if (returned > 0.005) {
      return <Badge variant="neutral">{formatCurrency(returned)} returned</Badge>;
    }
    return null;
  };

  let emptyMessage = 'No sales yet';
  if (search || paymentFilter !== 'all') emptyMessage = 'No sales found';
  else if (period === today) emptyMessage = 'No sales today';
  else if (isDay(period)) emptyMessage = 'No sales on this day';
  else if (period) emptyMessage = 'No sales in these days';

  const openEdit = (sale: Sale) => {
    setEditing(sale);
    setEditData({
      customer_id: sale.customer_id ?? '',
      invoice_number: sale.invoice_number ?? '',
      discount: Number(sale.discount ?? 0) || 0,
    });
    setError(null);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSubmitting(true);
    setError(null);
    try {
      await updateSale(editing.id, {
        customer_id: editData.customer_id || null,
        invoice_number: editData.invoice_number || null,
        discount: editData.discount || 0,
      });
      setEditing(null);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the bill.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (sale: Sale) => {
    if (!window.confirm(
      `Delete bill ${sale.invoice_number || ''}? The stock goes back on the shelf and ` +
      `payments on this bill are deleted too. This cannot be undone.`
    )) {
      return;
    }
    setError(null);
    try {
      await deleteSale(sale.id);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the bill.');
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="Sales"
        actions={
          <Link to="/sales/new">
            <Button leftIcon={<Plus className="w-4 h-4" />}>New Sale</Button>
          </Link>
        }
      />

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex-1">
          <Input
            type="search"
            aria-label="Search sales"
            placeholder="Search all bills by number or customer"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            leftIcon={<Search className="w-4 h-4" />}
          />
        </div>
        <div className="sm:w-44">
          <Select
            aria-label="Payment"
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value as PaymentFilter)}
          >
            <option value="all">All payments</option>
            <option value="cash">Cash</option>
            <option value="khata">Khata, not paid yet</option>
            <option value="jazzcash">JazzCash</option>
            <option value="easypaisa">Easypaisa</option>
            <option value="bank">Bank</option>
            <option value="card">Card</option>
            <option value="other">Other</option>
          </Select>
        </div>
      </div>

      <PeriodFilter period={period} onChange={setPeriod} />

      {!editing && (error ?? printError ?? listError) && (
        <Alert variant="danger">{error ?? printError ?? listError}</Alert>
      )}

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Bill</TableHead>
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
            ) : sales.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="text-center py-8 text-zinc-500">
                  <p>{emptyMessage}</p>
                  {search && hasChosen ? (
                    <Button variant="outline" size="sm" className="mt-3" onClick={() => setPeriod('')}>
                      Search all dates
                    </Button>
                  ) : period === today ? (
                    <Button variant="outline" size="sm" className="mt-3" onClick={() => setPeriod('7days')}>
                      Show last 7 days
                    </Button>
                  ) : null}
                </TableCell>
              </TableRow>
            ) : (
              sales.map((sale) => {
                const { net } = getSaleAmounts(sale);
                const left = toNum(sale.khata_due ?? sale.due_amount);
                // "Paid" is news only on a bill that started on khata.
                const cleared = left === 0 && toNum(sale.due_amount) > 0 && net > 0.005;
                return (
                  <TableRow key={sale.id}>
                    <TableCell className="cell-title">
                      <div className="font-semibold">{sale.customer_name || 'Walk-in customer'}</div>
                      <div className="text-xs text-zinc-500">
                        {[sale.invoice_number, formatDate(sale.created_at, true)]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </TableCell>
                    <TableCell label="Payment">
                      <span className="inline-flex flex-wrap items-center justify-end sm:justify-start gap-2">
                        {getPaymentLabel(sale)}
                        {left > 0 && (
                          <Badge variant="warning">{formatCurrency(left)} left to pay</Badge>
                        )}
                        {cleared && sale.status !== 'cancelled' && (
                          <Badge variant="success">Paid</Badge>
                        )}
                        {getStatusBadge(sale)}
                      </span>
                    </TableCell>
                    <TableCell align="right" label="Total" className="font-tabular font-semibold">
                      {formatCurrency(net)}
                    </TableCell>
                    <TableCell align="right" className="cell-menu">
                      <RowMenu
                        label={`Actions for bill ${sale.invoice_number || ''}`.trim()}
                        actions={[
                          {
                            label: 'Print bill',
                            icon: <Printer className="w-4 h-4" />,
                            disabled: printingId !== null,
                            onSelect: () => void printReceipt(sale.id),
                          },
                          ...(isOwner
                            ? [
                                {
                                  label: 'Return items',
                                  icon: <Undo2 className="w-4 h-4" />,
                                  onSelect: () => {
                                    setReturning(sale);
                                    setError(null);
                                  },
                                },
                                {
                                  label: 'Edit',
                                  icon: <Pencil className="w-4 h-4" />,
                                  onSelect: () => openEdit(sale),
                                },
                                {
                                  label: 'Delete bill',
                                  icon: <Trash2 className="w-4 h-4" />,
                                  danger: true,
                                  onSelect: () => void handleDelete(sale),
                                },
                              ]
                            : []),
                        ]}
                      />
                    </TableCell>
                  </TableRow>
                );
              })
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
        title="Edit bill"
        description="To change the products or quantities, delete this bill and make it again."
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
            label="Customer"
            value={editData.customer_id}
            onChange={(e) => setEditData({ ...editData, customer_id: e.target.value })}
          >
            <option value="">Walk-in customer</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Input
            label="Bill number"
            value={editData.invoice_number}
            onChange={(e) => setEditData({ ...editData, invoice_number: e.target.value })}
          />
          <NumberInput
            label="Discount on bill (Rs)"
            value={editData.discount}
            onChange={(discount) => setEditData({ ...editData, discount })}
          />
        </form>
      </Dialog>

      <SaleReturnDialog
        sale={returning}
        onClose={() => setReturning(null)}
        onSuccess={() => reload()}
      />
      {receipt}
    </PageContainer>
  );
}