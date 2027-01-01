import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import {
  PageContainer,
  PageHeader,
} from '../../components/layout/index.ts';
import {
  Button,
  Select,
  Alert,
  Card,
  CardContent,
  Skeleton,
} from '../../components/ui/index.ts';
import { formatCurrency } from '../../lib/formatters.ts';
import { getFinancialSummary } from '../../lib/api/reports.ts';
import { getShopSettings } from '../../lib/api/shops.ts';
import { PrintableReport } from '../../components/reports/PrintableReport.tsx';
import type { FinancialSummary } from '../../types/index.ts';

const PERIOD_LABELS: Record<string, string> = {
  today: 'Today',
  this_week: 'This Week',
  this_month: 'This Month',
  this_year: 'This Year',
};

export function ReportsPage() {
  const [shopName, setShopName] = useState('');
  const [period, setPeriod] = useState('this_month');
  const [summary, setSummary] = useState<FinancialSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loadSummary = async () => {
      try {
        setLoading(true);
        setError(null);
        setSummary(null);
        const data = await getFinancialSummary(period);
        setSummary(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load the report.');
      } finally {
        setLoading(false);
      }
    };
    loadSummary();
  }, [period]);

  useEffect(() => {
    getShopSettings()
      .then((shop) => setShopName(shop.name))
      .catch(() => undefined);
  }, []);

  const lines = summary
    ? [
        { label: 'Sales', value: summary.total_sales },
        { label: 'Cost of the goods sold', value: -summary.total_cogs },
        { label: 'Profit on goods', value: summary.gross_profit, strong: true },
        { label: 'Shop expenses', value: -summary.total_expenses },
      ]
    : [];

  return (
    <>
      <PageContainer maxWidth="narrow">
        <PageHeader
          title="Reports"
          actions={
            <>
              <div className="w-40">
                <Select
                  aria-label="Period"
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                  options={Object.entries(PERIOD_LABELS).map(([value, label]) => ({ value, label }))}
                />
              </div>
              <Button
                variant="outline"
                leftIcon={<Download className="w-4 h-4" />}
                onClick={() => window.print()}
                disabled={loading || !summary}
              >
                Export PDF
              </Button>
            </>
          }
        />

        {error && <Alert variant="danger">{error}</Alert>}

        <Card>
          <CardContent>
            {loading ? (
              <Skeleton className="h-56 w-full" />
            ) : summary ? (
              <>
                <div className="text-sm text-zinc-600">
                  Your {summary.net_profit >= 0 ? 'profit' : 'loss'}, {PERIOD_LABELS[period]}
                </div>
                <div
                  className={`font-tabular text-3xl font-bold mb-4 ${
                    summary.net_profit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {formatCurrency(Math.abs(summary.net_profit))}
                </div>
                <dl className="divide-y divide-[var(--clay-border)] border-t border-[var(--clay-border)]">
                  {lines.map((line) => (
                    <div
                      key={line.label}
                      className={`flex justify-between gap-4 py-3 text-sm ${line.strong ? 'font-semibold' : ''}`}
                    >
                      <dt>{line.label}</dt>
                      <dd className="font-tabular">{formatCurrency(line.value)}</dd>
                    </div>
                  ))}
                </dl>
              </>
            ) : (
              <p className="py-6 text-center text-sm text-zinc-500">No report to show</p>
            )}
          </CardContent>
        </Card>

        {summary && !loading && (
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
        )}

        <Link to="/analytics" className="inline-block py-2 text-sm underline">
          See sales charts
        </Link>
      </PageContainer>
      {summary && !loading && (
        <PrintableReport
          shopName={shopName || 'KapraOS'}
          periodLabel={PERIOD_LABELS[period]}
          summary={summary}
        />
      )}
    </>
  );
}
