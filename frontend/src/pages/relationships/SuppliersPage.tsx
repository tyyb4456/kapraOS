import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Pencil, Plus, Search, ShoppingBag, Trash2 } from 'lucide-react';
import { PageContainer, PageHeader } from '../../components/layout/index.ts';
import {
  Alert,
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
  createSupplier,
  deleteSupplier,
  getSuppliers,
  updateSupplier,
} from '../../lib/api/suppliers.ts';
import type { Supplier } from '../../types/index.ts';

export function SuppliersPage() {
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState('');
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);

  const load = useCallback(async () => {
    try {
      setSuppliers(await getSuppliers());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load suppliers.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const term = searchTerm.trim().toLowerCase();
  const filtered = suppliers.filter(
    (c) => c.name.toLowerCase().includes(term) || c.phone?.toLowerCase().includes(term),
  );
  const totalOwed = suppliers.reduce((sum, c) => sum + Math.max(0, Number(c.current_balance)), 0);

  const handleDelete = async (supplier: Supplier) => {
    if (!window.confirm(`Delete "${supplier.name}"? This works only if they have no purchases or payments.`)) {
      return;
    }
    try {
      await deleteSupplier(supplier.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the supplier.');
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="Suppliers"
        description={loading ? undefined : `You owe suppliers ${formatCurrency(totalOwed)}`}
        actions={
          <Button leftIcon={<Plus className="w-4 h-4" />} onClick={() => setAdding(true)}>
            Add supplier
          </Button>
        }
      />

      <Input
        type="search"
        aria-label="Search suppliers"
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
              <TableHead>Supplier</TableHead>
              <TableHead align="right">You owe</TableHead>
              <TableHead className="w-44" />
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
                  {term ? 'No supplier found' : 'No suppliers yet'}
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((supplier) => {
                const balance = Number(supplier.current_balance);
                const khata = `/suppliers/khata/${supplier.id}`;
                return (
                  <TableRow key={supplier.id}>
                    <TableCell className="cell-title">
                      <Link to={khata} className="font-semibold hover:underline">
                        {supplier.name}
                      </Link>
                      {supplier.phone && (
                        <div className="text-xs text-zinc-500">{supplier.phone}</div>
                      )}
                    </TableCell>
                    <TableCell align="right" label="You owe" className="font-tabular">
                      <span className="inline-flex flex-wrap items-center justify-end gap-2">
                        <span className={balance > 0 ? 'font-semibold text-rose-700' : 'text-zinc-500'}>
                          {balance > 0
                            ? formatCurrency(balance)
                            : balance < 0
                            ? `${formatCurrency(-balance)} advance`
                            : 'Nothing'}
                        </span>
                      </span>
                    </TableCell>
                                          <TableCell align="right" className="cell-menu">
                        <div className="flex items-center justify-end gap-1">
                          <Link to={khata} className="hidden sm:block">
                            <Button variant="outline" size="sm">
                              Khata
                            </Button>
                          </Link>
                          <RowMenu
                            label={`Actions for ${supplier.name}`}
                            actions={[
                              {
                                label: 'Purchase details',
                                icon: <ShoppingBag className="w-4 h-4" />,
                                onSelect: () => navigate(`/suppliers/${supplier.id}`),
                              },
                              {
                                label: 'Edit',
                                icon: <Pencil className="w-4 h-4" />,
                                onSelect: () => setEditing(supplier),
                              },
                              {
                                label: 'Delete',
                                icon: <Trash2 className="w-4 h-4" />,
                                danger: true,
                                onSelect: () => void handleDelete(supplier),
                              },
                            ]}
                          />
                        </div>
                      </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>

      {adding && (
        <PartyDialog
          kind="supplier"
          onClose={() => setAdding(false)}
          onSave={async (form) => {
            await createSupplier({
              name: form.name,
              phone: form.phone || undefined,
              address: form.address || undefined,
              notes: form.notes || undefined,
            });
            await load();
          }}
        />
      )}
      {editing && (
        <PartyDialog
          kind="supplier"
          initial={{
            name: editing.name,
            phone: editing.phone ?? '',
            address: editing.address ?? '',
            notes: editing.notes ?? '',
          }}
          onClose={() => setEditing(null)}
          onSave={async (form) => {
            await updateSupplier(editing.id, {
              name: form.name,
              phone: form.phone || null,
              address: form.address || null,
              notes: form.notes || null,
            });
            await load();
          }}
        />
      )}
    </PageContainer>
  );
}
