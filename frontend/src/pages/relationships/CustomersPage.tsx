import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { PageContainer, PageHeader } from '../../components/layout/index.ts';
import {
  Alert,
  Badge,
  Button,
  Card,
  Input,
  RowMenu,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/index.ts';
import { PartyDialog } from '../../components/khata/PartyDialog.tsx';
import { formatCurrency } from '../../lib/formatters.ts';
import {
  createCustomer,
  deleteCustomer,
  getCustomers,
  updateCustomer,
} from '../../lib/api/customers.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { isOwnerRole } from '../../context/identity.ts';
import type { Customer } from '../../types/index.ts';

export function CustomersPage() {
  const { role } = useAuth();
  const isOwner = isOwnerRole(role);
  const [searchTerm, setSearchTerm] = useState('');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);

  const load = useCallback(async () => {
    try {
      setCustomers(await getCustomers());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load customers.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const term = searchTerm.trim().toLowerCase();
  const filtered = customers.filter(
    (c) => c.name.toLowerCase().includes(term) || c.phone?.toLowerCase().includes(term),
  );
  const totalOwed = customers.reduce((sum, c) => sum + Math.max(0, Number(c.current_balance)), 0);

  const handleDelete = async (customer: Customer) => {
    if (!window.confirm(`Delete "${customer.name}"? This works only if they have no bills or payments.`)) {
      return;
    }
    try {
      await deleteCustomer(customer.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the customer.');
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="Customers"
        description={loading ? undefined : `Customers owe you ${formatCurrency(totalOwed)}`}
        actions={
          isOwner ? (
            <Button leftIcon={<Plus className="w-4 h-4" />} onClick={() => setAdding(true)}>
              Add customer
            </Button>
          ) : undefined
        }
      />

      <Input
        type="search"
        aria-label="Search customers"
        placeholder="Search name or phone"
        value={searchTerm}
        onChange={(e) => setSearchTerm(e.target.value)}
        leftIcon={<Search className="w-4 h-4" />}
      />

      {error && <Alert variant="danger">{error}</Alert>}

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Customer</TableHead>
              <TableHead align="right">Owes you</TableHead>
              {isOwner && <TableHead className="w-44" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={3}>
                    <Skeleton className="h-5 w-full" />
                  </TableCell>
                </TableRow>
              ))
            ) : filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={3} className="text-center py-8 text-zinc-500">
                  {term ? 'No customer found' : 'No customers yet'}
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((customer) => {
                const balance = Number(customer.current_balance);
                const limit = Number(customer.credit_limit ?? 0);
                const khata = `/customers/khata/${customer.id}`;
                return (
                  <TableRow key={customer.id}>
                    <TableCell className="cell-title">
                      {isOwner ? (
                        <Link to={khata} className="font-semibold hover:underline">
                          {customer.name}
                        </Link>
                      ) : (
                        <span className="font-semibold">{customer.name}</span>
                      )}
                      {customer.phone && (
                        <div className="text-xs text-zinc-500">{customer.phone}</div>
                      )}
                    </TableCell>
                    <TableCell align="right" label="Owes you" className="font-tabular">
                      <span className="inline-flex flex-wrap items-center justify-end gap-2">
                        {limit > 0 && balance >= limit && (
                          <Badge variant="destructive">Over {formatCurrency(limit)} limit</Badge>
                        )}
                        <span className={balance > 0 ? 'font-semibold text-rose-700' : 'text-zinc-500'}>
                          {balance > 0
                            ? formatCurrency(balance)
                            : balance < 0
                            ? `${formatCurrency(-balance)} advance`
                            : 'Nothing'}
                        </span>
                      </span>
                    </TableCell>
                    {isOwner && (
                      <TableCell align="right" className="cell-menu">
                        <div className="flex items-center justify-end gap-1">
                          <Link to={khata} className="hidden sm:block">
                            <Button variant="outline" size="sm">
                              Khata
                            </Button>
                          </Link>
                          <RowMenu
                            label={`Actions for ${customer.name}`}
                            actions={[
                              {
                                label: 'Edit',
                                icon: <Pencil className="w-4 h-4" />,
                                onSelect: () => setEditing(customer),
                              },
                              {
                                label: 'Delete',
                                icon: <Trash2 className="w-4 h-4" />,
                                danger: true,
                                onSelect: () => void handleDelete(customer),
                              },
                            ]}
                          />
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>

      {adding && (
        <PartyDialog
          kind="customer"
          onClose={() => setAdding(false)}
          onSave={async (form) => {
            await createCustomer({
              name: form.name,
              phone: form.phone || undefined,
              email: form.email || undefined,
              credit_limit: form.credit_limit || undefined,
            });
            await load();
          }}
        />
      )}
      {editing && (
        <PartyDialog
          kind="customer"
          initial={{
            name: editing.name,
            phone: editing.phone ?? '',
            email: editing.email ?? '',
            credit_limit: Number(editing.credit_limit ?? 0),
          }}
          onClose={() => setEditing(null)}
          onSave={async (form) => {
            await updateCustomer(editing.id, {
              name: form.name,
              phone: form.phone || null,
              email: form.email || null,
              credit_limit: form.credit_limit || null,
            });
            await load();
          }}
        />
      )}
    </PageContainer>
  );
}
