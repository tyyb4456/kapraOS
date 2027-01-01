import { Minus, Plus } from 'lucide-react';
import { roundQuantity } from '../../lib/formatters.ts';
import { NumberInput } from './NumberInput.tsx';

interface QuantityInputProps {
  value: number;
  onChange: (value: number) => void;
  unit?: string;
}

export function QuantityInput({ value, onChange, unit = 'units' }: QuantityInputProps) {
  const buttonClass =
    'clay-icon-tile w-11 h-11 shrink-0 text-zinc-700 dark:text-zinc-200 bg-[var(--clay-surface-soft)] disabled:opacity-40 cursor-pointer';
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        aria-label="Less"
        disabled={value <= 1}
        onClick={() => onChange(roundQuantity(value - 1))}
        className={buttonClass}
      >
        <Minus className="w-4 h-4" />
      </button>
      <div className="w-20">
        <NumberInput
          value={value}
          onChange={onChange}
          decimals={3}
          aria-label={`Quantity in ${unit}`}
          onFocus={(e) => e.target.select()}
          className="text-center font-semibold"
        />
      </div>
      <button
        type="button"
        aria-label="More"
        onClick={() => onChange(roundQuantity(value + 1))}
        className={buttonClass}
      >
        <Plus className="w-4 h-4" />
      </button>
    </div>
  );
}
