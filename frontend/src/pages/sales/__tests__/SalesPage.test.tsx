import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SalesPage } from '../SalesPage.tsx';

const api = vi.hoisted(() => ({ getSales: vi.fn(), updateSale: vi.fn(), deleteSale: vi.fn() }));
vi.mock('../../../lib/api/sales.ts', () => api);
vi.mock('../../../lib/api/customers.ts', () => ({ getCustomers: vi.fn().mockResolvedValue([]) }));

describe('SalesPage list', () => {
  beforeEach(() => vi.clearAllMocks());

  it('asks the server when searching and picking a day', async () => {
    api.getSales.mockResolvedValue([]);
    render(<MemoryRouter><SalesPage /></MemoryRouter>);
    fireEvent.change(screen.getByPlaceholderText(/search by invoice/i), { target: { value: 'ali' } });
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() =>
      expect(api.getSales).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: 'ali', offset: 0, start_date: expect.any(String), end_date: expect.any(String) }),
      ),
    );
  });
});
