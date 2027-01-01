import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { PlusCircle } from 'lucide-react';
import { SalesChart } from '../components/dashboard/SalesChart.tsx';
import { PageContainer, PageHeader } from '../components/layout/index.ts';
import { Alert, Badge, Skeleton } from '../components/ui/index.ts';
import { formatCurrency, formatDate, formatQuantity, localDayRange, toDateInput } from '../lib/formatters.ts';
import { getSalesTrend } from '../lib/api/analytics.ts';
import { getDashboard } from '../lib/api/dashboard.ts';
import { getSales } from '../lib/api/sales.ts';
import { getInventory } from '../lib/api/inventory.ts';
import type { DashboardSummary, InventoryItem, Sale, TrendBucket } from '../types/index.ts';
import './dashboard.css';

const CHART_DAYS = 14;

const toNum = (value: unknown): number => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

function chartStart(): string {
  const first = new Date();
  first.setDate(first.getDate() - (CHART_DAYS - 1));
  return localDayRange(toDateInput(first)).start_date;
}

/** `null` means that part could not be loaded, which is not the same as having nothing in it. */
interface HomeData {
  summary: DashboardSummary;
  trend: TrendBucket[] | null;
  sales: Sale[] | null;
  lowStock: InventoryItem[] | null;
}

function Panel({ title, to, link, children }: { title: string; to: string; link: string; children: ReactNode }) {
  return (
    <section className="home-panel">
      <header>
        <h2>{title}</h2>
        <Link to={to}>{link}</Link>
      </header>
      {children}
    </section>
  );
}

export function DashboardPage() {
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    Promise.all([
      getDashboard(),
      getSalesTrend({ start_date: chartStart(), granularity: 'day' }).then(
        (trend) => trend.buckets,
        () => null,
      ),
      getSales({ limit: 5 }).catch(() => null),
      getInventory({ low_stock: true }).catch(() => null),
    ])
      .then(([summary, trend, sales, lowStock]) => {
        if (current) setData({ summary, trend, sales, lowStock });
      })
      .catch((err) => {
        if (current) setError(err instanceof Error ? err.message : 'Check your connection.');
      });
    return () => {
      current = false;
    };
  }, [attempt]);

  const retry = () => {
    setError(null);
    setAttempt((n) => n + 1);
  };

  return (
    <PageContainer className="home">
      <PageHeader
        title="Home"
        description={new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
        actions={
          <>
            <Link to="/expenses" className="home-action">
              Add expense
            </Link>
            <Link to="/purchases/new" className="home-action">
              New purchase
            </Link>
            <Link to="/sales/new" className="home-action home-action-main">
              <PlusCircle className="w-5 h-5" />
              New Sale
            </Link>
          </>
        }
      />

      {error ? (
        <Alert variant="danger" title="Today’s numbers could not be loaded">
          {error}{' '}
          <button type="button" onClick={retry} className="ml-1 cursor-pointer font-semibold underline">
            Try again
          </button>
        </Alert>
      ) : data ? (
        <HomeContent data={data} />
      ) : (
        <div className="home-top" role="status" aria-label="Loading today’s numbers">
          <Skeleton className="h-96 w-full" />
          <Skeleton className="h-96 w-full" />
        </div>
      )}
    </PageContainer>
  );
}

function HomeContent({ data: { summary, trend, sales, lowStock } }: { data: HomeData }) {
  const netSales = toNum(summary.today_net_sales ?? summary.today_sales);
  const returned = toNum(summary.today_returns_total);
  const refunded = toNum(summary.today_cash_refunds_total);
  const profit = toNum(summary.today_net_profit);
  const yesterday = trend && trend.length > 1 ? trend[trend.length - 2] : null;
  const lowCount = summary.low_stock_variant_count ?? lowStock?.length ?? 0;

  const money = [
    {
      label: 'Money received today',
      value: toNum(summary.today_net_payments_received ?? summary.today_payments_received),
      hint:
        plural(summary.today_payment_count, 'payment') +
        (refunded > 0 ? `, ${formatCurrency(refunded)} given back` : ''),
      to: '/sales',
    },
    {
      label: 'Purchases today',
      value: toNum(summary.today_net_purchases ?? summary.today_purchases),
      hint: plural(summary.today_purchase_count, 'purchase'),
      to: '/purchases?date=today',
    },
    {
      label: 'Customers owe you',
      value: toNum(summary.receivables_outstanding),
      hint: 'Open customer khata',
      to: '/customers',
    },
    {
      label: 'You owe suppliers',
      value: toNum(summary.payables_outstanding),
      hint: 'Open supplier khata',
      to: '/suppliers',
    },
  ];

  return (
    <>
      <div className="home-top">
        <Panel title="Sales today" to="/analytics" link="Analytics">
          <p className="home-figure">{formatCurrency(netSales)}</p>
          <p className="home-note">
            {plural(summary.today_sales_count, 'bill')}
            {returned > 0 && `, ${formatCurrency(returned)} returned`}
            {yesterday && `. Yesterday’s total was ${formatCurrency(yesterday.revenue)}.`}
          </p>
          {trend ? (
            <SalesChart buckets={trend} />
          ) : (
            <p className="home-chart-empty">The daily sales chart could not be loaded.</p>
          )}
        </Panel>

        <Panel title={profit < 0 ? 'Loss today' : 'Profit today'} to="/reports?period=today" link="Reports">
          <p className="home-figure" data-loss={profit < 0}>
            {formatCurrency(Math.abs(profit))}
          </p>
          <p className="home-note">What is left after cost and expenses</p>
          <dl className="home-sum">
            <div>
              <dt>Sales</dt>
              <dd>{formatCurrency(netSales)}</dd>
            </div>
            <div>
              <dt>Cost of goods sold</dt>
              <dd>{formatCurrency(-toNum(summary.today_cogs))}</dd>
            </div>
            <div>
              <dt>Expenses</dt>
              <dd>{formatCurrency(-toNum(summary.today_expenses))}</dd>
            </div>
            <div>
              <dt>{profit < 0 ? 'Net loss' : 'Net profit'}</dt>
              <dd>{formatCurrency(profit)}</dd>
            </div>
          </dl>
        </Panel>
      </div>

      <div className="home-panel home-money">
        {money.map((item) => (
          <Link key={item.label} to={item.to}>
            <span>{item.label}</span>
            <strong>{formatCurrency(item.value)}</strong>
            <small>{item.hint}</small>
          </Link>
        ))}
      </div>

      <div className="home-lists">
        <Panel title="Latest sales" to="/sales?date=30days" link="See all">
          {!sales ? (
            <p className="home-empty">Latest sales could not be loaded.</p>
          ) : sales.length === 0 ? (
            <p className="home-empty">
              No sales yet. <Link to="/sales/new">Make the first bill</Link>
            </p>
          ) : (
            <ul>
              {sales.map((sale) => {
                const back = toNum(sale.returned_total);
                return (
                  <li key={sale.id}>
                    <Link to={`/sales?date=${toDateInput(new Date(sale.created_at))}`}>
                      <span>
                        <b>{sale.customer_name || 'Walk-in customer'}</b>
                        <small>
                          {formatDate(sale.created_at, true)}
                          {back > 0.005 && `, ${formatCurrency(back)} returned`}
                        </small>
                      </span>
                      <strong>{formatCurrency(toNum(sale.net_total ?? toNum(sale.total_amount) - back))}</strong>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel
          title={lowCount > 0 ? `Running low: ${plural(lowCount, 'item')}` : 'Running low'}
          to="/inventory?status=low"
          link="See all"
        >
          {!lowStock ? (
            <p className="home-empty">Low stock could not be loaded.</p>
          ) : lowStock.length === 0 ? (
            <p className="home-empty">Nothing is running low.</p>
          ) : (
            <ul>
              {lowStock.slice(0, 5).map((item) => {
                const quantity = toNum(item.quantity_on_hand ?? item.quantity);
                return (
                  <li key={item.id}>
                    <Link to="/inventory?status=low">
                      <b>{item.product_name || item.sku}</b>
                      <Badge variant={quantity <= 0 ? 'destructive' : 'warning'} className="shrink-0">
                        {quantity <= 0 ? 'Finished' : `${formatQuantity(quantity, item.unit)} left`}
                      </Badge>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
