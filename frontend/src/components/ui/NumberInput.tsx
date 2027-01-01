import { useState } from 'react';
import { Input, type InputProps } from './Input.tsx';

export interface NumberInputProps extends Omit<InputProps, 'value' | 'onChange' | 'type'> {
  value: number;
  /** `text` is what is in the box, to tell an empty box from a typed 0. */
  onChange: (value: number, text: string) => void;
  /** Digits allowed after the point. */
  decimals?: number;
}

/**
 * A number box that keeps exactly what is being typed ("0", "0.", "") while
 * the page only sees the number. 0 is shown as an empty box.
 */
export function NumberInput({ value, onChange, decimals = 2, ...props }: NumberInputProps) {
  const [draft, setDraft] = useState(value ? String(value) : '');
  // The draft is stale once the page sets a different number, e.g. with +/-.
  const typed = draft === '.' ? 0 : Number(draft || 0);
  const text = typed === value ? draft : value ? String(value) : '';

  return (
    <Input
      placeholder="0"
      autoComplete="off"
      {...props}
      type="text"
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        const next = e.target.value.replace(',', '.');
        if (!new RegExp(`^\\d*(\\.\\d{0,${decimals}})?$`).test(next)) return;
        setDraft(next);
        onChange(Number(next === '.' ? 0 : next || 0), next);
      }}
    />
  );
}
