import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, HandCoins, Printer, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageContainer, PageHeader } from '../layout/index.ts';
import {
  Alert,
  Button,
  Card,
  CardContent,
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
} from '../ui/index.ts';
import { formatCurrency, formatDate, roundMoney } from '../../lib/formatters.ts';
import { voidPayment } from '../../lib/api/payments.ts';
import type { KhataEntry, PaymentMethod } from '../../types/index.ts';

interface KhataParty {
  name: string;
  phone?: string | null;
  current_balance: number;
}

interface KhataViewProps {
  kind: 'customer' | 'supplier';
  partyId: string;
  loadParty: (id: string) => Promise<KhataParty>;
  loadEntries: (id: string) => Promise<KhataEntry[]>;
  recordPayment: (
    id: string,
    payment: { amount: number; method: PaymentMethod; reference?: string },
  ) => Promise<unknown>;
}

const WORDS = {
  customer: {
    back: { label: 'All customers', to: '/customers' },
    owed: 'owes you',
    advance: 'has paid you in advance',
    pay: 'Receive Payment',
    bill: 'Bought on bill',
    paid: 'Paid you',
    gaveBack: 'You gave money back',
    returned: 'Returned goods',
    totalBills: 'Total bills',
    totalPaid: 'Paid you',
  },
  supplier: {
    back: { label: 'All suppliers', to: '/suppliers' },
    owed: 'You owe',
    advance: 'You have paid in advance to',
    pay: 'Pay Supplier',
    bill: 'You bought',
    paid: 'You paid',
    gaveBack: 'Supplier gave money back',
    returned: 'You returned goods',
    totalBills: 'Total bills',
    totalPaid: 'You paid',
  },
};

/** One khata page for both sides: a bill raises the balance, a payment lowers it. */
export function KhataView({ kind, partyId, loadParty, loadEntries, recordPayment }: KhataViewProps) {
  const words = WORDS[kind];
  const [party, setParty] = useState<KhataParty | null>(null);
  const [entries, setEntries] = useState<KhataEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);

  const load = useCallback(async () => {
    const [nextParty, nextEntries] = await Promise.all([loadParty(partyId), loadEntries(partyId)]);
    setParty(nextParty);
    setEntries(nextEntries);
  }, [partyId, loadParty, loadEntries]);

  useEffect(() => {
    let current = true;
    Promise.all([loadParty(partyId), loadEntries(partyId)])
      .then(([nextParty, nextEntries]) => {
        if (!current) return;
        setParty(nextParty);
        setEntries(nextEntries);
      })
      .catch((err) => {
        if (current) setError(err instanceof Error ? err.message : 'Could not load this khata.');
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [partyId, loadParty, loadEntries]);

  /** How much this entry moved what is owed: a bill is plus, a payment is minus. */
  const changeOf = (entry: KhataEntry) =>
    kind === 'customer' ? entry.debit - entry.credit : entry.credit - entry.debit;

  const describe = (entry: KhataEntry) => {
    if (entry.entry_type === 'return') return words.returned;
    if (entry.entry_type === 'adjustment') return 'Correction';
    if (entry.entry_type === 'payment') return changeOf(entry) > 0 ? words.gaveBack : words.paid;
    return words.bill;
  };

  /** What was still owed after an entry, in words instead of a minus sign. */
  const owedAfter = (amount: number) => {
    if (Math.abs(amount) < 0.005) return 'Nothing left';
    return amount > 0 ? `${formatCurrency(amount)} left` : `${formatCurrency(-amount)} advance`;
  };

  const handleDeletePayment = async (entry: KhataEntry) => {
    const amount = formatCurrency(Math.abs(changeOf(entry)));
    if (!window.confirm(`Delete this payment of ${amount}? It will be added back to the balance.`)) {
      return;
    }
    try {
      setError(null);
      await voidPayment(entry.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the payment.');
    }
  };

  const balance = Number(party?.current_balance ?? 0);
  const name = party?.name ?? '';

  // Shows where the balance comes from. Hidden unless it adds up exactly.
  const sumOf = (types: KhataEntry['entry_type'][]) =>
    roundMoney(
      entries.filter((e) => types.includes(e.entry_type)).reduce((sum, e) => sum + changeOf(e), 0),
    );
  const billed = sumOf(['sale', 'purchase']);
  const paid = -sumOf(['payment']);
  const returned = -sumOf(['return']);
  const addsUp = entries.length > 0 && roundMoney(billed - paid - returned - balance) === 0;
  const summary =
    balance === 0
      ? 'Nothing is owed'
      : kind === 'customer'
      ? `${name} ${balance > 0 ? words.owed : words.advance}`
      : `${balance > 0 ? words.owed : words.advance} ${name}`;

  return (
    <PageContainer>
      <Link
        to={words.back.to}
        className="print:hidden inline-flex items-center gap-1.5 h-10 text-sm text-zinc-600 hover:underline"
      >
        <ArrowLeft className="w-4 h-4" />
        {words.back.label}
      </Link>

      <PageHeader
        title={name || 'Khata'}
        description={party?.phone ?? undefined}
        actions={
          <Button
            variant="outline"
            leftIcon={<Printer className="w-4 h-4" />}
            onClick={() => window.print()}
            disabled={loading || !party}
          >
            Print or save PDF
          </Button>
        }
      />

      {error && <Alert variant="danger">{error}</Alert>}

      <Card>
        <CardContent className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          {loading ? (
            <Skeleton className="h-14 w-48" />
          ) : (
            <div>
              <div className="text-sm text-zinc-600">{summary}</div>
              <div
                className={`font-tabular text-3xl font-bold ${balance > 0 ? 'text-rose-700' : 'text-emerald-700'}`}
              >
                {formatCurrency(Math.abs(balance))}
              </div>
              {addsUp && (
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-zinc-600">
                  <span>{words.totalBills}: {formatCurrency(billed)}</span>
                  <span>{words.totalPaid}: {formatCurrency(paid)}</span>
                  {returned !== 0 && <span>Returned: {formatCurrency(returned)}</span>}
                </div>
              )}
            </div>
          )}
          <Button
            size="lg"
            className="print:hidden font-semibold"
            leftIcon={<HandCoins className="w-5 h-5" />}
            onClick={() => setPaying(true)}
            disabled={loading || !party}
          >
            {words.pay}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Details</TableHead>
              <TableHead align="right">Amount</TableHead>
              <TableHead className="w-14 print:hidden" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={3}>
                    <Skeleton className="h-5 w-full" />
                  </TableCell>
                </TableRow>
              ))
            ) : entries.length === 0 ? (
              <TableRow>
                <TableCell colSpan={3} className="text-center py-8 text-zinc-500">
                  No bills or payments yet
                </TableCell>
              </TableRow>
            ) : (
              // Newest first: the last bill or payment is what people ask about.
              [...entries].reverse().map((entry) => (
                <TableRow key={`${entry.entry_type}-${entry.id}`}>
                  <TableCell className="cell-title">
                    <div className="font-medium">
                      {describe(entry)}
                      {entry.reference && (
                        <span className="font-normal text-zinc-500"> · {entry.reference}</span>
                      )}
                    </div>
                    <div className="text-xs text-zinc-500">{formatDate(entry.entry_date, true)}</div>
                  </TableCell>
                  <TableCell align="right" label="Amount" className="font-tabular">
                    <div>
                      <div
                        className={`font-semibold ${changeOf(entry) > 0 ? 'text-rose-700' : 'text-emerald-700'}`}
                      >
                        {/* A return refunded in cash does not touch the khata. */}
                        {changeOf(entry) === 0
                          ? 'No change'
                          : `${changeOf(entry) > 0 ? '+' : '−'} ${formatCurrency(Math.abs(changeOf(entry)))}`}
                      </div>
                      <div className="text-xs text-zinc-500">{owedAfter(entry.balance_after)}</div>
                    </div>
                  </TableCell>
                  <TableCell align="right" className="cell-menu print:hidden">
                    {entry.entry_type === 'payment' ? (
                      <RowMenu
                        label={`Actions for payment on ${formatDate(entry.entry_date)}`}
                        actions={[
                          {
                            label: 'Delete payment',
                            icon: <Trash2 className="w-4 h-4" />,
                            danger: true,
                            onSelect: () => void handleDeletePayment(entry),
                          },
                        ]}
                      />
                    ) : null}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>

      {paying && (
        <PaymentDialog
          title={`${words.pay}: ${name}`}
          balance={balance}
          onClose={() => setPaying(false)}
          onSave={async (payment) => {
            await recordPayment(partyId, payment);
            setPaying(false);
            await load().catch(() =>
              setError('The payment was saved, but the page could not refresh. Reopen it.'),
            );
          }}
        />
      )}
    </PageContainer>
  );
}

function PaymentDialog({
  title,
  balance,
  onClose,
  onSave,
}: {
  title: string;
  balance: number;
  onClose: () => void;
  onSave: (payment: { amount: number; method: PaymentMethod; reference?: string }) => Promise<void>;
}) {
  const [amount, setAmount] = useState(Math.max(balance, 0));
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (amount <= 0) return setError('Enter an amount.');
    setSaving(true);
    setError(null);
    try {
      await onSave({ amount, method, reference: reference.trim() || undefined });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the payment.');
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      description={`Balance: ${formatCurrency(balance)}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="khata-payment" isLoading={saving}>
            Save payment
          </Button>
        </>
      }
    >
      <form id="khata-payment" onSubmit={save} className="space-y-4 px-1">
        {error && <p role="alert" className="text-sm font-medium text-rose-600">{error}</p>}
        <NumberInput label="Amount (Rs)" value={amount} onChange={setAmount} autoFocus />
        <Select
          label="Paid by"
          value={method}
          onChange={(e) => setMethod(e.target.value as PaymentMethod)}
        >
          <option value="cash">Cash</option>
          <option value="jazzcash">JazzCash</option>
          <option value="easypaisa">Easypaisa</option>
          <option value="bank">Bank</option>
          <option value="card">Card</option>
          <option value="other">Other</option>
        </Select>
        <Input
          label="Note (optional)"
          placeholder="Receipt or cheque number"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
        />
      </form>
    </Dialog>
  );
}
