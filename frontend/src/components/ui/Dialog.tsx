import React, { useEffect } from 'react';
import { X } from 'lucide-react';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl';
}

function getWidthClass(maxWidth: string = 'md') {
  if (maxWidth === 'sm') return 'max-w-sm';
  if (maxWidth === 'lg') return 'max-w-lg';
  if (maxWidth === 'xl') return 'max-w-xl';
  return 'max-w-md';
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  maxWidth = 'md',
}: DialogProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-3 sm:p-4">
      <div
        className="fixed inset-0 bg-zinc-950/40 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        className={`clay-dialog relative flex max-h-[calc(100dvh-2rem)] w-full ${getWidthClass(maxWidth)} flex-col p-4 sm:p-6 z-10`}
      >
        <button
          type="button"
          onClick={onClose}
          className="clay-icon-tile absolute right-4 top-4 w-10 h-10 -m-1 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>

        {(title || description) && (
          <div className="mb-4 shrink-0 space-y-1">
            {title && <h2 className="pr-10 text-lg font-semibold text-zinc-900 dark:text-zinc-100">{title}</h2>}
            {description && <p className="text-sm text-zinc-500 dark:text-zinc-400">{description}</p>}
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto py-2 pr-1 text-sm text-zinc-800 dark:text-zinc-200">
          {children}
        </div>

        {footer && (
          <div className="mt-5 flex shrink-0 items-center justify-end gap-2 border-t border-[var(--clay-border-soft)] pt-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
