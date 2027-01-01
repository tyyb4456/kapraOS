import { Link, useLocation } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { isOwnerRole } from '../../context/identity.ts';
import { activeNavPath, mainNav } from './navigation.ts';

const OWNER_TABS = ['/dashboard', '/sales/new', '/customers', '/inventory'];
const STAFF_TABS = ['/sales/new', '/sales', '/customers'];

/** Thumb-reach navigation for phones and tablets. */
export function BottomNav({ onOpenMenu }: { onOpenMenu: () => void }) {
  const { role } = useAuth();
  const active = activeNavPath(useLocation().pathname);
  const paths = isOwnerRole(role) ? OWNER_TABS : STAFF_TABS;
  const tabClass = (isActive: boolean) =>
    `flex-1 min-w-0 h-full flex flex-col items-center justify-center gap-0.5 text-xs cursor-pointer ${
      isActive
        ? 'font-semibold text-[var(--accent-ink)]'
        : 'text-zinc-600 dark:text-zinc-400'
    }`;

  return (
    <nav
      aria-label="Quick menu"
      className="bottom-nav lg:hidden print:hidden fixed inset-x-0 bottom-0 z-30 flex bg-[var(--clay-surface)] border-t border-[var(--clay-border)]"
    >
      {paths.map((path) => {
        const item = mainNav.find((entry) => entry.path === path)!;
        const Icon = item.icon;
        return (
          <Link
            key={path}
            to={path}
            aria-current={active === path ? 'page' : undefined}
            className={tabClass(active === path)}
          >
            <Icon className="w-5 h-5" />
            {item.label}
          </Link>
        );
      })}
      <button
        type="button"
        onClick={onOpenMenu}
        className={tabClass(!!active && !paths.includes(active))}
      >
        <Menu className="w-5 h-5" />
        More
      </button>
    </nav>
  );
}
