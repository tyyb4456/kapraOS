import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, ChevronLeft, ChevronRight, LogOut, Store, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { isOwnerRole } from '../../context/identity.ts';
import { ThemeToggle } from '../ui/ThemeToggle.tsx';
import { activeNavPath, mainNav, moreNav, type NavItem } from './navigation.ts';

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export function Sidebar({
  collapsed,
  onToggleCollapse,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  const { user, signOut, role } = useAuth();
  const { pathname } = useLocation();
  const isOwner = isOwnerRole(role);
  const [moreOpen, setMoreOpen] = useState(false);

  const active = activeNavPath(pathname);
  const visible = (items: NavItem[]) => items.filter((item) => !item.ownerOnly || isOwner);
  const main = visible(mainNav);
  const more = visible(moreNav);
  const moreIsActive = more.some((item) => item.path === active);

  const renderContent = (isDrawer: boolean) => {
    const narrow = collapsed && !isDrawer;
    const showMore = isDrawer || moreOpen || moreIsActive;

    const renderLink = (item: NavItem) => {
      const Icon = item.icon;
      const isActive = item.path === active;
      return (
        <Link
          key={item.path}
          to={item.path}
          onClick={onCloseMobile}
          aria-current={isActive ? 'page' : undefined}
          title={narrow ? item.label : undefined}
          className={`flex items-center gap-3 px-3 py-2.5 text-sm rounded-xl border transition-colors ${
            isActive
              ? 'clay-nav-active font-semibold'
              : 'border-transparent text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/70'
          } ${narrow ? 'justify-center px-2' : ''}`}
        >
          <Icon className="w-5 h-5 shrink-0" />
          {!narrow && <span className="truncate">{item.label}</span>}
        </Link>
      );
    };

    return (
      <div className="dark clay-sidebar flex flex-col h-full select-none">
        <div className="flex items-center justify-between h-14 px-3 shrink-0">
          {!narrow && (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[var(--accent)] text-[var(--accent-on)] flex items-center justify-center shrink-0">
                <Store className="w-4 h-4" />
              </div>
              <span className="text-base font-bold text-zinc-900 dark:text-zinc-50 truncate">
                KapraOS
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={isDrawer ? onCloseMobile : onToggleCollapse}
            aria-label={isDrawer ? 'Close menu' : collapsed ? 'Expand menu' : 'Collapse menu'}
            className="flex items-center justify-center w-10 h-10 rounded-xl text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            {isDrawer ? (
              <X className="w-5 h-5" />
            ) : collapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <ChevronLeft className="w-4 h-4" />
            )}
          </button>
        </div>

        <nav aria-label="Main menu" className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
          {main.map(renderLink)}
          {more.length > 0 && !isDrawer && (
            <button
              type="button"
              onClick={() => setMoreOpen(!showMore)}
              aria-expanded={showMore}
              disabled={moreIsActive}
              title={narrow ? 'More' : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-xl text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/70 cursor-pointer ${
                narrow ? 'justify-center px-2' : ''
              }`}
            >
              <ChevronDown
                className={`w-5 h-5 shrink-0 transition-transform ${showMore ? 'rotate-180' : ''}`}
              />
              {!narrow && <span>More</span>}
            </button>
          )}
          {isDrawer && more.length > 0 && (
            <div className="border-t border-[var(--clay-border-soft)] my-2" />
          )}
          {showMore && more.map(renderLink)}
        </nav>

        <div
          className={`p-3 border-t border-[var(--clay-border-soft)] shrink-0 flex items-center gap-2 ${
            narrow ? 'flex-col' : ''
          }`}
        >
          {!narrow && (
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                {user?.fullName || 'Shopkeeper'}
              </div>
              <div className="text-xs capitalize text-zinc-500 dark:text-zinc-400">
                {role || 'staff'}
              </div>
            </div>
          )}
          <ThemeToggle className="w-10 h-10" />
          <button
            type="button"
            onClick={() => signOut()}
            aria-label="Sign out"
            title="Sign out"
            className="clay-icon-tile w-10 h-10 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <>
      <aside
        className={`hidden lg:block print:hidden shrink-0 h-screen sticky top-0 z-30 ${
          collapsed ? 'w-16' : 'w-56'
        }`}
      >
        {renderContent(false)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden print:hidden">
          <div
            className="fixed inset-0 bg-zinc-950/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="fixed inset-y-0 left-0 w-72 z-50 shadow-xl">{renderContent(true)}</div>
        </div>
      )}
    </>
  );
}
