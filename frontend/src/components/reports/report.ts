import { toDateInput } from '../../lib/formatters.ts';
import type { FinancialSummary } from '../../types/index.ts';

export const REPORT_PERIODS = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
  { value: 'year', label: 'This year' },
  { value: 'tax_year', label: 'Tax year' },
] as const;

export type ReportPeriod = (typeof REPORT_PERIODS)[number]['value'];

/** First and last local day of a period, as YYYY-MM-DD. */
export function reportDays(period: ReportPeriod, now = new Date()): [string, string] {
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = (y: number, m: number, d: number) => toDateInput(new Date(y, m, d));
  const today = toDateInput(now);
  switch (period) {
    case 'today':
      return [today, today];
    case 'week': // starts on Monday
      return [day(year, month, now.getDate() - ((now.getDay() + 6) % 7)), today];
    case 'month':
      return [day(year, month, 1), today];
    case 'last_month':
      return [day(year, month - 1, 1), day(year, month, 0)];
    case 'year':
      return [day(year, 0, 1), today];
    case 'tax_year': // Pakistan: 1 July to 30 June
      return [day(month >= 6 ? year : year - 1, 6, 1), today];
  }
}

// The words used on the Expenses page, by ledger account.
const EXPENSE_NAMES: Record<string, string> = {
  '5100': 'Shop rent',
  '5200': 'Electricity and bills',
  '5300': 'Staff salary',
  '5400': 'Advertising',
  '5500': 'Transport',
  '5600': 'Repairs',
  '5700': 'Bags and packing',
  '5800': 'Stock lost or damaged',
  '5900': 'Tea, meals, other',
};

export interface ReportLine {
  label: string;
  value: number;
  /** A result of the lines above it. */
  total?: boolean;
  /** Part of the line above it. */
  detail?: boolean;
}

/** The profit sum, line by line. The screen and the paper show the same one. */
export function reportLines(summary: FinancialSummary): ReportLine[] {
  return [
    { label: 'Sales, after returns', value: summary.total_sales },
    { label: 'What those goods cost you', value: -summary.total_cogs },
    { label: 'Profit on goods', value: summary.gross_profit, total: true },
    { label: 'Shop expenses', value: -summary.total_expenses },
    ...summary.expense_breakdown.map((line) => ({
      label: EXPENSE_NAMES[line.code] ?? line.name,
      value: -line.amount,
      detail: true,
    })),
    {
      label: summary.net_profit < 0 ? 'Your loss' : 'Your profit',
      value: summary.net_profit,
      total: true,
    },
  ];
}
