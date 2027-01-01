import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SalesPage } from '../SalesPage.tsx';
import { localDayRange, toDateInput } from '../../../lib/formatters.ts';

const api = vi.hoisted(() => ({ getSales: vi.fn(), updateSale: vi.fn(), deleteSale: vi.fn() }));
const auth = vi.hoisted(() => ({ role: 'owner' }));
vi.mock('../../../lib/api/sales.ts', () => api);
vi.mock('../../../lib/api/customers.ts', () => ({ getCustomers: vi.fn().mockResolvedValue([]) }));
vi.mock('../../../context/AuthContext.tsx', () => ({ useAuth: () => auth }));

const renderPage = (url = '/sales') => render(<MemoryRouter initialEntries={[url]}><SalesPage /></MemoryRouter>);

describe('SalesPage list', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.role = 'owner';
  });

  it("loads only today's sales first, and a longer period when asked", async () => {
    api.getSales.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('No sales today')).toBeTruthy();
    expect(api.getSales).toHaveBeenCalledTimes(1);
    expect(api.getSales).toHaveBeenCalledWith(
      expect.objectContaining(localDayRange(toDateInput(new Date()))),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    await waitFor(() => expect(api.getSales).toHaveBeenCalledTimes(2));
    const now = new Date();
    const weekAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    expect(api.getSales).toHaveBeenLastCalledWith(
      expect.objectContaining(localDayRange(toDateInput(weekAgo), toDateInput(now))),
    );
  });

  it('filters by payment on the server', async () => {
    api.getSales.mockResolvedValue([]);
    renderPage();
    fireEvent.change(screen.getByLabelText('Payment'), { target: { value: 'khata' } });
    await waitFor(() =>
      expect(api.getSales).toHaveBeenLastCalledWith(
        expect.objectContaining({ payment: 'khata', offset: 0, start_date: expect.any(String) }),
      ),
    );
  });

  it('searches every date unless a day was chosen', async () => {
    api.getSales.mockResolvedValue([]);
    renderPage();
    fireEvent.change(screen.getByLabelText('Search sales'), { target: { value: 'ali' } });
    await waitFor(() =>
      expect(api.getSales).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'ali' })),
    );
    expect(api.getSales.mock.lastCall?.[0]).not.toHaveProperty('start_date');
  });

  it('opens on the day in the link, and on today when there is no such day', async () => {
    api.getSales.mockResolvedValue([]);
    const day = renderPage('/sales?date=2026-10-01');
    expect(await screen.findByText('No sales on this day')).toBeTruthy();
    expect(api.getSales).toHaveBeenLastCalledWith(
      expect.objectContaining(localDayRange('2026-10-01')),
    );
    day.unmount();

    for (const date of ['all', '2026-99-99']) {
      const page = renderPage(`/sales?date=${date}`);
      expect(await screen.findByText('No sales today')).toBeTruthy();
      page.unmount();
    }
  });

  it('offers to search all dates when a chosen day has no match', async () => {
    api.getSales.mockResolvedValue([]);
    renderPage('/sales?date=2026-10-01');
    fireEvent.change(screen.getByLabelText('Search sales'), { target: { value: 'ali' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Search all dates' }));
    expect(await screen.findByText('Searching all dates')).toBeTruthy();
    expect(api.getSales.mock.lastCall?.[0]).not.toHaveProperty('start_date');
  });

  it('asks the server when searching and picking a day', async () => {
    api.getSales.mockResolvedValue([]);
    renderPage();
    fireEvent.change(screen.getByLabelText('Search sales'), { target: { value: 'ali' } });
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() =>
      expect(api.getSales).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: 'ali', offset: 0, start_date: expect.any(String), end_date: expect.any(String) }),
      ),
    );
  });

  it('names every payment method of a split bill', async () => {
    api.getSales.mockResolvedValue([
      { id: 's1', status: 'completed', total_amount: 500, paid_amount: 500, due_amount: 0, payment_method: 'cash', payment_methods: ['cash', 'bank'], created_at: '2026-10-01T08:00:00Z' },
    ]);
    renderPage();
    expect(await screen.findByText('Cash + Bank')).toBeTruthy();
  });

  it('shows what is left on a khata bill, and Paid once it is cleared', async () => {
    const bill = { status: 'partial', total_amount: 1200, paid_amount: 0, due_amount: 1200, payment_methods: [], created_at: '2026-10-01T08:00:00Z' };
    api.getSales.mockResolvedValue([
      { ...bill, id: 's1', khata_due: '600.00' },
      { ...bill, id: 's2', khata_due: '0.00' },
      { ...bill, id: 's3', paid_amount: 1200, due_amount: 0, khata_due: '0.00', payment_methods: ['cash'] },
    ]);
    renderPage();
    await screen.findByText('Cash');
    const [partly, cleared, cash] = screen.getAllByRole('row').slice(1).map((row) => row.textContent);
    expect(partly).toMatch(/Khata.*Rs. 600 left to pay/);
    expect(cleared).toMatch(/KhataPaid/);
    expect(cash).not.toMatch(/Khata|Paid/);
  });

  it('offers edit, return and delete to the owner only', async () => {
    api.getSales.mockResolvedValue([
      { id: 's1', invoice_number: 'INV-1', status: 'completed', total_amount: 500, paid_amount: 500, due_amount: 0, payment_method: 'cash', created_at: '2026-10-01T08:00:00Z' },
    ]);
    const owner = renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /actions for bill/i }));
    expect(screen.getByText('Print bill')).toBeTruthy();
    expect(screen.getByText('Return items')).toBeTruthy();
    expect(screen.getByText('Delete bill')).toBeTruthy();
    owner.unmount();

    auth.role = 'cashier';
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /actions for bill/i }));
    expect(screen.getByText('Print bill')).toBeTruthy();
    expect(screen.queryByText('Return items')).toBeNull();
    expect(screen.queryByText('Delete bill')).toBeNull();
  });
});
