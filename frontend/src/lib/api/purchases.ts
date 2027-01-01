import { apiClient } from './client.ts';
import type { PaymentMethod, Purchase } from '../../types/index.ts';

export async function getPurchases(params?: {
  supplier_id?: string;
  status?: string;
  search?: string;
  start_date?: string;
  end_date?: string;
  /** Only bills with something left to pay. */
  unpaid?: boolean;
  limit?: number;
  offset?: number;
}): Promise<Purchase[]> {
  return apiClient.get<Purchase[]>('/purchases', { params });
}

export interface CreatePurchaseRequest {
  supplier_id: string;
  items: Array<{
    variant_id: string;
    quantity: number;
    unit_cost: number;
  }>;
  invoice_number?: string;
  discount?: number;
  /** Money handed over now. Without it the whole bill goes on khata. */
  payment?: { amount: number; method: PaymentMethod };
}

export async function createPurchase(data: CreatePurchaseRequest): Promise<Purchase> {
  return apiClient.post<Purchase>('/purchases', data);
}

export async function getPurchase(purchaseId: string): Promise<Purchase> {
  return apiClient.get<Purchase>(`/purchases/${purchaseId}`);
}

export interface UpdatePurchaseRequest {
  supplier_id?: string;
  invoice_number?: string | null;
  discount?: number;
  items?: Array<{
    variant_id: string;
    quantity: number;
    unit_cost: number;
  }>;
}

export async function updatePurchase(purchaseId: string, data: UpdatePurchaseRequest): Promise<Purchase> {
  return apiClient.patch<Purchase>(`/purchases/${purchaseId}`, data);
}

export async function deletePurchase(purchaseId: string): Promise<void> {
  await apiClient.delete(`/purchases/${purchaseId}`);
}
