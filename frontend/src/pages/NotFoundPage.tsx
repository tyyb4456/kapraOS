import { Link } from 'react-router-dom';
import { Home } from 'lucide-react';
import { Button } from '../components/ui/Button.tsx';

export function NotFoundPage() {
  return (
    <div className="min-h-screen bg-[var(--clay-bg)] flex flex-col items-center justify-center p-6 text-center">
      <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 mb-1">
        Page Not Found
      </h1>
      <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-sm mb-6">
        The application page or route you are looking for does not exist or has been moved.
      </p>
      <Link to="/dashboard">
        <Button
          variant="primary"
          size="sm"
          leftIcon={<Home className="w-4 h-4" />}
        >
          Return to Dashboard
        </Button>
      </Link>
    </div>
  );
}
