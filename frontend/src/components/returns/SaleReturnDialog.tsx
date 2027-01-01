import { useEffect, useMemo, useState } from 'react';
import { Button, Dialog, Input } from '../ui/index.ts';
import { formatCurrency } from '../../lib/formatters.ts';
import {
  createSaleReturn,
  getSaleDetail,
  getSaleReturns,
} from '../../lib/api/returns.ts';
import type { Sale, SaleDetailItem } from '../../types/index.ts';

interface ReturnLineState {
  sale_item_id: string;
  variant_id: string;
  name: string;
  quantity: string;
  unit_price: number;
  original_qty: number;
  remaining_qty: number;
}

interface SaleReturnDialogProps {
  sale: Sale | null;
  onClose: () => void;
  onSuccess: () => void;
}

function toNumber(value: number | string | undefined | null): number {
  if (value === undefined || value === null) return 0;
  const n = typeof value === 'string' ? parseFloat(value) : value;
  return isNaN(n) ? 0 : n;
}

export function SaleReturnDialog({ sale, onClose, onSuccess }: SaleReturnDialogProps) {
  const [lines, setLines] = useState<ReturnLineState[]>([]);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [returnsLoadFailed, setReturnsLoadFailed] = useState(false);
  const [result, setResult] = useState<{
    total: number;
    ar: number;
    cash: number;
  } | null>(null);

  useEffect(() => {
    if (!sale) {
      setLines([]);
      setNotes('');
      setError(null);
      setResult(null);
      setReturnsLoadFailed(false);
      return;
    }
    const load = async () => {
      setLoading(true);
      setError(null);
      setResult(null);
      setReturnsLoadFailed(false);
      try {
        const [detail, returns] = await Promise.all([
          getSaleDetail(sale.id),
          getSaleReturns(sale.id).catch(() => {
            // Remaining quantities cannot be verified without the return
            // history: flag it so submit is blocked instead of treating
            // "unknown" as "nothing returned yet".
            setReturnsLoadFailed(true);
            return [];
          }),
        ]);
        const returnedByItem = new Map<string, number>();
        for (const r of returns) {
          for (const item of r.items ?? []) {
            const prev = returnedByItem.get(item.sale_item_id) ?? 0;
            returnedByItem.set(item.sale_item_id, prev + toNumber(item.quantity));
          }
        }
        const items: SaleDetailItem[] = detail.items ?? [];
        setLines(
          items.map((item) => {
            const original = toNumber(item.quantity);
            const already = returnedByItem.get(item.id) ?? 0;
            const remaining = Math.max(0, original - already);
            return {
              sale_item_id: item.id,
              variant_id: item.variant_id,
              name: item.product_name || '',
              quantity: '',
              unit_price: toNumber(item.unit_price),
              original_qty: original,
              remaining_qty: remaining,
            };
          }),
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load sale details');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [sale]);

  const estimatedTotal = useMemo(() => {
    return lines.reduce((sum, line) => {
      const qty = parseFloat(line.quantity);
      if (isNaN(qty) || qty <= 0) return sum;
      return sum + qty * line.unit_price;
    }, 0);
  }, [lines]);

  const hasAnyQty = lines.some((l) => {
    const qty = parseFloat(l.quantity);
    return !isNaN(qty) && qty > 0;
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sale || submitting || returnsLoadFailed) return;
    setError(null);
    setResult(null);
    const payloadLines = [];
    for (const line of lines) {
      if (!line.quantity.trim()) continue;
      const qty = parseFloat(line.quantity);
      if (isNaN(qty) || qty <= 0) {
        setError(`Enter a quantity above 0 for each item you want to return.`);
        return;
      }
      if (qty - line.remaining_qty > 1e-9) {
        setError(
          `Only ${line.remaining_qty} of ${line.name || 'this item'} can be returned.`,
        );
        return;
      }
      payloadLines.push({ sale_item_id: line.sale_item_id, quantity: qty });
    }
    if (payloadLines.length === 0) {
      setError('Enter how much is being returned.');
      return;
    }
    setSubmitting(true);
    try {
      const response = await createSaleReturn(sale.id, {
        lines: payloadLines,
        notes: notes.trim() || undefined,
      });
      setResult({
        total: toNumber(response.total_return_amount),
        ar: toNumber(response.ar_amount),
        cash: toNumber(response.cash_refund),
      });
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create return');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={sale !== null}
      onClose={onClose}
      title={sale ? `Return items: ${sale.invoice_number || 'bill'}` : 'Return items'}
      description="Enter how much of each item the customer is giving back."
      maxWidth="lg"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={submitting}>
            {result ? 'Close' : 'Cancel'}
          </Button>
          {!result && (
            <Button
              variant="primary"
              size="sm"
              onClick={handleSubmit}
              disabled={submitting || loading || !hasAnyQty || returnsLoadFailed}
            >
              {submitting ? 'Saving return...' : 'Save Return'}
            </Button>
          )}
        </>
      }
    >
      {loading ? (
        <p className="text-xs text-zinc-500">Loading the bill...</p>
      ) : result ? (
        <div className="space-y-2 text-sm">
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-emerald-800">
            Return saved. The items are back in stock.
          </div>
          <div className="flex justify-between text-zinc-700">
            <span>Total returned</span>
            <span className="font-tabular font-semibold">{formatCurrency(result.total)}</span>
          </div>
          <div className="flex justify-between text-zinc-700">
            <span>Taken off khata</span>
            <span className="font-tabular">{formatCurrency(result.ar)}</span>
          </div>
          <div className="flex justify-between text-zinc-700">
            <span>Give back in cash</span>
            <span className="font-tabular">{formatCurrency(result.cash)}</span>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3.5">
          {error && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 rounded text-xs text-rose-700">
              {error}
            </div>
          )}
          {returnsLoadFailed && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 rounded text-xs text-rose-700">
              Could not check earlier returns on this bill. Close this and open it again.
            </div>
          )}
          {lines.length === 0 ? (
            <p className="text-xs text-zinc-500">This bill has no items.</p>
          ) : (
            <div className="space-y-2">
              {lines.map((line, idx) => (
                <div
                  key={line.sale_item_id}
                  className="flex items-center gap-2 p-2 border border-zinc-200 rounded-md"
                >
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-medium text-zinc-900 truncate">
                      {line.name || `Item ${idx + 1}`} · {formatCurrency(line.unit_price)}
                    </div>
                    <div className="text-xs text-zinc-500">
                      Bought {line.original_qty}, can return {line.remaining_qty}
                    </div>
                  </div>
                  <div className="w-28">
                    <Input
                      type="number"
                      step="any"
                      min="0"
                      max={line.remaining_qty}
                      placeholder="Qty"
                      value={line.quantity}
                      disabled={line.remaining_qty <= 0}
                      onChange={(e) => {
                        const next = [...lines];
                        next[idx] = { ...line, quantity: e.target.value };
                        setLines(next);
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="flex justify-between text-xs text-zinc-600">
            <span>Refund before any bill discount</span>
            <span className="font-tabular font-semibold">{formatCurrency(estimatedTotal)}</span>
          </div>
          <Input
            label="Note (optional)"
            placeholder="e.g. 2m black lawn, suit returned"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <p className="text-xs text-zinc-500">
            After a return, this bill can no longer be edited or deleted.
          </p>
        </form>
      )}
    </Dialog>
  );
}
