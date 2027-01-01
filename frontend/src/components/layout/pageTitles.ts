// Page titles per layout. Kept framework-free so both layouts (and tests)
// share the same prefix-matching behavior.

export const shopRouteTitleMap: Record<string, string> = {
  '/dashboard': 'Home',
  '/inventory': 'Stock',
  '/inventory/movements': 'Stock History',
  '/inventory/opening': 'Opening Stock',
  '/categories': 'Categories',
  '/sales': 'Sales',
  '/sales/new': 'New Sale',
  '/purchases': 'Purchases',
  '/purchases/new': 'New Purchase',
  '/customers': 'Customers',
  '/customers/khata': 'Customer Khata',
  '/suppliers': 'Suppliers',
  '/suppliers/khata': 'Supplier Khata',
  '/expenses': 'Expenses',
  '/reports': 'Reports',
  '/analytics': 'Analytics',
  '/ai-chat': 'AI Assistant',
  '/employees': 'Employees',
  '/settings': 'Settings',
};

export const adminRouteTitleMap: Record<string, string> = {
  '/admin': 'Platform Overview',
  '/admin/health': 'Platform Health',
  '/admin/users': 'Platform Users',
  '/admin/shops': 'Platform Shops',
};

/**
 * Exact map hit, else the longest known prefix match (so detail routes like
 * /admin/users/:id or /customers/khata/:id inherit their parent's title).
 */
export function resolvePageTitle(
  pathname: string,
  routeTitleMap: Record<string, string>,
): string {
  const exact = routeTitleMap[pathname];
  if (exact) return exact;

  let best = 'KapraOS';
  let bestLength = 0;
  for (const [prefix, title] of Object.entries(routeTitleMap)) {
    if (pathname.startsWith(`${prefix}/`) && prefix.length > bestLength) {
      best = title;
      bestLength = prefix.length;
    }
  }
  return best;
}
