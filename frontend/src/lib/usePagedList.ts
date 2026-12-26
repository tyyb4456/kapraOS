import { useCallback, useEffect, useRef, useState } from 'react';

export const PAGE_SIZE = 100;

/**
 * Loads a server list page by page. `load` must be memoised: a new function
 * means new filters, so the list starts again from the first page.
 */
export function usePagedList<T>(load: (limit: number, offset: number) => Promise<T[]>) {
  const [items, setItems] = useState<T[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  const reload = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    setLoadingMore(false);
    try {
      const page = await load(PAGE_SIZE, 0);
      if (id !== request.current) return; // newer filters are already loading
      setItems(page);
      setHasMore(page.length === PAGE_SIZE);
      setError(null);
    } catch (err) {
      if (id !== request.current) return;
      setItems([]);
      setHasMore(false);
      setError(err instanceof Error ? err.message : 'Failed to load the list');
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const loadMore = async () => {
    const id = ++request.current;
    setLoadingMore(true);
    try {
      const page = await load(PAGE_SIZE, items.length);
      if (id !== request.current) return;
      setItems((prev) => [...prev, ...page]);
      setHasMore(page.length === PAGE_SIZE);
      setError(null);
    } catch (err) {
      if (id === request.current) {
        setError(err instanceof Error ? err.message : 'Failed to load more');
      }
    } finally {
      if (id === request.current) setLoadingMore(false);
    }
  };

  return { items, hasMore, loading, loadingMore, error, reload, loadMore };
}

/** `value`, but only after it has stopped changing for `delay` ms. */
export function useDebounced<T>(value: T, delay = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}
