import { apiClient } from './client.ts';
import type { FinancialSummary } from '../../types/index.ts';

function toNumber(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** Profit for a range of days, plus the khata totals as they are now. */
export async function getFinancialSummary(range: {
  start_date: string;
  end_date: string;
}): Promise<FinancialSummary> {
  const raw = await apiClient.get<Record<string, unknown>>('/reports/financial-summary', {
    params: range,
  });
  const expenses = Array.isArray(raw.expense_breakdown) ? raw.expense_breakdown : [];
  return {
    period_start: String(raw.period_start ?? raw.period_end ?? ''),
    period_end: String(raw.period_end ?? raw.period_start ?? ''),
    total_sales: toNumber(raw.total_sales),
    total_cogs: toNumber(raw.total_cogs),
    gross_profit: toNumber(raw.gross_profit),
    total_expenses: toNumber(raw.total_expenses),
    expense_breakdown: expenses.map((line) => ({
      code: String(line.code),
      name: String(line.name),
      amount: toNumber(line.amount),
    })),
    net_profit: toNumber(raw.net_profit),
    receivables: toNumber(raw.receivables),
    payables: toNumber(raw.payables),
  };
}
