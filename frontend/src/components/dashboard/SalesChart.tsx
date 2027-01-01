import { useState } from 'react';
import { formatCurrency } from '../../lib/formatters.ts';
import type { TrendBucket } from '../../types/index.ts';

const day = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Date(iso).toLocaleDateString('en-GB', options);
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

/** Smallest 1, 2 or 5 times a power of ten, doubled or not, that clears the tallest bar. */
function niceMax(value: number): number {
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 4, 5, 8, 10].map((n) => n * power).find((n) => n >= value) ?? value;
}

/** Daily sales, oldest first. The last bar is today. */
export function SalesChart({ buckets }: { buckets: TrendBucket[] }) {
  const [active, setActive] = useState<number | null>(null);
  const highest = Math.max(0, ...buckets.map((b) => b.revenue));

  if (highest <= 0) {
    return <p className="home-chart-empty">Each day’s sales will show here once you make a bill.</p>;
  }

  const max = niceMax(highest);
  const last = buckets.length - 1;
  const shown = active === null ? null : buckets[active];

  return (
    <div className="home-chart">
      <div className="home-plot" aria-hidden="true" onPointerLeave={() => setActive(null)}>
        {[1, 0.5, 0].map((part) => (
          <div key={part} className="home-grid" style={{ bottom: `${part * 100}%` }}>
            <span>{compact.format(max * part)}</span>
          </div>
        ))}
        <div className="home-bars">
          {buckets.map((bucket, i) => (
            <div
              key={bucket.bucket_start}
              data-today={i === last}
              data-active={i === active}
              onPointerEnter={() => setActive(i)}
              onPointerDown={() => setActive(i)}
            >
              <i style={{ height: `${(Math.max(0, bucket.revenue) / max) * 100}%` }} />
              <span data-label={(last - i) % 3 === 0}>
                {i === last ? 'Today' : day(bucket.bucket_start, { day: 'numeric', month: 'short' })}
              </span>
            </div>
          ))}
        </div>
        {shown && active !== null && (
          <div
            className="home-tip"
            style={
              active > last / 2
                ? { right: `${((last - active + 1) / buckets.length) * 100}%` }
                : { left: `${((active + 1) / buckets.length) * 100}%` }
            }
          >
            <strong>{formatCurrency(shown.revenue)}</strong>
            <span>{day(shown.bucket_start, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
            <span>
              {shown.sales_count} {shown.sales_count === 1 ? 'bill' : 'bills'}
            </span>
          </div>
        )}
      </div>

      <table className="sr-only">
        <caption>Sales per day</caption>
        <tbody>
          {buckets.map((bucket) => (
            <tr key={bucket.bucket_start}>
              <th scope="row">{day(bucket.bucket_start, { day: 'numeric', month: 'long' })}</th>
              <td>{formatCurrency(bucket.revenue)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
