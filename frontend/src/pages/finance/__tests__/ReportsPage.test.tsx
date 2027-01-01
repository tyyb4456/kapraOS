import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ReportsPage } from '../ReportsPage.tsx';
import { reportDays } from '../../../components/reports/report.ts';
import { localDayRange } from '../../../lib/formatters.ts';

vi.mock('../../../lib/api/shops.ts', () => ({
  getShopSettings: vi.fn().mockResolvedValue({ name: 'Ahmed Fabrics' }),
}));
const api = vi.hoisted(() => ({ getFinancialSummary: vi.fn() }));
vi.mock('../../../lib/api/reports.ts', () => api);

const summary = {
  period_start: '2026-10-01T00:00:00+05:00',
  period_end: '2026-10-15T12:00:00+05:00',
  total_sales: 9000,
  total_cogs: 5000,
  gross_profit: 4000,
  total_expenses: 1000,
  expense_breakdown: [
    { code: '5100', name: 'Rent Expense', amount: 800 },
    { code: '5800', name: 'Stock Loss', amount: 200 },
  ],
  net_profit: 3000,
  receivables: 700,
  payables: 300,
};

const open = (url = '/reports') =>
  render(<MemoryRouter initialEntries={[url]}><ReportsPage /></MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
  api.getFinancialSummary.mockResolvedValue(summary);
});

describe('report periods', () => {
  it.each([
    ['today', '2027-01-02', '2027-01-02'],
    ['week', '2026-12-28', '2027-01-02'],
    ['month', '2027-01-01', '2027-01-02'],
    ['last_month', '2026-12-01', '2026-12-31'],
    ['year', '2027-01-01', '2027-01-02'],
    ['tax_year', '2026-07-01', '2027-01-02'],
  ] as const)('%s runs from %s to %s', (period, from, to) => {
    expect(reportDays(period, new Date(2027, 0, 2, 15))).toEqual([from, to]);
  });

  it('counts Sunday as the end of the week', () => {
    expect(reportDays('week', new Date(2027, 0, 3))[0]).toBe('2026-12-28');
  });
});

describe('ReportsPage', () => {
  it('explains the profit line by line, down to each expense', async () => {
    const { container } = open();
    await screen.findByText('Your shop earned');
    const lines = [...container.querySelectorAll('dl > div')].map((line) => line.textContent);
    expect(lines).toEqual([
      'Sales, after returnsRs. 9,000',
      'What those goods cost you-Rs. 5,000',
      'Profit on goodsRs. 4,000',
      'Shop expenses-Rs. 1,000',
      'Shop rent-Rs. 800',
      'Stock lost or damaged-Rs. 200',
      'Your profitRs. 3,000',
    ]);
  });

  it('loads the chosen period and ignores a late answer for the old one', async () => {
    let answerFirst: (value: typeof summary) => void = () => undefined;
    api.getFinancialSummary.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)));
    api.getFinancialSummary.mockResolvedValueOnce({ ...summary, net_profit: -50 });
    open('/reports?period=today');
    fireEvent.click(screen.getByRole('button', { name: 'Last month' }));
    expect(api.getFinancialSummary).toHaveBeenLastCalledWith(
      localDayRange(...reportDays('last_month')),
    );
    await screen.findByText('Your shop lost');
    answerFirst(summary);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByText('Your shop lost')).toBeTruthy();
  });

  it('says so when nothing happened', async () => {
    api.getFinancialSummary.mockResolvedValue({
      ...summary, total_sales: 0, total_cogs: 0, gross_profit: 0, total_expenses: 0, expense_breakdown: [], net_profit: 0,
    });
    open();
    expect(await screen.findByText('No sales or expenses in these days')).toBeTruthy();
  });

  it('prints a sheet with the shop, period and figures', async () => {
    window.print = vi.fn();
    open();
    await waitFor(() =>
      expect(document.querySelector('.print-report h1')?.textContent).toBe('Ahmed Fabrics'),
    );
    const sheet = document.querySelector('body > .print-report')?.textContent ?? '';
    expect(sheet).toContain('This month');
    expect(sheet).toMatch(/Shop rent.*800.*Your profit.*3,000/);

    fireEvent.click(screen.getByRole('button', { name: /print or save pdf/i }));
    expect(window.print).toHaveBeenCalledTimes(1);
  });
});
