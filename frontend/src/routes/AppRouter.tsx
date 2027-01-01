import { Suspense, lazy } from 'react';
import { Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { AppLayout } from '../components/layout/AppLayout.tsx';
import { AdminLayout } from '../components/layout/AdminLayout.tsx';
import { ProtectedRoute } from '../components/layout/ProtectedRoute.tsx';
import { AdminRoute } from '../components/layout/AdminRoute.tsx';
import { ShopRoute } from '../components/layout/ShopRoute.tsx';
import { OwnerRoute } from '../components/layout/OwnerRoute.tsx';
import { LoadingState } from '../components/layout/LoadingState.tsx';

// Every page is its own download, so a phone only fetches the screen it opens.
const DashboardPage = lazy(() =>
  import('../pages/DashboardPage.tsx').then((m) => ({ default: m.DashboardPage })),
);
const CategoriesPage = lazy(() =>
  import('../pages/catalog/CategoriesPage.tsx').then((m) => ({ default: m.CategoriesPage })),
);
const InventoryPage = lazy(() =>
  import('../pages/inventory/InventoryPage.tsx').then((m) => ({ default: m.InventoryPage })),
);
const StockMovementsPage = lazy(() =>
  import('../pages/inventory/StockMovementsPage.tsx').then((m) => ({ default: m.StockMovementsPage })),
);
const OpeningInventoryPage = lazy(() =>
  import('../pages/inventory/OpeningInventoryPage.tsx').then((m) => ({ default: m.OpeningInventoryPage })),
);
const NewOpeningInventoryPage = lazy(() =>
  import('../pages/inventory/NewOpeningInventoryPage.tsx').then((m) => ({ default: m.NewOpeningInventoryPage })),
);
const OpeningInventoryBatchPage = lazy(() =>
  import('../pages/inventory/OpeningInventoryBatchPage.tsx').then((m) => ({ default: m.OpeningInventoryBatchPage })),
);
const SalesPage = lazy(() =>
  import('../pages/sales/SalesPage.tsx').then((m) => ({ default: m.SalesPage })),
);
const NewSalePage = lazy(() =>
  import('../pages/sales/NewSalePage.tsx').then((m) => ({ default: m.NewSalePage })),
);
const EmployeesPage = lazy(() =>
  import('../pages/employees/EmployeesPage.tsx').then((m) => ({ default: m.EmployeesPage })),
);
const PurchasesPage = lazy(() =>
  import('../pages/purchasing/PurchasesPage.tsx').then((m) => ({ default: m.PurchasesPage })),
);
const NewPurchasePage = lazy(() =>
  import('../pages/purchasing/NewPurchasePage.tsx').then((m) => ({ default: m.NewPurchasePage })),
);
const CustomersPage = lazy(() =>
  import('../pages/relationships/CustomersPage.tsx').then((m) => ({ default: m.CustomersPage })),
);
const CustomerKhataPage = lazy(() =>
  import('../pages/relationships/CustomerKhataPage.tsx').then((m) => ({ default: m.CustomerKhataPage })),
);
const SuppliersPage = lazy(() =>
  import('../pages/relationships/SuppliersPage.tsx').then((m) => ({ default: m.SuppliersPage })),
);
const SupplierKhataPage = lazy(() =>
  import('../pages/relationships/SupplierKhataPage.tsx').then((m) => ({ default: m.SupplierKhataPage })),
);
const SupplierProfilePage = lazy(() =>
  import('../pages/relationships/SupplierProfilePage.tsx').then((m) => ({ default: m.SupplierProfilePage })),
);
const ExpensesPage = lazy(() =>
  import('../pages/finance/ExpensesPage.tsx').then((m) => ({ default: m.ExpensesPage })),
);
const ReportsPage = lazy(() =>
  import('../pages/finance/ReportsPage.tsx').then((m) => ({ default: m.ReportsPage })),
);
const SettingsPage = lazy(() =>
  import('../pages/settings/SettingsPage.tsx').then((m) => ({ default: m.SettingsPage })),
);
const AiChatPage = lazy(() =>
  import('../pages/ai/AiChatPage.tsx').then((m) => ({ default: m.AiChatPage })),
);
const AdminOverviewPage = lazy(() =>
  import('../pages/admin/AdminOverviewPage.tsx').then((m) => ({ default: m.AdminOverviewPage })),
);
const AdminHealthPage = lazy(() =>
  import('../pages/admin/AdminHealthPage.tsx').then((m) => ({ default: m.AdminHealthPage })),
);
const AdminUsersPage = lazy(() =>
  import('../pages/admin/AdminUsersPage.tsx').then((m) => ({ default: m.AdminUsersPage })),
);
const AdminUserDetailPage = lazy(() =>
  import('../pages/admin/AdminUserDetailPage.tsx').then((m) => ({ default: m.AdminUserDetailPage })),
);
const AdminShopsPage = lazy(() =>
  import('../pages/admin/AdminShopsPage.tsx').then((m) => ({ default: m.AdminShopsPage })),
);
const AdminShopDetailPage = lazy(() =>
  import('../pages/admin/AdminShopDetailPage.tsx').then((m) => ({ default: m.AdminShopDetailPage })),
);
const LoginPage = lazy(() =>
  import('../pages/auth/LoginPage.tsx').then((m) => ({ default: m.LoginPage })),
);
const SignUpPage = lazy(() =>
  import('../pages/auth/SignUpPage.tsx').then((m) => ({ default: m.SignUpPage })),
);
const InviteAcceptPage = lazy(() =>
  import('../pages/auth/InviteAcceptPage.tsx').then((m) => ({ default: m.InviteAcceptPage })),
);
const LandingPage = lazy(() =>
  import('../pages/LandingPage.tsx').then((m) => ({ default: m.LandingPage })),
);
const NotFoundPage = lazy(() =>
  import('../pages/NotFoundPage.tsx').then((m) => ({ default: m.NotFoundPage })),
);
const AnalyticsPage = lazy(() =>
  import('../pages/analytics/AnalyticsPage.tsx').then((m) => ({ default: m.AnalyticsPage })),
);

export function AppRouter() {
  return (
    <Suspense fallback={<LoadingState message="Loading..." className="min-h-screen" />}>
    <Routes>
      {/* Public marketing landing — entry point of the app */}
      <Route path="/" element={<LandingPage />} />

      {/* Public / Auth Routes (Wildcards required for Clerk SSO callbacks & sub-flows) */}
      <Route path="/login/*" element={<LoginPage />} />
      <Route path="/signup/*" element={<SignUpPage />} />
      <Route path="/sign-in/*" element={<Navigate to="/login" replace />} />
      <Route path="/sign-up/*" element={<Navigate to="/signup" replace />} />
      <Route path="/invite/:token" element={<InviteAcceptPage />} />

      {/* Shop-facing application - platform admins are sent to /admin */}
      <Route
        element={
          <ProtectedRoute>
            <ShopRoute>
              <AppLayout />
            </ShopRoute>
          </ProtectedRoute>
        }
      >
        {/* Sales & Customers: available to owners and cashiers/salesmen */}
        <Route path="/sales" element={<SalesPage />} />
        <Route path="/sales/new" element={<NewSalePage />} />
        <Route path="/customers" element={<CustomersPage />} />

        {/* Owner-only: everything below is rejected server-side for cashiers */}
        <Route
          element={
            <OwnerRoute>
              <Outlet />
            </OwnerRoute>
          }
        >
          <Route path="/dashboard" element={<DashboardPage />} />

          {/* Catalog */}
          <Route path="/products" element={<Navigate to="/inventory" replace />} />
          <Route path="/categories" element={<CategoriesPage />} />

          {/* Inventory */}
          <Route path="/inventory" element={<InventoryPage />} />
          <Route path="/inventory/movements" element={<StockMovementsPage />} />
          <Route path="/inventory/opening" element={<OpeningInventoryPage />} />
          <Route path="/inventory/opening/new" element={<NewOpeningInventoryPage />} />
          <Route path="/inventory/opening/:batchId" element={<OpeningInventoryBatchPage />} />

          {/* Purchasing */}
          <Route path="/purchases" element={<PurchasesPage />} />
          <Route path="/purchases/new" element={<NewPurchasePage />} />

          {/* Relationships & Khata */}
          <Route path="/customers/khata" element={<Navigate to="/customers" replace />} />
          <Route path="/customers/khata/:id" element={<CustomerKhataPage />} />
          <Route path="/suppliers" element={<SuppliersPage />} />
          <Route path="/suppliers/khata" element={<Navigate to="/suppliers" replace />} />
          <Route path="/suppliers/:id" element={<SupplierProfilePage />} />
          <Route path="/suppliers/khata/:id" element={<SupplierKhataPage />} />

          {/* Team */}
          <Route path="/employees" element={<EmployeesPage />} />

          {/* Finance */}
          <Route path="/expenses" element={<ExpensesPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route
            path="/analytics"
            element={<AnalyticsPage />}
          />

          {/* Settings */}
          <Route path="/settings" element={<SettingsPage />} />

          {/* AI Assistant (live shop-assistant chat) */}
          <Route path="/ai-chat" element={<AiChatPage />} />
        </Route>
      </Route>

      {/* Platform Administration (Super Admin Panel) - platform-only layout */}
      <Route
        element={
          <AdminRoute>
            <AdminLayout />
          </AdminRoute>
        }
      >
        <Route path="/admin" element={<AdminOverviewPage />} />
        <Route path="/admin/health" element={<AdminHealthPage />} />
        <Route path="/admin/users" element={<AdminUsersPage />} />
        <Route path="/admin/users/:userId" element={<AdminUserDetailPage />} />
        <Route path="/admin/shops" element={<AdminShopsPage />} />
        <Route path="/admin/shops/:shopId" element={<AdminShopDetailPage />} />
      </Route>

      {/* 404 Catch-all */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
    </Suspense>
  );
}
