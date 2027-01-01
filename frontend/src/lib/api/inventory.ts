import { apiClient } from './client.ts';
import type { InventoryItem, StockMovement } from '../../types/index.ts';

export async function getInventory(params?: { low_stock?: boolean }): Promise<InventoryItem[]> {
  return apiClient.get<InventoryItem[]>('/inventory', { params });
}

/** Set the quantity at which an item counts as low stock (0 = no alert). */
export async function updateReorderLevel(variantId: string, reorderLevel: string): Promise<InventoryItem> {
  return apiClient.patch<InventoryItem>(`/inventory/${variantId}`, { reorder_level: reorderLevel });
}

/** Correct the count by a signed difference: -2 when two are missing. */
export async function adjustStock(variantId: string, difference: number, reason: string): Promise<InventoryItem> {
  return apiClient.post<InventoryItem>(`/inventory/${variantId}/adjust`, undefined, {
    params: { quantity_delta: difference, notes: reason },
  });
}

export async function getStockMovements(params?: { variant_id?: string; limit?: number }): Promise<StockMovement[]> {
  const response = await apiClient.get<{ movements: StockMovement[]; total: number }>('/inventory/movements', { params });
  return response.movements;
}
