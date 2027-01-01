import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Store } from 'lucide-react';

/** The room every signed-out screen shares: the landing page's charcoal, with the form in front. */
export function AuthStage({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="auth-stage">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-6 text-center">
          <Link
            to="/"
            aria-label="KapraOS"
            className="clay-icon-tile mx-auto mb-3 h-11 w-11 border-transparent bg-[var(--accent)] text-[var(--accent-on)]"
          >
            <Store className="h-5 w-5" />
          </Link>
          <h1 className="text-2xl font-bold tracking-tight text-white">{title}</h1>
          <p className="mt-1 text-sm text-[var(--sand)]">{subtitle}</p>
        </div>
        {children}
      </div>
    </div>
  );
}
