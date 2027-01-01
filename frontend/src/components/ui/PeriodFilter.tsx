import { daysAgo, isDay } from '../../lib/usePeriod.ts';
import { Button } from './Button.tsx';
import { DatePicker } from './DatePicker.tsx';

interface PeriodFilterProps {
  /** A day, '7days', '30days', or '' while a search covers all dates. */
  period: string;
  onChange: (period: string) => void;
}

/** Buttons for the usual periods, and a calendar for any single day. */
export function PeriodFilter({ period, onChange }: PeriodFilterProps) {
  const periods = [
    { value: daysAgo(0), label: 'Today' },
    { value: daysAgo(1), label: 'Yesterday' },
    { value: '7days', label: 'Last 7 days' },
    { value: '30days', label: 'Last 30 days' },
  ];
  return (
    <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2">
      {periods.map(({ value, label }) => (
        <Button
          key={value}
          variant={period === value ? 'primary' : 'outline'}
          aria-pressed={period === value}
          onClick={() => onChange(value)}
        >
          {label}
        </Button>
      ))}
      <div className="col-span-2 sm:w-44">
        <DatePicker value={isDay(period) ? period : ''} onChange={onChange} placeholder="Pick a day" />
      </div>
      {!period && <p className="col-span-2 text-sm text-zinc-500">Searching all dates</p>}
    </div>
  );
}
