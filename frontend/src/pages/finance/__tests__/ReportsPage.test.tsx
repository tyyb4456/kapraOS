import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ReportsPage } from '../ReportsPage.tsx';

vi.mock('../../../lib/api/shops.ts', () => ({
  getShopSettings: vi.fn().mockResolvedValue({ name: 'Ahmed Fabrics' }),
}));
vi.mock('../../../lib/api/reports.ts', () => ({
  getFinancialSummary: vi.fn().mockResolvedValue({
    period_start: '2026-10-01T00:00:00+05:00',
    period_end: '2026-10-15T12:00:00+05:00',
    total_sales: 9000,
    total_cogs: 5000,
    gross_profit: 4000,
    total_expenses: 1000,
    net_profit: 3000,
    receivables: 700,
    payables: 300,
  }),
}));

describe('ReportsPage export', () => {
  it('prints a sheet with the shop, period and figures', async () => {
    window.print = vi.fn();
    render(<MemoryRouter><ReportsPage /></MemoryRouter>);
    await waitFor(() =>
      expect(document.querySelector('.print-report h1')?.textContent).toBe('Ahmed Fabrics'),
    );
    const sheet = document.querySelector('body > .print-report')?.textContent ?? '';
    expect(sheet).toContain('This Month');
    expect(sheet).toMatch(/Net profit.*3,000/);

    fireEvent.click(screen.getByRole('button', { name: /export pdf/i }));
    expect(window.print).toHaveBeenCalledTimes(1);
  });
});
