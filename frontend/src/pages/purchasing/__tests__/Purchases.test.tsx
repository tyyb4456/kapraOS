import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { NewPurchasePage } from '../NewPurchasePage.tsx';
import { PurchasesPage } from '../PurchasesPage.tsx';
import { localDayRange } from '../../../lib/formatters.ts';
import { daysAgo } from '../../../lib/usePeriod.ts';

const api = vi.hoisted(() => ({
  getPurchases: vi.fn(),
  createPurchase: vi.fn(),
  updatePurchase: vi.fn(),
  deletePurchase: vi.fn(),
}));
const suppliers = vi.hoisted(() => ({ getSuppliers: vi.fn(), createSupplier: vi.fn() }));
vi.mock('../../../lib/api/purchases.ts', () => api);
vi.mock('../../../lib/api/suppliers.ts', () => suppliers);
vi.mock('../../../context/AuthContext.tsx', () => ({ useAuth: () => ({ user: { shopId: 's1' } }) }));
vi.mock('../../../lib/api/products.ts', () => ({
  getProducts: vi.fn().mockResolvedValue([
    { name: 'Black Lawn', unit: 'meter', variants: [{ id: 'v1', sku: 'BL-1', purchase_price: 500, is_active: true }] },
  ]),
}));

beforeEach(() => {
  vi.clearAllMocks();
  api.getPurchases.mockResolvedValue([]);
  api.createPurchase.mockResolvedValue({ id: 'b1' });
  suppliers.getSuppliers.mockResolvedValue([{ id: 'sup1', name: 'Madina' }]);
});

describe('PurchasesPage', () => {
  const open = (url = '/purchases') =>
    render(<MemoryRouter initialEntries={[url]}><PurchasesPage /></MemoryRouter>);

  it('loads the last 30 days, and one day from a link', async () => {
    const page = open();
    await screen.findByText('No purchases in these days');
    expect(api.getPurchases).toHaveBeenCalledTimes(1);
    expect(api.getPurchases).toHaveBeenCalledWith(
      expect.objectContaining(localDayRange(daysAgo(29), daysAgo(0))),
    );
    page.unmount();
    open('/purchases?date=today');
    await screen.findByText('No purchases today');
    expect(api.getPurchases).toHaveBeenLastCalledWith(
      expect.objectContaining(localDayRange(daysAgo(0))),
    );
  });

  it('searches every date and can show only unpaid bills', async () => {
    open();
    fireEvent.change(screen.getByLabelText('Search purchases'), { target: { value: 'mad' } });
    fireEvent.change(screen.getByLabelText('Payment'), { target: { value: 'unpaid' } });
    await waitFor(() =>
      expect(api.getPurchases).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: 'mad', unpaid: true }),
      ),
    );
    expect(api.getPurchases.mock.lastCall?.[0]).not.toHaveProperty('start_date');
  });

  it('shows what is left to pay on each bill', async () => {
    const bill = { supplier_id: 'sup1', supplier_name: 'Madina', status: 'received', total_amount: 1000, items_count: 1, created_at: '2026-12-30T08:00:00Z' };
    api.getPurchases.mockResolvedValue([
      { ...bill, id: 'b1', khata_due: '600.00' },
      { ...bill, id: 'b2', khata_due: '0.00' },
    ]);
    open();
    expect(await screen.findByText('Rs. 600 left to pay')).toBeTruthy();
    expect(screen.getByText('Paid')).toBeTruthy();
  });
});

describe('NewPurchasePage', () => {
  const open = async () => {
    render(
      <MemoryRouter initialEntries={['/purchases/new?variant=v1']}><NewPurchasePage /></MemoryRouter>,
    );
    await screen.findByLabelText('Remove Black Lawn'); // added by "Buy more"
  };
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save Purchase' }));
  const choose = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('puts the bill on khata unless a payment is chosen', async () => {
    await open();
    expect(screen.getByText(/Rs. 500 goes on the supplier khata/)).toBeTruthy();
    choose('Supplier', 'sup1');
    save();
    await waitFor(() => expect(api.createPurchase).toHaveBeenCalledTimes(1));
    expect(api.createPurchase.mock.calls[0][0].payment).toBeUndefined();
  });

  it('sends a part payment and refuses more than the bill', async () => {
    await open();
    choose('Supplier', 'sup1');
    choose('Payment', 'cash');
    choose('Amount paid (Rs)', '900');
    save();
    expect(await screen.findByText(/cannot be more than the bill/)).toBeTruthy();
    expect(api.createPurchase).not.toHaveBeenCalled();
    choose('Amount paid (Rs)', '200');
    expect(screen.getByText(/Rs. 300 goes on the supplier khata/)).toBeTruthy();
    save();
    await waitFor(() =>
      expect(api.createPurchase).toHaveBeenCalledWith(
        expect.objectContaining({ payment: { amount: 200, method: 'cash' } }),
      ),
    );
  });

  it('adds a supplier without saving or losing the purchase', async () => {
    suppliers.createSupplier.mockResolvedValue({ id: 'sup2', name: 'Bilal Textile' });
    await open();
    choose('Supplier', 'sup1');
    fireEvent.click(screen.getByRole('button', { name: 'New supplier' }));
    choose('Name', 'Bilal Textile');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect((screen.getByLabelText('Supplier') as HTMLSelectElement).value).toBe('sup2'),
    );
    expect(screen.getByLabelText('Remove Black Lawn')).toBeTruthy();
    expect(api.createPurchase).not.toHaveBeenCalled();
  });
});
