import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SalesPage } from '../SalesPage.tsx';

const api = vi.hoisted(() => ({ getSales: vi.fn(), updateSale: vi.fn(), deleteSale: vi.fn() }));
const auth = vi.hoisted(() => ({ role: 'owner' }));
vi.mock('../../../lib/api/sales.ts', () => api);
vi.mock('../../../lib/api/customers.ts', () => ({ getCustomers: vi.fn().mockResolvedValue([]) }));
vi.mock('../../../context/AuthContext.tsx', () => ({ useAuth: () => auth }));

const renderPage = () => render(<MemoryRouter><SalesPage /></MemoryRouter>);

describe('SalesPage list', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.role = 'owner';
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
