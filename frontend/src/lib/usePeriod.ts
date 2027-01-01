import { useSearchParams } from 'react-router-dom';
import { localDayRange, toDateInput } from './formatters.ts';

/** The local day `days` days ago, as YYYY-MM-DD. */
export const daysAgo = (days: number) => {
  const now = new Date();
  return toDateInput(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days));
};

export const isDay = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00`));

/** First and last day of a period, or null when it is not one. */
const periodDays = (period: string): [string, string] | null => {
  if (period === '7days') return [daysAgo(6), daysAgo(0)];
  if (period === '30days') return [daysAgo(29), daysAgo(0)];
  return isDay(period) ? [period, period] : null;
};

/** The period as API dates. Nothing for '' (all dates). */
export const periodRange = (period: string) => {
  const days = periodDays(period);
  return days ? localDayRange(days[0], days[1]) : {};
};

/**
 * The period a list shows, kept in the URL (?date=today, 7days, 30days or a
 * day). With nothing chosen it is `defaultPeriod`, but a search then looks
 * through every date: `period` is '' for that. `typed` is the search box right
 * now, while `search` may still be waiting for typing to stop.
 */
export function usePeriod(defaultPeriod: 'today' | '30days', search: string, typed = search) {
  const [params, setParams] = useSearchParams();
  const resolve = (value: string) => (value === 'today' ? daysAgo(0) : value);
  const fallback = resolve(defaultPeriod);
  const inUrl = resolve(params.get('date') ?? '');
  const hasChosen = periodDays(inUrl) !== null;

  /** '' goes back to the default. */
  const setPeriod = (next: string) => {
    const rest = new URLSearchParams(params);
    // The default needs no URL, which leaves later searches free to look everywhere.
    if (!next || (next === fallback && !typed.trim())) rest.delete('date');
    else rest.set('date', next);
    setParams(rest, { replace: true });
  };

  return { period: hasChosen ? inUrl : search ? '' : fallback, hasChosen, setPeriod };
}
