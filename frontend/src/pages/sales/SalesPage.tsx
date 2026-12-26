import { useCallback, useState, useEffect } from 'react';
import type { ReactNode } from 'react';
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
  Dialog,
  DatePicker,
} from '../../components/ui/index.ts';
import { formatCurrency, formatDate, localDayRange, toDateInput } from '../../lib/formatters.ts';
import { getSales, updateSale, deleteSale } from '../../lib/api/sales.ts';
import { getCustomers } from '../../lib/api/customers.ts';
import { SaleReturnDialog } from '../../components/returns/SaleReturnDialog.tsx';
import type { Sale, Customer } from '../../types/index.ts';
import { usePrintReceipt } from '../../components/sales/usePrintReceipt.tsx';
import { useDebounced, usePagedList } from '../../lib/usePagedList.ts';

export function SalesPage() {
  const [searchTerm, setSearchTerm] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [editing, setEditing] = useState<Sale | null>(null);
  const [editData, setEditData] = useState({ customer_id: '', invoice_number: '', discount: 0 });
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [returning, setReturning] = useState<Sale | null>(null);

  const { printReceipt, printingId, error: printError, receipt } = usePrintReceipt();
  const search = useDebounced(searchTerm.trim());
  const load = useCallback(
    (limit: number, offset: number) =>
      getSales({ search: search || undefined, ...(dateFilter ? localDayRange(dateFilter) : {}), limit, offset }),
    [search, dateFilter],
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

  const filteredSales = sales.filter((sale) => {
    if (paymentFilter !== 'all') {
      // Part-paid bills count too: the rest of the bill is on khata.
      const hasKhataBadge = !sale.payment_method || Number(sale.due_amount ?? 0) > 0;
      if (paymentFilter === 'khata') {
        if (!hasKhataBadge && (sale.payment_method as string | null | undefined) !== 'khata') return false;
      } else {
        const method = sale.payment_method === 'bank' ? 'bank_transfer' : sale.payment_method;
        if (method !== paymentFilter) return false;
      }
    }
    return true;
  });

  const getPaymentMethodBadge = (method?: string | null, paidAmount?: number, dueAmount?: number) => {
    if (!method || (paidAmount === 0 && (dueAmount ?? 0) > 0)) {
      return <Badge variant="warning" size="sm">Customer Khata</Badge>;
    }
    switch (method) {
      case 'cash':
        return <Badge variant="neutral" size="sm">Cash</Badge>;
      case 'card':
        return <Badge variant="secondary" size="sm">Card</Badge>;
      case 'bank':
        return <Badge variant="secondary" size="sm">Bank Transfer</Badge>;
      case 'jazzcash':
        return <Badge variant="secondary" size="sm">JazzCash</Badge>;
      case 'easypaisa':
        return <Badge variant="secondary" size="sm">Easypaisa</Badge>;
      case 'other':
        return <Badge variant="secondary" size="sm">Other</Badge>;
      default:
        return <Badge variant="neutral" size="sm">{method}</Badge>;
    }
  };

  const toNum = (v: number | string | null | undefined): number => {
    const n = Number(v ?? 0);
    return Number.isFinite(n) ? n : 0;
  };

  const todayStr = () => toDateInput(new Date());

  const getSaleAmounts = (sale: Sale) => {
    const gross = toNum(sale.total_amount);
    const returned = toNum(sale.returned_total);
    const netRaw = sale.net_total;
    const net = netRaw === null || netRaw === undefined ? gross - returned : toNum(netRaw);
    return { gross, returned, net };
  };

  const getStatusBadge = (sale: Sale) => {
    const { gross, returned, net } = getSaleAmounts(sale);
    // Fully returned => show Returned even though backend keeps completed/partial.
    if (returned > 0.005 && net <= 0.005 && gross > 0) {
      return (
        <span className="inline-flex items-center gap-1">
          <Badge variant="secondary" size="sm">Returned</Badge>
        </span>
      );
    }
    let base: ReactNode;
    switch (sale.status) {
      case 'completed':
        base = <Badge variant="success" size="sm">Completed</Badge>;
        break;
      case 'partial':
        base = <Badge variant="warning" size="sm">Partial</Badge>;
        break;
      case 'cancelled':
        base = <Badge variant="destructive" size="sm">Cancelled</Badge>;
        break;
      case 'returned':
        base = <Badge variant="secondary" size="sm">Returned</Badge>;
        break;
      default:
        base = <Badge variant="neutral" size="sm">{sale.status}</Badge>;
        break;
    }
    if (returned > 0.005) {
      return (
        <span className="inline-flex flex-wrap items-center gap-1">
          {base}
          <Badge variant="neutral" size="sm" title={`${sale.returns_count ?? 0} return(s), Rs. ${returned} deducted`}>
            −{formatCurrency(returned)} returned
          </Badge>
        </span>
      );
    }
    return base;
  };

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
      setError(err instanceof Error ? err.message : 'Failed to update sale');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (sale: Sale) => {
    if (!window.confirm(
      `Void sale ${sale.invoice_number || sale.id}? Stock will be put back and its ledger posting removed. ` +
      `Allocated payments on this sale are voided too. This cannot be undone.`
    )) {
      return;
    }
    setDeletingId(sale.id);
    setError(null);
    try {
      await deleteSale(sale.id);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete sale');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="Sales & Counter Orders"
        description="View past receipts, cash transactions, Khata billing, and POS order details."
        breadcrumbs={[
          { label: 'Sales', href: '/sales' },
          { label: 'Orders' },
        ]}
        actions={
          <Link to="/sales/new">
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="w-4 h-4" />}
            >
              New Sale (POS)
            </Button>
          </Link>
        }
      />

      <Card>
        <CardContent className="p-3.5 sm:p-4">
          <div className="flex flex-col sm:flex-row items-center gap-3">
            <div className="flex-1 w-full">
              <Input
                placeholder="Search by invoice number or customer name..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                leftIcon={<Search className="w-4 h-4" />}
              />
            </div>
            <div className="w-full sm:w-48">
              <DatePicker
                value={dateFilter}
                onChange={setDateFilter}
                placeholder="Filter by date"
              />
            </div>
            <div className="flex gap-2 w-full sm:w-auto">
              <Button
                variant={dateFilter === todayStr() ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setDateFilter(todayStr())}
              >
                Today
              </Button>
              {dateFilter && (
                <Button variant="ghost" size="sm" onClick={() => setDateFilter('')}>
                  All Dates
                </Button>
              )}
            </div>
            <div className="w-full sm:w-44">
              <Select
                value={paymentFilter}
                onChange={(e) => setPaymentFilter(e.target.value)}
              >
                <option value="all">All Payment Methods</option>
                <option value="cash">Cash</option>
                <option value="khata">Customer Khata</option>
                <option value="card">Card</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="jazzcash">JazzCash</option>
                <option value="easypaisa">Easypaisa</option>
                <option value="other">Other</option>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {(error ?? printError ?? listError) && (
        <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-md text-sm text-rose-700">
          {error ?? printError ?? listError}
        </div>
      )}

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Invoice #</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Payment Method</TableHead>
              <TableHead align="right">Subtotal</TableHead>
              <TableHead align="right">Remaining (Net)</TableHead>
              <TableHead>Status</TableHead>
              <TableHead align="right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-32" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell align="right"><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell align="right"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell align="right"><Skeleton className="h-4 w-16" /></TableCell>
                </TableRow>
              ))
            ) : filteredSales.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="text-center py-8 text-zinc-500">
                  {searchTerm ? 'No matching sales found' : 'No sales recorded yet'}
                </TableCell>
              </TableRow>
            ) : (
              filteredSales.map((sale) => {
                const { gross, returned, net } = getSaleAmounts(sale);
                const hasReturn = returned > 0.005;
                return (
                <TableRow key={sale.id}>
                  <TableCell className="font-mono text-xs font-medium text-zinc-900">
                    {sale.invoice_number || '—'}
                  </TableCell>
                  <TableCell className="text-xs text-zinc-600">
                    {formatDate(sale.created_at, true)}
                  </TableCell>
                  <TableCell className="font-medium text-zinc-900">
                    {sale.customer_name || 'Walk-in Customer'}
                  </TableCell>
                  <TableCell>
                    {getPaymentMethodBadge(sale.payment_method, toNum(sale.paid_amount), toNum(sale.due_amount))}
                    {toNum(sale.paid_amount) > 0 && toNum(sale.due_amount) > 0 && (
                      <div className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
                        {formatCurrency(toNum(sale.due_amount))} on khata
                      </div>
                    )}
                  </TableCell>
                  <TableCell align="right" className="font-tabular text-zinc-600">
                    {formatCurrency(toNum(sale.subtotal))}
                  </TableCell>
                  <TableCell align="right" className="font-tabular font-semibold text-zinc-900">
                    <div className="flex flex-col items-end gap-0.5">
                      <span className={hasReturn ? 'text-emerald-700' : ''}>{formatCurrency(net)}</span>
                      {hasReturn && (
                        <span className="text-[11px] font-normal text-zinc-500">
                          <span className="line-through">{formatCurrency(gross)}</span>
                          <span className="ml-1 text-rose-600">−{formatCurrency(returned)}</span>
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>{getStatusBadge(sale)}</TableCell>
                  <TableCell align="right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs px-2"
                        disabled={printingId !== null}
                        onClick={() => printReceipt(sale.id)}
                      >
                        Print Bill
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 w-7 px-0"
                        title="Customer return (put stock back, reduce Khata)"
                        onClick={() => {
                          setReturning(sale);
                          setError(null);
                        }}
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 w-7 px-0"
                        title="Edit sale (customer / invoice / discount)"
                        onClick={() => openEdit(sale)}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 w-7 px-0 text-rose-600 hover:bg-rose-50"
                        title="Void sale"
                        disabled={deletingId === sale.id}
                        onClick={() => handleDelete(sale)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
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
        title="Edit Sale"
        description="Fix customer, invoice number or bill discount. Stock and ledger are reposted automatically. To change items or quantities, void and re-enter the sale."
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
        <form onSubmit={handleEditSubmit} className="space-y-3.5">
          <Select
            label="Customer (empty = walk-in)"
            value={editData.customer_id}
            onChange={(e) => setEditData({ ...editData, customer_id: e.target.value })}
          >
            <option value="">Walk-in Customer</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Input
            label="Invoice Number"
            value={editData.invoice_number}
            onChange={(e) => setEditData({ ...editData, invoice_number: e.target.value })}
          />
          <Input
            label="Bill Discount (PKR)"
            type="number"
            step="0.01"
            min="0"
            value={editData.discount}
            onChange={(e) => setEditData({ ...editData, discount: parseFloat(e.target.value) || 0 })}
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