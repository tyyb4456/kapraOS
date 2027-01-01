import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { NewSalePage } from '../NewSalePage.tsx';

const { createSale, getSale, createCustomer, auth } = vi.hoisted(() => ({
  createSale: vi.fn(),
  getSale: vi.fn(),
  createCustomer: vi.fn(),
  auth: { user: { shopId: 's1' }, role: 'owner' },
}));
vi.mock('../../../lib/api/sales.ts', () => ({ createSale, getSale }));
vi.mock('../../../lib/api/shops.ts', () => ({
  getShopSettings: vi.fn().mockResolvedValue({ name: 'Ahmed Fabrics', phone: '0300-1234567' }),
}));
vi.mock('../../../context/AuthContext.tsx', () => ({ useAuth: () => auth }));
const catalog = vi.hoisted(() => ({
  getCategories: vi.fn(),
  createCategory: vi.fn(),
  createProduct: vi.fn(),
}));
const stock = vi.hoisted(() => ({ postOpeningInventory: vi.fn() }));
vi.mock('../../../lib/api/openingInventory.ts', () => stock);
vi.mock('../../../lib/api/products.ts', () => ({
  ...catalog,
  getProducts: vi.fn().mockResolvedValue([
    {
      name: 'Black Lawn',
      unit: 'meter',
      variants: [{ id: 'v1', sku: 'BL-1', selling_price: 800, is_active: true }],
    },
  ]),
}));
vi.mock('../../../lib/api/customers.ts', () => ({
  createCustomer,
  getCustomers: vi.fn().mockResolvedValue([
    { id: 'c1', name: 'Ali', current_balance: 1500, credit_limit: 2000 },
  ]),
}));

async function openWithOneItem() {
  render(<MemoryRouter><NewSalePage /></MemoryRouter>);
  await screen.findByText(/^Ali/);
  fireEvent.click(await screen.findByText('Black Lawn'));
}

const selectAli = () =>
  fireEvent.change(screen.getByLabelText('Customer'), { target: { value: 'c1' } });
const receive = (amount: string) =>
  fireEvent.change(screen.getByLabelText(/amount received/i), { target: { value: amount } });
const complete = () => fireEvent.submit(document.querySelector('form')!);

describe('NewSalePage payments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.role = 'owner';
    createSale.mockResolvedValue({ id: 'sale-1', invoice_number: 'INV-000007' });
  });

  it('lets the shopkeeper type half a meter without losing the line', async () => {
    await openWithOneItem();
    for (const value of ['0', '0.', '0.5']) {
      fireEvent.change(screen.getByLabelText('Quantity in meter'), { target: { value } });
      expect(screen.getByLabelText('Remove Black Lawn')).toBeTruthy();
    }
    complete();
    await waitFor(() =>
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({
          items: [expect.objectContaining({ variant_id: 'v1', quantity: 0.5 })],
          payments: [{ amount: 400, method: 'cash' }],
        }),
      ),
    );
  });

  it('does not save a line without a quantity', async () => {
    await openWithOneItem();
    fireEvent.change(screen.getByLabelText('Quantity in meter'), { target: { value: '' } });
    complete();
    expect(await screen.findByText(/enter the quantity of black lawn/i)).toBeTruthy();
    expect(createSale).not.toHaveBeenCalled();
  });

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

  it('offers a receipt after the sale, then starts a clean one', async () => {
    getSale.mockResolvedValue({
      id: 'sale-1',
      invoice_number: 'INV-000007',
      customer_name: 'Ali',
      subtotal: '2400.00',
      discount: '100.00',
      total: '2300.00',
      paid_amount: '1000.00',
      created_at: '2026-10-01T08:00:00Z',
      items: [
        { id: 'i1', product_name: 'Black Lawn', unit: 'meter', quantity: '3.000', unit_price: '800.00', total: '2400.00' },
      ],
    });
    let printed = '';
    window.print = vi.fn(() => {
      printed = document.querySelector('body > .print-receipt')?.textContent ?? '';
      window.dispatchEvent(new Event('afterprint'));
    });
    await openWithOneItem();
    complete();
    fireEvent.click(await screen.findByText('Print receipt'));
    await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1));
    expect(getSale).toHaveBeenCalledWith('sale-1');
    expect(printed).toMatch(/Ahmed Fabrics.*0300-1234567.*INV-000007.*Ali.*Black Lawn/);
    expect(printed).toMatch(/3 meter x Rs. 800.*Total.*2,300.*Paid.*1,000.*Remaining.*1,300/);
    await waitFor(() => expect(document.querySelector('.print-receipt')).toBeNull());

    fireEvent.click(screen.getByText('New sale'));
    expect(screen.getByText(/tap a product to add it/i)).toBeTruthy();
  });

  it('tells how much cash to give back and records only the bill', async () => {
    await openWithOneItem();
    receive('1000');
    expect(screen.getByText('Give back').parentElement?.textContent).toMatch(/200/);
    complete();
    await waitFor(() =>
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({ payments: [{ amount: 800, method: 'cash' }] }),
      ),
    );
  });

  it('adds a new customer without losing the bill', async () => {
    createCustomer.mockResolvedValue({ id: 'c2', name: 'Bilal', current_balance: 0 });
    await openWithOneItem();
    fireEvent.click(screen.getByRole('button', { name: 'Khata' }));
    fireEvent.click(screen.getByRole('button', { name: 'New customer' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Bilal' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect((screen.getByLabelText('Customer') as HTMLSelectElement).value).toBe('c2'),
    );
    complete();
    await waitFor(() =>
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({
          customer_id: 'c2',
          items: [expect.objectContaining({ variant_id: 'v1' })],
        }),
      ),
    );
  });

  it('never saves a cash bill when adding a customer', async () => {
    await openWithOneItem();
    fireEvent.click(screen.getByRole('button', { name: 'New customer' }));
    await screen.findByLabelText('Name');
    expect(createSale).not.toHaveBeenCalled();
  });

  it('does not offer staff a new customer, which the server would refuse', async () => {
    auth.role = 'cashier';
    await openWithOneItem();
    expect(screen.queryByRole('button', { name: 'New customer' })).toBeNull();
  });

  it('refuses more than the bill when it is not cash', async () => {
    await openWithOneItem();
    fireEvent.click(screen.getByRole('button', { name: 'Other' }));
    receive('900');
    complete();
    expect(await screen.findByText(/must be between 0 and/)).toBeTruthy();
    expect(createSale).not.toHaveBeenCalled();
  });

  it('warns about a khata sale over the limit but still posts it', async () => {
    await openWithOneItem();
    selectAli();
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Khata' }));
    expect(screen.getByRole('alert').textContent).toMatch(/2,300.*300.*2,000/);

    fireEvent.click(screen.getByText('Save on Khata'));
    await waitFor(() =>
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({ customer_id: 'c1', payments: [] }),
      ),
    );
  });
});

describe('NewSalePage catalog', () => {
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const type = (label: string | RegExp, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

  beforeEach(() => {
    vi.clearAllMocks();
    auth.role = 'owner';
    createSale.mockResolvedValue({ id: 'sale-1', invoice_number: 'INV-000007' });
    catalog.getCategories.mockResolvedValue([{ id: 'c1', name: 'Lawn' }]);
    catalog.createProduct.mockImplementation(async (data) => ({
      id: 'p2',
      name: data.name,
      unit: data.unit,
      category_id: data.category_id,
      category: { id: 'c1', name: 'Lawn' },
      variants: [{ id: 'v2', is_active: true, ...data.variants[0] }],
    }));
    stock.postOpeningInventory.mockResolvedValue({});
  });

  it('makes a product with its stock and puts it on the bill', async () => {
    await openWithOneItem();
    type('Search product', 'Khaddar');
    press('Add product');
    await screen.findByRole('dialog');
    expect((screen.getByLabelText('Product name') as HTMLInputElement).value).toBe('Khaddar');
    type('Sale price (Rs)', '900');
    type(/how much do you have now/i, '12.5');
    press('Save product');
    expect(await screen.findByText(/enter the cost price too/i)).toBeTruthy();
    expect(catalog.createProduct).not.toHaveBeenCalled();

    type('Cost price (Rs)', '600');
    press('Save product');
    expect(await screen.findByLabelText('Remove Khaddar')).toBeTruthy();
    expect(screen.getByLabelText('Remove Black Lawn')).toBeTruthy();
    expect(stock.postOpeningInventory).toHaveBeenCalledWith(
      expect.objectContaining({
        lines: [expect.objectContaining({ variant_id: 'v2', quantity: 12.5, unit_cost: 600, cost_status: 'known' })],
      }),
    );
    expect(createSale).not.toHaveBeenCalled();
  });

  it('never makes the product twice when only its stock failed', async () => {
    stock.postOpeningInventory.mockRejectedValueOnce(new Error('No internet.'));
    await openWithOneItem();
    press('Add product');
    await screen.findByRole('dialog');
    type('Product name', 'Khaddar');
    type('Sale price (Rs)', '900');
    type('Cost price (Rs)', '600');
    type(/how much do you have now/i, '5');
    press('Save product');
    expect(await screen.findByText(/product is saved, but its stock is not/i)).toBeTruthy();
    press('Save product');
    expect(await screen.findByLabelText('Remove Khaddar')).toBeTruthy();
    expect(catalog.createProduct).toHaveBeenCalledTimes(1);
    const [first, second] = stock.postOpeningInventory.mock.calls.map(([sent]) => sent);
    expect(second).toEqual(first); // same key, so the server cannot count it twice
  });

  it('adds a category and starts the next product in it', async () => {
    catalog.createCategory.mockResolvedValue({ id: 'c2', name: 'Wool' });
    await openWithOneItem();
    press('Add category');
    await screen.findByRole('dialog');
    type('Category name', 'lawn');
    press('Save category');
    expect(await screen.findByText('You already have this category.')).toBeTruthy();
    type('Category name', 'Wool');
    press('Save category');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(createSale).not.toHaveBeenCalled();

    catalog.getCategories.mockResolvedValue([{ id: 'c1', name: 'Lawn' }, { id: 'c2', name: 'Wool' }]);
    press('Add product');
    await screen.findByRole('dialog');
    expect((screen.getByLabelText('Category') as HTMLSelectElement).value).toBe('c2');
  });

  it('does not offer staff what only the owner may add', async () => {
    auth.role = 'cashier';
    await openWithOneItem();
    expect(screen.queryByRole('button', { name: 'Add product' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add category' })).toBeNull();
  });
});
