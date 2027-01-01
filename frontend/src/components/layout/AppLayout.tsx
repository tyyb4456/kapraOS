import { Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { BottomNav } from './BottomNav.tsx';
import { LoadingState } from './LoadingState.tsx';
import { PageErrorBoundary } from './PageErrorBoundary.tsx';
import { Sidebar } from './Sidebar.tsx';
import { resolvePageTitle, shopRouteTitleMap } from './pageTitles.ts';

export function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => {
    const title = resolvePageTitle(pathname, shopRouteTitleMap);
    document.title = title === 'KapraOS' ? title : `${title} | KapraOS`;
    window.scrollTo?.(0, 0);
  }, [pathname]);

  return (
    <div className="app-shell flex min-h-screen bg-[var(--clay-bg)] text-zinc-900 dark:text-zinc-100">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((prev) => !prev)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <main className="flex-1 min-w-0">
        <PageErrorBoundary key={pathname}>
          <Suspense fallback={<LoadingState message="Loading..." />}>
            <Outlet />
          </Suspense>
        </PageErrorBoundary>
      </main>
      <BottomNav onOpenMenu={() => setMobileOpen(true)} />
    </div>
  );
}
