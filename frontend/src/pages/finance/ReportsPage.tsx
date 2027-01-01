import { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChartNoAxesCombined, Printer } from 'lucide-react';
import { PageContainer, PageHeader } from '../../components/layout/index.ts';
import { Button, Alert, Card, CardContent, Skeleton } from '../../components/ui/index.ts';
import { formatCurrency, formatDate, localDayRange } from '../../lib/formatters.ts';
import { getFinancialSummary } from '../../lib/api/reports.ts';
import { getShopSettings } from '../../lib/api/shops.ts';
import { PrintableReport } from '../../components/reports/PrintableReport.tsx';
import { REPORT_PERIODS, reportDays, reportLines } from '../../components/reports/report.ts';
import type { FinancialSummary } from '../../types/index.ts';

export function ReportsPage() {
  const [shopName, setShopName] = useState('');
  const [params, setParams] = useSearchParams();
  const period =
    REPORT_PERIODS.find((p) => p.value === params.get('period')) ??
    REPORT_PERIODS.find((p) => p.value === 'month')!;
  const [from, to] = reportDays(period.value);
  const [summary, setSummary] = useState<FinancialSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true; // a slow answer for an old period must not replace a newer one
    const loadSummary = async () => {
      setLoading(true);
      setError(null);
      setSummary(null);
      try {
        const data = await getFinancialSummary(localDayRange(from, to));
        if (current) setSummary(data);
      } catch (err) {
        if (current) setError(err instanceof Error ? err.message : 'Could not load the report.');
      } finally {
        if (current) setLoading(false);
      }
    };
    void loadSummary();
    return () => {
      current = false;
    };
  }, [from, to]);

  useEffect(() => {
    getShopSettings()
      .then((shop) => setShopName(shop.name))
      .catch(() => undefined);
  }, []);

  const day = (value: string) => formatDate(`${value}T00:00:00`);
  const dates = from === to ? day(from) : `${day(from)} to ${day(to)}`;
  const isEmpty =
    summary !== null &&
    summary.total_sales === 0 &&
    summary.total_cogs === 0 &&
    summary.total_expenses === 0;

  return (
    <>
      <PageContainer maxWidth="narrow">
        <PageHeader
          title="Reports"
          description="How much your shop earned."
          actions={
            <Button
              variant="outline"
              leftIcon={<Printer className="w-4 h-4" />}
              onClick={() => window.print()}
              disabled={loading || !summary}
            >
              Print or save PDF
            </Button>
          }
        />

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
          {REPORT_PERIODS.map(({ value, label }) => (
            <Button
              key={value}
              variant={period.value === value ? 'primary' : 'outline'}
              aria-pressed={period.value === value}
              onClick={() => setParams({ period: value }, { replace: true })}
            >
              {label}
            </Button>
          ))}
        </div>

        {error && <Alert variant="danger">{error}</Alert>}

        {(loading || summary) && (
          <Card>
            <CardContent>
              <div className="text-sm text-zinc-500">{dates}</div>
              {!summary ? (
                <Skeleton className="mt-2 h-56 w-full" />
              ) : isEmpty ? (
                <p className="py-6 text-center text-sm text-zinc-500">
                  No sales or expenses in these days
                </p>
              ) : (
                <>
                  <div className="mt-2 text-sm text-zinc-600">
                    {summary.net_profit < 0 ? 'Your shop lost' : 'Your shop earned'}
                  </div>
                  <div
                    className={`font-tabular text-3xl font-bold mb-4 ${
                      summary.net_profit < 0 ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatCurrency(Math.abs(summary.net_profit))}
                  </div>
                  <dl className="border-t border-[var(--clay-border)]">
                    {reportLines(summary).map((line) => (
                      <div
                        key={line.label}
                        className={`flex justify-between gap-4 ${
                          line.detail
                            ? 'pb-2 pl-4 text-sm text-zinc-500'
                            : line.total
                              ? 'py-3 mb-1 border-y border-[var(--clay-border)] font-semibold'
                              : 'py-3 text-sm'
                        }`}
                      >
                        <dt>{line.label}</dt>
                        <dd className="font-tabular whitespace-nowrap">{formatCurrency(line.value)}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-3 text-sm text-zinc-500">
                    Khata sales are counted here even if the customer has not paid yet, so this can
                    be different from the cash you have.
                  </p>
                </>
              )}
            </CardContent>
          </Card>
        )}

        {summary && (
          <section className="space-y-2">
            <h2 className="text-sm font-semibold">Khata right now</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                { label: 'Customers owe you', value: summary.receivables, to: '/customers' },
                { label: 'You owe suppliers', value: summary.payables, to: '/suppliers' },
              ].map((tile) => (
                <Link key={tile.label} to={tile.to} className="clay-tile p-4 block">
                  <div className="text-sm text-zinc-600">{tile.label}</div>
                  <div className="font-tabular text-2xl font-bold mt-1">{formatCurrency(tile.value)}</div>
                </Link>
              ))}
            </div>
          </section>
        )}

        <Link
          to="/analytics"
          className="inline-flex items-center gap-2 h-11 text-sm font-medium text-[var(--accent-ink)] hover:underline"
        >
          <ChartNoAxesCombined className="w-4 h-4" />
          See sales charts
        </Link>
      </PageContainer>
      {summary && (
        <PrintableReport
          shopName={shopName || 'KapraOS'}
          periodLabel={period.label}
          summary={summary}
        />
      )}
    </>
  );
}
