import { useCallback, useState } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { PageContainer, PageHeader } from '../../components/layout/index.ts';
import {
  Alert,
  Button,
  Card,
  Dialog,
  Input,
  NumberInput,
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
import { formatCurrency, formatDate, toDateInput } from '../../lib/formatters.ts';
import { createExpense, deleteExpense, getExpenses, updateExpense } from '../../lib/api/expenses.ts';
import type { Expense, PaymentMethod } from '../../types/index.ts';
import { useDebounced, usePagedList } from '../../lib/usePagedList.ts';

// Must match backend ExpenseCategory enum; labels stay shop-friendly.
const categories = [
  { value: 'other', label: 'Tea, meals, other' },
  { value: 'utilities', label: 'Electricity and bills' },
  { value: 'rent', label: 'Shop rent' },
  { value: 'salary', label: 'Staff salary' },
  { value: 'transport', label: 'Transport' },
  { value: 'supplies', label: 'Bags and packing' },
  { value: 'maintenance', label: 'Repairs' },
  { value: 'marketing', label: 'Advertising' },
];

const methods: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'cash', label: 'Cash' },
  { value: 'bank', label: 'Bank' },
  { value: 'jazzcash', label: 'JazzCash' },
  { value: 'easypaisa', label: 'Easypaisa' },
  { value: 'card', label: 'Card' },
  { value: 'other', label: 'Other' },
];

const labelOf = (list: Array<{ value: string; label: string }>, value: string) =>
  list.find((entry) => entry.value === value)?.label ?? value;

export function ExpensesPage() {
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);

  const search = useDebounced(searchTerm.trim());
  const load = useCallback(
    (limit: number, offset: number) =>
      getExpenses({
        search: search || undefined,
        category: categoryFilter === 'all' ? undefined : categoryFilter,
        limit,
        offset,
      }),
    [search, categoryFilter],
  );
  const {
    items: expenses,
    hasMore,
    loading,
    loadingMore,
    error: listError,
    reload,
    loadMore,
  } = usePagedList<Expense>(load);

  const handleDelete = async (expense: Expense) => {
    const what = expense.description || labelOf(categories, expense.category);
    if (!window.confirm(`Delete "${what}" of ${formatCurrency(Number(expense.amount))}?`)) return;
    setError(null);
    try {
      await deleteExpense(expense.id);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the expense.');
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="Expenses"
        actions={
          <Button leftIcon={<Plus className="w-4 h-4" />} onClick={() => setAdding(true)}>
            Add expense
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-[1fr_14rem] gap-3">
        <Input
          type="search"
          aria-label="Search expenses"
          placeholder="Search expenses"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          leftIcon={<Search className="w-4 h-4" />}
        />
        <Select
          aria-label="Type"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          options={[{ value: 'all', label: 'All types' }, ...categories]}
        />
      </div>

      {(error ?? listError) && <Alert variant="danger">{error ?? listError}</Alert>}

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Expense</TableHead>
              <TableHead>Paid by</TableHead>
              <TableHead align="right">Amount</TableHead>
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
            ) : expenses.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="text-center py-8 text-zinc-500">
                  {search || categoryFilter !== 'all' ? 'No expenses found' : 'No expenses yet'}
                </TableCell>
              </TableRow>
            ) : (
              expenses.map((expense) => {
                const type = labelOf(categories, expense.category);
                return (
                  <TableRow key={expense.id}>
                    <TableCell className="cell-title">
                      <div className="font-semibold">{expense.description || type}</div>
                      <div className="text-xs text-zinc-500">
                        {type} · {formatDate(expense.expense_date ?? expense.date)}
                      </div>
                    </TableCell>
                    <TableCell label="Paid by">{labelOf(methods, expense.payment_method)}</TableCell>
                    <TableCell align="right" label="Amount" className="font-tabular font-semibold">
                      {formatCurrency(Number(expense.amount))}
                    </TableCell>
                    <TableCell align="right" className="cell-menu">
                      <RowMenu
                        label={`Actions for ${expense.description || type}`}
                        actions={[
                          {
                            label: 'Edit',
                            icon: <Pencil className="w-4 h-4" />,
                            onSelect: () => setEditing(expense),
                          },
                          {
                            label: 'Delete',
                            icon: <Trash2 className="w-4 h-4" />,
                            danger: true,
                            onSelect: () => void handleDelete(expense),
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
        {hasMore && !loading && (
          <div className="flex justify-center p-3">
            <Button variant="outline" size="sm" onClick={loadMore} isLoading={loadingMore}>
              Load more
            </Button>
          </div>
        )}
      </Card>

      {adding && (
        <ExpenseDialog
          onClose={() => setAdding(false)}
          onSave={async (data) => {
            await createExpense(data);
            await reload();
          }}
        />
      )}
      {editing && (
        <ExpenseDialog
          expense={editing}
          onClose={() => setEditing(null)}
          onSave={async (data) => {
            await updateExpense(editing.id, data);
            await reload();
          }}
        />
      )}
    </PageContainer>
  );
}

interface ExpenseData {
  category: string;
  amount: number;
  description: string;
  payment_method: PaymentMethod;
  expense_date?: string;
}

function ExpenseDialog({
  expense,
  onClose,
  onSave,
}: {
  expense?: Expense;
  onClose: () => void;
  onSave: (data: ExpenseData) => Promise<void>;
}) {
  const savedDate = expense?.expense_date ?? expense?.date;
  const savedDay = toDateInput(savedDate ? new Date(savedDate) : new Date());
  const [form, setForm] = useState({
    category: expense?.category ?? 'other',
    amount: Number(expense?.amount ?? 0),
    description: expense?.description ?? '',
    payment_method: (expense?.payment_method ?? 'cash') as PaymentMethod,
    date: savedDay,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (form.amount <= 0) return setError('Enter an amount.');
    setSaving(true);
    setError(null);
    try {
      await onSave({
        category: form.category,
        amount: form.amount,
        description: form.description.trim() || labelOf(categories, form.category),
        payment_method: form.payment_method,
        // Only when chosen: otherwise the server keeps the saved time, or uses now.
        // Midnight here, not in UTC, so the day never starts in the future.
        expense_date:
          form.date && form.date !== savedDay
            ? new Date(`${form.date}T00:00:00`).toISOString()
            : undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the expense.');
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={expense ? 'Edit expense' : 'Add expense'}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="expense-form" isLoading={saving}>
            Save expense
          </Button>
        </>
      }
    >
      <form id="expense-form" onSubmit={save} className="space-y-4 px-1">
        {error && <p role="alert" className="text-sm font-medium text-rose-600">{error}</p>}
        <NumberInput
          label="Amount (Rs)"
          autoFocus
          value={form.amount}
          onChange={(amount) => setForm({ ...form, amount })}
        />
        <Select
          label="Type"
          value={form.category}
          onChange={(e) => setForm({ ...form, category: e.target.value })}
          options={categories}
        />
        <Input
          label="Note (optional)"
          placeholder="e.g. December bill"
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
        />
        <div className="grid grid-cols-2 gap-3">
          <Select
            label="Paid by"
            value={form.payment_method}
            onChange={(e) => setForm({ ...form, payment_method: e.target.value as PaymentMethod })}
            options={methods}
          />
          <Input
            label="Date"
            type="date"
            value={form.date}
            onChange={(e) => setForm({ ...form, date: e.target.value })}
          />
        </div>
      </form>
    </Dialog>
  );
}
