import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { InventoryPage } from '../InventoryPage.tsx';

const api = vi.hoisted(() => ({
  getInventory: vi.fn(),
  updateReorderLevel: vi.fn(),
  adjustStock: vi.fn(),
}));
vi.mock('../../../lib/api/inventory.ts', () => api);
const catalog = vi.hoisted(() => ({
  getProducts: vi.fn(),
  getCategories: vi.fn(),
  updateProduct: vi.fn(),
  updateVariant: vi.fn(),
  createProduct: vi.fn(),
  createCategory: vi.fn(),
  deleteProduct: vi.fn(),
}));
vi.mock('../../../lib/api/products.ts', () => catalog);

// The API sends decimals as strings.
const item = {
  id: 'i1',
  variant_id: 'v1',
  sku: 'LAWN-1',
  product_name: 'Black Lawn',
  unit: 'meter',
  attributes: {},
  quantity_on_hand: '20.000',
  cost_price: '100.00',
  selling_price: '150.00',
  low_stock_threshold: '0.000',
};

const product = {
  id: 'p1',
  name: 'Black Lawn',
  code: 'LAWN',
  unit: 'meter',
  category_id: 'c1',
  variants: [
    { id: 'v1', sku: 'LAWN-1', barcode: null, unit: 'meter', purchase_price: '100.00', selling_price: '150.00', is_active: true },
  ],
};

const openMenu = async (choice: string) => {
  render(
    <MemoryRouter>
      <InventoryPage />
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByRole('button', { name: /actions for black lawn/i }));
  fireEvent.click(screen.getByText(choice));
};

beforeEach(() => {
  vi.clearAllMocks();
  api.getInventory.mockResolvedValue([item]);
  catalog.getProducts.mockResolvedValue([product]);
  catalog.getCategories.mockResolvedValue([{ id: 'c1', name: 'Lawn' }]);
});

describe('InventoryPage low stock alert', () => {
  it('saves a level and updates the stock status', async () => {
    api.updateReorderLevel.mockResolvedValue({ ...item, low_stock_threshold: '25.500' });
    await openMenu('Low stock alert');
    expect(screen.queryByText('Low')).toBeNull();
    fireEvent.change(screen.getByLabelText(/tell me when/i), { target: { value: '25.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByText('Low')).toBeTruthy());
    expect(api.updateReorderLevel).toHaveBeenCalledWith('v1', '25.5');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('rejects an invalid level without calling the API', async () => {
    await openMenu('Low stock alert');
    fireEvent.change(screen.getByLabelText(/tell me when/i), { target: { value: '-3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(/0 or more/)).toBeTruthy();
    expect(api.updateReorderLevel).not.toHaveBeenCalled();
  });
});

describe('InventoryPage stock count', () => {
  it('sends the difference with a reason and shows the new count', async () => {
    api.adjustStock.mockResolvedValue({ ...item, quantity_on_hand: '17.500' });
    await openMenu('Correct stock count');
    const count = screen.getByLabelText(/how much is on the shelf/i);
    const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    for (const [value, message] of [
      ['-1', /0 or more/],
      ['20', /nothing to correct/],
      ['17.5', /choose a reason/i],
    ] as const) {
      fireEvent.change(count, { target: { value } });
      save();
      expect((await screen.findByRole('alert')).textContent).toMatch(message);
    }
    expect(api.adjustStock).not.toHaveBeenCalled();
    expect(screen.getByText(/stock loss/).textContent).toMatch(/2.5/);

    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Damaged' } });
    save();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.adjustStock).toHaveBeenCalledWith('v1', -2.5, 'Damaged');
    expect(screen.getByText(/17.5/)).toBeTruthy();
  });
});

describe('InventoryPage list', () => {
  it('counts low and finished products and filters by them', async () => {
    const more = { ...product, id: 'p2', name: 'Khaddar', variants: [{ ...product.variants[0], id: 'v2' }] };
    catalog.getProducts.mockResolvedValue([product, more]);
    render(
      <MemoryRouter>
        <InventoryPage />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('button', { name: 'All (2)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Low or finished (1)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Finished (1)' }));
    expect(screen.getByText('Khaddar')).toBeTruthy();
    expect(screen.queryByText('Black Lawn')).toBeNull();
  });

  it('draws a big catalog in parts', async () => {
    catalog.getProducts.mockResolvedValue(
      Array.from({ length: 101 }, (_, i) => ({ ...product, id: `p${i}`, name: `Suit ${i}`, variants: [] })),
    );
    render(
      <MemoryRouter>
        <InventoryPage />
      </MemoryRouter>,
    );
    const more = await screen.findByText('Show more (1 left)');
    expect(screen.queryByText('Suit 100')).toBeNull();
    fireEvent.click(more);
    expect(screen.getByText('Suit 100')).toBeTruthy();
  }, 20_000); // draws 200 rows: about 1.5s alone, several when all files run together
});

describe('InventoryPage products', () => {
  it('changes only the sale price', async () => {
    await openMenu('Edit or change price');
    fireEvent.change(screen.getByLabelText('Sale price (Rs)'), { target: { value: '175' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(catalog.updateVariant).toHaveBeenCalledTimes(1));
    expect(catalog.updateVariant).toHaveBeenCalledWith('v1', { selling_price: 175 });
    expect(catalog.updateProduct.mock.calls[0][1]).not.toHaveProperty('unit');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('makes the first category together with the first product', async () => {
    catalog.getProducts.mockResolvedValue([]);
    catalog.getCategories.mockResolvedValue([]);
    catalog.createCategory.mockResolvedValue({ id: 'c9' });
    render(
      <MemoryRouter>
        <InventoryPage />
      </MemoryRouter>,
    );
    await screen.findByText(/no products yet/i);
    fireEvent.click(screen.getByRole('button', { name: 'Add product' }));
    fireEvent.change(screen.getByLabelText('Product name'), { target: { value: 'Khaddar' } });
    fireEvent.change(screen.getByLabelText('Sale price (Rs)'), { target: { value: '900' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save product' }));

    await waitFor(() =>
      expect(catalog.createProduct).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Khaddar',
          category_id: 'c9',
          variants: [expect.objectContaining({ selling_price: 900 })],
        }),
      ),
    );
    expect(catalog.createCategory).toHaveBeenCalledWith({ name: 'General' });
  });
});
