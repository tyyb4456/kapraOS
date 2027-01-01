import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import {
  ErrorState,
  LoadingState,
  PageContainer,
  PageHeader,
} from '../../components/layout/index.ts';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/index.ts';
import { formatCurrency, formatDate, formatQuantity } from '../../lib/formatters.ts';
import { getOpeningInventoryBatch } from '../../lib/api/openingInventory.ts';
import type { OpeningInventoryBatchDetail } from '../../types/index.ts';

export function OpeningInventoryBatchPage() {
  const { batchId } = useParams<{ batchId: string }>();
  const location = useLocation();
  const justPosted = (location.state as { justPosted?: boolean } | null)?.justPosted === true;

  const [batch, setBatch] = useState<OpeningInventoryBatchDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);

  const loadBatch = useCallback(async () => {
    if (!batchId) return;
    try {
      setLoading(true);
      setError(null);
      setNotFound(false);
      setBatch(await getOpeningInventoryBatch(batchId));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load the opening inventory batch';
      if (message.toLowerCase().includes('not found')) {
        setNotFound(true);
      } else {
        setError(message);
      }
    } finally {
      setLoading(false);
    }
  }, [batchId]);

  useEffect(() => {
    void loadBatch();
  }, [loadBatch]);

  return (
    <PageContainer>
      <div className="flex items-center gap-2 mb-2">
        <Link
          to="/inventory/opening"
          className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-900 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Opening Inventory
        </Link>
      </div>

      {loading ? (
        <LoadingState message="Loading opening inventory batch..." />
      ) : notFound ? (
        <ErrorState
          title="Batch not found"
          message="This opening inventory batch does not exist or belongs to another shop."
        />
      ) : error || !batch ? (
        <ErrorState
          title="Could not load batch"
          message={error || 'Unknown error'}
          onRetry={() => void loadBatch()}
        />
      ) : (
        <>
          <PageHeader
            title="Opening Stock"
            description={`Saved ${formatDate(batch.created_at)}`}
          />

          {justPosted && (
            <Alert variant="success" className="mb-4" title="Opening stock saved">
              Your stock now shows these quantities. No purchase or supplier khata was made.
            </Alert>
          )}

          <Alert variant="info" className="mb-4" title="Opening stock cannot be changed">
            Each product can be entered here only once.
          </Alert>

          <Card className="mb-4">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-sm font-semibold">Summary</CardTitle>
              {batch.source === 'import' ? (
                <Badge variant="info" size="sm">From file</Badge>
              ) : (
                <Badge variant="neutral" size="sm">Typed in</Badge>
              )}
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                <div>
                  <dt className="text-zinc-500">Products</dt>
                  <dd className="mt-0.5 font-tabular text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {batch.entry_count}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Guessed costs</dt>
                  <dd className="mt-0.5 font-tabular text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {batch.estimated_entry_count}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Total value</dt>
                  <dd className="mt-0.5 font-tabular text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {formatCurrency(Number(batch.total_value))}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Notes</dt>
                  <dd className="mt-0.5 text-zinc-700 dark:text-zinc-300">{batch.notes || '—'}</dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-semibold">Products</CardTitle>
            </CardHeader>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead align="right">Quantity</TableHead>
                  <TableHead align="right">Cost price</TableHead>
                  <TableHead>Cost is</TableHead>
                  <TableHead align="right">Value</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {batch.entries.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="cell-title font-medium text-zinc-900 dark:text-zinc-100">
                      {entry.product_name || entry.sku || 'Product'}
                      <div className="text-xs font-normal text-zinc-500">{entry.sku}</div>
                    </TableCell>
                    <TableCell align="right" label="Quantity" className="font-tabular">
                      {formatQuantity(Number(entry.quantity), entry.unit)}
                    </TableCell>
                    <TableCell align="right" label="Cost price" className="font-tabular text-zinc-600">
                      {formatCurrency(Number(entry.unit_cost))}
                    </TableCell>
                    <TableCell label="Cost is">
                      {entry.cost_status === 'estimated' ? (
                        <Badge variant="warning" size="sm">A guess</Badge>
                      ) : (
                        <Badge variant="success" size="sm">Exact</Badge>
                      )}
                    </TableCell>
                    <TableCell align="right" label="Value" className="font-tabular font-semibold text-zinc-900 dark:text-zinc-100">
                      {formatCurrency(Number(entry.value))}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>

          <div className="mt-4 flex justify-end">
            <Link to="/inventory">
              <Button variant="outline" size="sm">
                See stock
              </Button>
            </Link>
          </div>
        </>
      )}
    </PageContainer>
  );
}
