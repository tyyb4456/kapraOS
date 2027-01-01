import type React from 'react';
import {
  ChartNoAxesCombined,
  ArrowLeftRight,
  FolderTree,
  House,
  PackagePlus,
  PlusCircle,
  Receipt,
  Settings,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Truck,
  UserCog,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react';

export interface NavItem {
  label: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  ownerOnly?: boolean;
}

/** Everyday work, always visible. */
export const mainNav: NavItem[] = [
  { label: 'Home', path: '/dashboard', icon: House, ownerOnly: true },
  { label: 'New Sale', path: '/sales/new', icon: PlusCircle },
  { label: 'Sales', path: '/sales', icon: Receipt },
  { label: 'Customers', path: '/customers', icon: Users },
  { label: 'Stock', path: '/inventory', icon: Warehouse, ownerOnly: true },
  { label: 'Purchases', path: '/purchases', icon: ShoppingBag, ownerOnly: true },
  { label: 'Expenses', path: '/expenses', icon: Wallet, ownerOnly: true },
  { label: 'Reports', path: '/reports', icon: ChartNoAxesCombined, ownerOnly: true },
];

/** Occasional work, behind "More". */
export const moreNav: NavItem[] = [
  { label: 'Suppliers', path: '/suppliers', icon: Truck, ownerOnly: true },
  { label: 'Categories', path: '/categories', icon: FolderTree, ownerOnly: true },
  { label: 'Opening Stock', path: '/inventory/opening', icon: PackagePlus, ownerOnly: true },
  { label: 'Stock History', path: '/inventory/movements', icon: ArrowLeftRight, ownerOnly: true },
  { label: 'Analytics', path: '/analytics', icon: TrendingUp, ownerOnly: true },
  { label: 'AI Assistant', path: '/ai-chat', icon: Sparkles, ownerOnly: true },
  { label: 'Employees', path: '/employees', icon: UserCog, ownerOnly: true },
  { label: 'Settings', path: '/settings', icon: Settings, ownerOnly: true },
];

const allPaths = [...mainNav, ...moreNav].map((item) => item.path);

/** The one menu entry for a page: the longest path that contains it. */
export function activeNavPath(pathname: string): string | undefined {
  return allPaths
    .filter((path) => pathname === path || pathname.startsWith(`${path}/`))
    .sort((a, b) => b.length - a.length)[0];
}
