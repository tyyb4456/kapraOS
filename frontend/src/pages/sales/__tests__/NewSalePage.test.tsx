import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { NewSalePage } from '../NewSalePage.tsx';

const createSale = vi.hoisted(() => vi.fn().mockResolvedValue({}));
vi.mock('../../../lib/api/sales.ts', () => ({ createSale }));
vi.mock('../../../context/AuthContext.tsx', () => ({ useAuth: () => ({ user: { shopId: 's1' } }) }));
vi.mock('../../../lib/api/products.ts', () => ({
  getProducts: vi.fn().mockResolvedValue([
    {
      name: 'Black Lawn',
      unit: 'meter',
      variants: [{ id: 'v1', sku: 'BL-1', selling_price: 800, is_active: true }],
    },
  ]),
}));
vi.mock('../../../lib/api/customers.ts', () => ({
  getCustomers: vi.fn().mockResolvedValue([
    { id: 'c1', name: 'Ali', current_balance: 1500, credit_limit: 2000 },
  ]),
}));

describe('NewSalePage credit limit', () => {
  it('warns about a khata sale over the limit but still posts it', async () => {
    render(<MemoryRouter><NewSalePage /></MemoryRouter>);
    await screen.findByText(/^Ali/);
    fireEvent.click(screen.getByText('Add Item'));
    fireEvent.click(await screen.findByText('Black Lawn'));
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'c1' } });
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(screen.getByText('Customer Khata'));
    expect(screen.getByRole('alert').textContent).toMatch(/2,300.*300.*2,000/);

    fireEvent.click(screen.getByText(/post to khata/i));
    await waitFor(() =>
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({ customer_id: 'c1', payments: [] }),
      ),
    );
  });
});
