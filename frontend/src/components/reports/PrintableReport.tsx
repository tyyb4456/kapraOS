import { createPortal } from 'react-dom';
import { formatCurrency, formatDate } from '../../lib/formatters.ts';
import type { FinancialSummary } from '../../types/index.ts';

interface PrintableReportProps {
  shopName: string;
  periodLabel: string;
  summary: FinancialSummary;
}

/**
 * The paper version of the financial summary. It is invisible on screen; the
 * print rules in index.css hide the app and show only this sheet.
 */
export function PrintableReport({ shopName, periodLabel, summary }: PrintableReportProps) {
  const rows: Array<{ label: string; value: number; strong?: boolean }> = [
    { label: 'Total sales', value: summary.total_sales },
    { label: 'Cost of goods sold', value: -summary.total_cogs },
    { label: 'Gross profit', value: summary.gross_profit, strong: true },
    { label: 'Operating expenses', value: -summary.total_expenses },
    { label: 'Net profit', value: summary.net_profit, strong: true },
  ];
  const khata = [
    { label: 'Customers owe the shop', value: summary.receivables },
    { label: 'Shop owes suppliers', value: summary.payables },
  ];

  return createPortal(
    <section className="print-sheet print-report" aria-hidden="true">
      <h1>{shopName}</h1>
      <p>
        Financial report: {periodLabel}
        <br />
        {formatDate(summary.period_start)} to {formatDate(summary.period_end)}
      </p>
      <h2>Income statement</h2>
      <table>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className={row.strong ? 'print-report-total' : undefined}>
              <td>{row.label}</td>
              <td>{formatCurrency(row.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Khata balances today</h2>
      <table>
        <tbody>
          {khata.map((row) => (
            <tr key={row.label}>
              <td>{row.label}</td>
              <td>{formatCurrency(row.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>,
    document.body,
  );
}
