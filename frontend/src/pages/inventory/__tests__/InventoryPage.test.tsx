import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { InventoryPage } from '../InventoryPage.tsx';

const api = vi.hoisted(() => ({ getInventory: vi.fn(), updateReorderLevel: vi.fn() }));
vi.mock('../../../lib/api/inventory.ts', () => api);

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

describe('InventoryPage reorder level', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.getInventory.mockResolvedValue([item]);
  });

  const openEditor = async () => {
    render(
      <MemoryRouter>
        <InventoryPage />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /set reorder level/i }));
    return screen.getByLabelText(/low stock at or below/i);
  };

  it('saves a level and updates the stock status', async () => {
    api.updateReorderLevel.mockResolvedValue({ ...item, low_stock_threshold: '25.500' });
    const input = await openEditor();
    expect(screen.getByText('Healthy')).toBeTruthy();
    fireEvent.change(input, { target: { value: '25.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByText('Low Stock')).toBeTruthy());
    expect(api.updateReorderLevel).toHaveBeenCalledWith('v1', '25.5');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('rejects an invalid level without calling the API', async () => {
    const input = await openEditor();
    fireEvent.change(input, { target: { value: '-3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(/0 or more/)).toBeTruthy();
    expect(api.updateReorderLevel).not.toHaveBeenCalled();
  });
});
