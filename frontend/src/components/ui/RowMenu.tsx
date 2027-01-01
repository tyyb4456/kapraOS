import React, { useEffect, useRef, useState } from 'react';
import { MoreVertical } from 'lucide-react';

export interface RowAction {
  label: string;
  onSelect: () => void;
  icon?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
}

/** The "three dots" button that keeps rarely used actions out of a list row. */
export function RowMenu({ label, actions }: { label: string; actions: RowAction[] }) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<React.CSSProperties | null>(null);
  const open = position !== null;

  const toggle = () => {
    if (open) return setPosition(null);
    const box = buttonRef.current!.getBoundingClientRect();
    const right = Math.max(8, document.documentElement.clientWidth - box.right);
    const height = actions.length * 44 + 16;
    // Open upwards when the list would run under the bottom of the screen.
    const fitsBelow = box.bottom + height + 72 < window.innerHeight;
    setPosition(
      fitsBelow || box.top < height
        ? { right, top: box.bottom + 4 }
        : { right, bottom: window.innerHeight - box.top + 4 },
    );
  };

  useEffect(() => {
    if (!open) return;
    const close = () => setPosition(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      close();
      buttonRef.current?.focus();
    };
    const onPointer = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!listRef.current?.contains(target) && !buttonRef.current?.contains(target)) close();
    };
    listRef.current?.querySelector('button')?.focus({ preventScroll: true });
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    document.addEventListener('mousedown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      document.removeEventListener('mousedown', onPointer);
    };
  }, [open]);

  return (
    <div className="print:hidden inline-block text-left">
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-label={label}
        className="flex items-center justify-center w-10 h-10 rounded-xl text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
      >
        <MoreVertical className="w-5 h-5" />
      </button>
      {open && (
        <div
          ref={listRef}
          style={position}
          className="clay-menu fixed z-40 min-w-48 p-2"
        >
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              disabled={action.disabled}
              onClick={() => {
                setPosition(null);
                action.onSelect();
              }}
              className={`w-full h-11 px-3 flex items-center gap-3 rounded-lg text-sm text-left hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50 cursor-pointer ${
                action.danger
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-zinc-800 dark:text-zinc-200'
              }`}
            >
              {action.icon}
              {action.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
