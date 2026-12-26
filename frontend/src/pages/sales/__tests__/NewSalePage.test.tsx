import { beforeEach, describe, expect, it, vi } from 'vitest';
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

async function openWithOneItem() {
  render(<MemoryRouter><NewSalePage /></MemoryRouter>);
  await screen.findByText(/^Ali/);
  fireEvent.click(screen.getByText('Add Item'));
  fireEvent.click(await screen.findByText('Black Lawn'));
}

const selectAli = () =>
  fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'c1' } });
const receive = (amount: string) =>
  fireEvent.change(screen.getByLabelText(/amount received/i), { target: { value: amount } });
const complete = () => fireEvent.submit(document.querySelector('form')!);

describe('NewSalePage payments', () => {
  beforeEach(() => createSale.mockClear());

  it('sends the full bill when the amount is left blank', async () => {
    await openWithOneItem();
    complete();
    await waitFor(() =>
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({ payments: [{ amount: 800, method: 'cash' }] }),
      ),
    );
  });

  it('puts the rest of a part payment on the customer khata', async () => {
    await openWithOneItem();
    receive('200');
    complete();
    expect(await screen.findByText(/600 of this bill is unpaid/)).toBeTruthy();
    expect(createSale).not.toHaveBeenCalled();

    selectAli();
    expect(screen.getByRole('alert').textContent).toMatch(/2,100.*100.*2,000/);
    complete();
    await waitFor(() =>
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({
          customer_id: 'c1',
          payments: [{ amount: 200, method: 'cash' }],
        }),
      ),
    );
  });

  it('refuses more than the bill', async () => {
    await openWithOneItem();
    receive('900');
    complete();
    expect(await screen.findByText(/must be between 0 and/)).toBeTruthy();
    expect(createSale).not.toHaveBeenCalled();
  });

  it('warns about a khata sale over the limit but still posts it', async () => {
    await openWithOneItem();
    selectAli();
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
