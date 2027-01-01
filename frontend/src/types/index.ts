// Auth & Identity
export type UserRole = 'owner' | 'admin' | 'manager' | 'cashier' | 'staff';

export interface AuthMeResponse {
  id: string;
  clerk_user_id: string;
  shop_id: string | null;
  role: UserRole | string | null;
  is_platform_admin?: boolean;
}

export interface CurrentUser {
  id: string;
  clerkUserId: string;
  shopId: string | null;
  role: UserRole | string | null;
  isPlatformAdmin: boolean;
  email?: string;
  fullName?: string;
}

// Employees & invitations
export type InvitationStatus = 'pending' | 'accepted' | 'revoked' | 'expired';

export interface EmployeeInvitation {
  id: string;
  email: string;
  role: string;
  status: InvitationStatus;
  expires_at: string;
  accepted_at?: string | null;
  revoked_at?: string | null;
  created_at: string;
}

export interface EmployeeInvitationCreated extends EmployeeInvitation {
  token: string;
  invite_path: string;
  invite_url: string;
}

export interface AcceptInvitationResult {
  shop_id: string;
  shop_name: string;
  role: string;
  already_member: boolean;
}

export interface ShopEmployee {
  id: string;
  name: string;
  email: string;
  role: string;
  created_at: string;
}

// Product & Catalog
export type UnitOfMeasure = 'meters' | 'yards' | 'pieces' | 'sets' | 'rolls';

export interface Category {
  id: string;
  shop_id: string;
  name: string;
  code?: string | null;
  parent_id?: string | null;
  variants_count?: number;
  products_count?: number;
  created_at: string;
}

export interface ProductVariant {
  id: string;
  product_id: string;
  sku: string;
  barcode?: string | null;
  purchase_price: number;
  selling_price: number;
  unit: string;
  attributes: Record<string, string>;
  is_active: boolean;
}

export interface Product {
  id: string;
  shop_id: string;
  name: string;
  code?: string | null;
  category_id?: string | null;
  category?: Category | null;
  unit: UnitOfMeasure;
  description?: string | null;
  variants_count?: number;
  variants?: ProductVariant[];
  created_at: string;
}

// Inventory
export interface InventoryItem {
  id: string;
  variant_id: string;
  sku: string;
  product_name: string;
  unit: UnitOfMeasure;
  attributes: Record<string, string>;
  quantity_on_hand: number;
  quantity?: number;
  cost_price: number;
  selling_price: number;
  low_stock_threshold?: number;
  reserved_quantity?: number | string;
}

export type MovementType =
  | 'purchase_in'
  | 'sale_out'
  | 'return_in'
  | 'return_out'
  | 'adjustment'
  | 'transfer'
  | 'purchase'
  | 'sale'
  | 'customer_return'
  | 'supplier_return'
  | 'damage'
  | 'opening';

export interface StockMovement {
  id: string;
  variant_id: string;
  sku: string;
  product_name: string;
  movement_type: MovementType;
  quantity: number;
  unit: UnitOfMeasure;
  reference_type?: string | null;
  reference_id?: string | null;
  notes?: string | null;
  created_at: string;
}

// Opening Inventory - the one-time starting stock of a shop (not a purchase).
// Mirrors the backend /inventory/opening schemas; quantities/amounts arrive as
// strings (backend Decimal precision), so they are typed number | string.
export type OpeningInventorySource = 'manual' | 'import';
export type OpeningInventoryCostStatus = 'known' | 'estimated';

export interface OpeningInventoryLineInput {
  variant_id: string;
  quantity: number | string | null;
  unit_cost: number | string | null;
  cost_status: string | null;
}

export interface OpeningInventoryPreviewLine {
  index: number;
  variant_id: string | null;
  sku: string | null;
  product_name: string | null;
  unit: string | null;
  quantity: number | string | null;
  unit_cost: number | string | null;
  cost_status: OpeningInventoryCostStatus | null;
  value: number | string | null;
  current_quantity: number | string;
  current_weighted_average_cost: number | string;
  projected_weighted_average_cost: number | string | null;
  errors: string[];
  warnings: string[];
}

export interface OpeningInventoryPreview {
  valid: boolean;
  total_value: number | string;
  entry_count: number;
  estimated_entry_count: number;
  lines: OpeningInventoryPreviewLine[];
}

export interface PostOpeningInventoryRequest {
  idempotency_key: string;
  lines: OpeningInventoryLineInput[];
  source?: OpeningInventorySource;
  notes?: string | null;
}

export interface OpeningInventoryMovement {
  id: string;
  movement_type: MovementType;
  quantity: number | string;
  unit_cost?: number | string | null;
  reference_type?: string | null;
  reference_id?: string | null;
  created_at: string;
}

export interface OpeningInventoryEntry {
  id: string;
  variant_id: string;
  sku?: string | null;
  product_name?: string | null;
  unit: string;
  quantity: number | string;
  unit_cost: number | string;
  cost_status: OpeningInventoryCostStatus;
  value: number | string;
  created_at: string;
  movement?: OpeningInventoryMovement | null;
}

export interface OpeningInventoryBatch {
  id: string;
  shop_id: string;
  source: OpeningInventorySource;
  notes?: string | null;
  entry_count: number;
  estimated_entry_count: number;
  total_value: number | string;
  created_by_user_id?: string | null;
  created_at: string;
}

export interface OpeningInventoryBatchDetail extends OpeningInventoryBatch {
  entries: OpeningInventoryEntry[];
}

// Customer & Khata
export interface Customer {
  id: string;
  shop_id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  current_balance: number;
  credit_limit?: number | null;
  created_at: string;
}

export interface KhataEntry {
  id: string;
  party_id: string;
  party_name: string;
  entry_date: string;
  entry_type: 'sale' | 'payment' | 'purchase' | 'return' | 'adjustment';
  debit: number;
  credit: number;
  balance_after: number;
  reference?: string | null;
  notes?: string | null;
  payment_id?: string | null;
  sale_id?: string | null;
  purchase_id?: string | null;
  return_id?: string | null;
}

// Supplier & Payables
export interface Supplier {
  id: string;
  shop_id: string;
  name: string;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
  current_balance: number;
  created_at: string;
}

// Sales & POS
export type SaleStatus = 'completed' | 'partial' | 'cancelled' | 'returned';
export type PaymentMethod = 'cash' | 'card' | 'bank' | 'jazzcash' | 'easypaisa' | 'other';

export interface SaleItem {
  id?: string;
  variant_id: string;
  product_name: string;
  sku: string;
  unit: UnitOfMeasure;
  quantity: number;
  unit_price: number;
  subtotal: number;
}

export interface SaleDetailItem {
  id: string;
  variant_id: string;
  quantity: number | string;
  unit_price: number | string;
  cost_price?: number | string;
  discount?: number | string;
  total?: number | string;
  product_name?: string | null;
  unit?: string | null;
}

export interface SaleDetail {
  id: string;
  shop_id: string;
  invoice_number: string | null;
  customer_id?: string | null;
  customer_name?: string | null;
  status: SaleStatus;
  subtotal: number | string;
  discount: number | string;
  total: number | string;
  paid_amount: number | string;
  due_amount?: number | string;
  /** What is left to pay after later khata payments and returns. */
  khata_due?: number | string | null;
  items: SaleDetailItem[];
  created_at: string;
  returned_total?: number | string;
}

export interface SaleReturnItem {
  id: string;
  sale_item_id: string;
  variant_id: string;
  quantity: number | string;
  unit_price: number | string;
  cost_price: number | string;
  discount: number | string;
  total: number | string;
}

export interface SaleReturn {
  id: string;
  shop_id: string;
  sale_id: string;
  customer_id?: string | null;
  total_amount: number | string;
  ar_amount: number | string;
  cash_refund: number | string;
  cogs_amount: number | string;
  notes?: string | null;
  created_at: string;
  items: SaleReturnItem[];
}

export interface CreateSaleReturnResponse {
  return: SaleReturn;
  remaining_quantities: Record<string, number | string>;
  sale_id: string;
  total_return_amount: number | string;
  ar_amount: number | string;
  cash_refund: number | string;
}

export interface Sale {
  id: string;
  shop_id: string;
  invoice_number: string;
  customer_id?: string | null;
  customer_name?: string | null;
  status: SaleStatus;
  payment_method?: PaymentMethod | null;
  /** Every method used on the bill. */
  payment_methods?: PaymentMethod[];
  subtotal: number | string;
  discount: number | string;
  total_amount: number | string;
  paid_amount: number | string;
  due_amount?: number | string;
  /** What is left to pay after later khata payments and returns. */
  khata_due?: number | string | null;
  items_count: number;
  items?: SaleItem[];
  created_at: string;
  // Return-aware totals from backend (strings for Decimal precision).
  returned_total?: number | string;
  net_total?: number | string | null;
  returns_count?: number;
}

// Purchases
export type PurchaseStatus = 'received' | 'pending' | 'ordered' | 'cancelled';

export interface PurchaseItem {
  id?: string;
  variant_id: string;
  product_name: string;
  sku: string;
  unit: UnitOfMeasure;
  quantity: number;
  unit_cost: number;
  subtotal: number;
}

export interface PurchaseDetailItem {
  id: string;
  variant_id: string;
  quantity: number | string;
  unit_cost: number | string;
  total?: number | string;
}

export interface PurchaseDetail {
  id: string;
  shop_id: string;
  supplier_id: string;
  invoice_number: string | null;
  subtotal?: number | string;
  discount?: number | string;
  total: number | string;
  paid_amount: number | string;
  due_amount?: number | string;
  items: PurchaseDetailItem[];
  created_at: string;
}

export interface PurchaseReturnItem {
  id: string;
  purchase_item_id: string;
  variant_id: string;
  quantity: number | string;
  unit_cost: number | string;
  discount: number | string;
  total: number | string;
}

export interface PurchaseReturn {
  id: string;
  shop_id: string;
  purchase_id: string;
  supplier_id: string;
  total_amount: number | string;
  notes?: string | null;
  created_at: string;
  items: PurchaseReturnItem[];
}

export interface CreatePurchaseReturnResponse {
  return: PurchaseReturn;
  remaining_quantities: Record<string, number | string>;
  purchase_id: string;
  total_return_amount: number | string;
}

export interface Purchase {
  id: string;
  shop_id: string;
  order_number: string;
  supplier_id?: string | null;
  supplier_name?: string | null;
  status: PurchaseStatus;
  total_amount: number | string;
  discount: number | string;
  paid_amount: number | string;
  /** What is left to pay after later khata payments and returns (lists only). */
  khata_due?: number | string;
  items_count: number;
  items?: PurchaseItem[];
  created_at: string;
  returned_total?: number | string;
  net_total?: number | string | null;
  returns_count?: number;
}

// Expenses (matches backend ExpenseResponse: id, shop_id, category,
// description, amount, payment_method, expense_date, created_at, updated_at)
export interface Expense {
  id: string;
  shop_id: string;
  category: string;
  amount: number | string;
  payment_method: string;
  description: string | null;
  expense_date: string;
  created_at: string;
  updated_at?: string;
  // Legacy frontend fields kept optional for backwards-compat; do not use in new code.
  date?: string;
  receipt_ref?: string | null;
}

// Reports & Financial Summary
export interface FinancialSummary {
  period_start: string;
  period_end: string;
  total_sales: number;
  total_cogs: number;
  gross_profit: number;
  total_expenses: number;
  /** What total_expenses is made of, by ledger account code. */
  expense_breakdown: Array<{ code: string; name: string; amount: number }>;
  net_profit: number;
  receivables: number;
  payables: number;
}

// Shop Settings
export interface ShopSettings {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  currency: string;
  tax_id: string | null;
  default_unit: string;
  created_at: string;
  updated_at: string;
}

export interface UpdateShopSettingsRequest {
  name?: string;
  phone?: string | null;
  address?: string | null;
  currency?: string;
  tax_id?: string | null;
  default_unit?: string;
}

// Analytics - sales trend (GET /reports/sales-trend)
export interface TrendBucket {
  bucket_start: string;
  revenue: number;
  cogs: number;
  gross_profit: number;
  expenses: number;
  net_profit: number;
  sales_count: number;
  sales_total: number;
}

export interface SalesTrend {
  start_date: string;
  end_date: string;
  granularity: 'day' | 'week' | 'month' | string;
  buckets: TrendBucket[];
  total_revenue: number;
  total_cogs: number;
  total_gross_profit: number;
  total_expenses: number;
  total_net_profit: number;
  total_sales_count: number;
}

// Dashboard (GET /reports/dashboard)
export interface DashboardSummary {
  as_of: string;
  today_sales: number;
  today_sales_count: number;
  today_returns_total?: number;
  today_returns_count?: number;
  today_net_sales?: number | null;
  today_payments_received: number;
  today_payment_count: number;
  today_cash_refunds_total?: number;
  today_ar_reduction_total?: number;
  today_net_payments_received?: number | null;
  today_purchases: number;
  today_purchase_count: number;
  today_purchase_returns_total?: number;
  today_purchase_returns_count?: number;
  today_net_purchases?: number | null;
  today_cogs: number;
  today_gross_profit: number;
  today_expenses: number;
  today_net_profit: number;
  receivables_outstanding: number;
  payables_outstanding: number;
  inventory_quantity: number;
  inventory_estimated_value: number;
  low_stock_variant_count: number | null;
  low_stock_available: boolean;
  notes: string[];
}

// Platform Administration (Super Admin Panel) - mirrors app/schemas/admin.py.
// Data is only returned to users whose server-side is_platform_admin flag is
// set; these types are inert on their own.
export interface AdminDailyCount {
  day: string;
  count: number;
}

export interface AdminUnavailableMetric {
  key: string;
  reason: string;
}

export interface AdminOverview {
  generated_at: string;
  total_users: number;
  total_owners: number;
  total_staff: number;
  platform_admin_count: number;
  total_shops: number;
  new_users_last_7_days: number;
  new_users_last_30_days: number;
  new_shops_last_7_days: number;
  new_shops_last_30_days: number;
  total_sales: number;
  sales_last_30_days: number;
  total_purchases: number;
  purchases_last_30_days: number;
  total_payments: number;
  payments_last_30_days: number;
  total_customers: number;
  total_suppliers: number;
  total_products: number;
  user_registrations_by_day: AdminDailyCount[];
  shop_creations_by_day: AdminDailyCount[];
  unavailable_metrics: AdminUnavailableMetric[];
}

export interface AdminHealthCheck {
  name: string;
  status: string;
  detail: string | null;
  latency_ms: number | null;
}

export interface AdminHealth {
  status: string;
  checked_at: string;
  checks: AdminHealthCheck[];
}

export interface AdminUserSummary {
  id: string;
  name: string;
  email: string;
  clerk_user_id: string | null;
  role: UserRole | string;
  is_platform_admin: boolean;
  shop_id: string | null;
  shop_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminUserListResponse {
  users: AdminUserSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface AdminUserShopSummary {
  id: string;
  name: string;
  currency: string;
  created_at: string;
}

export interface AdminUserDetailResponse {
  user: AdminUserSummary;
  shop: AdminUserShopSummary | null;
  shop_members_count: number;
}

export interface AdminShopOwner {
  id: string;
  name: string;
  email: string;
}

export interface AdminShopSummary {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  currency: string;
  created_at: string;
  owner: AdminShopOwner | null;
  user_count: number;
  sales_count: number;
  purchases_count: number;
  products_count: number;
}

export interface AdminShopListResponse {
  shops: AdminShopSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface AdminShopMember {
  id: string;
  name: string;
  email: string;
  role: UserRole | string;
  is_platform_admin: boolean;
  created_at: string;
}

export interface AdminShopDetailResponse {
  shop: AdminShopSummary;
  members: AdminShopMember[];
  customers_count: number;
  suppliers_count: number;
  expenses_count: number;
  last_sale_at: string | null;
}
