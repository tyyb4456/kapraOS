import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { PAGE_SIZE, usePagedList } from '../usePagedList.ts';

const rows = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);

describe('usePagedList', () => {
  it('appends older rows and stops on a short page', async () => {
    const load = vi.fn(async (_limit: number, offset: number) =>
      offset === 0 ? rows(0, PAGE_SIZE) : rows(offset, 3),
    );
    const { result } = renderHook(() => usePagedList(load));
    await waitFor(() => expect(result.current.hasMore).toBe(true));

    await act(() => result.current.loadMore());
    expect(load).toHaveBeenLastCalledWith(PAGE_SIZE, PAGE_SIZE);
    expect(result.current.items).toEqual(rows(0, PAGE_SIZE + 3));
    expect(result.current.hasMore).toBe(false);
  });

  it('ignores a slow answer for filters that have since changed', async () => {
    let finishOld: (page: number[]) => void = () => undefined;
    const old = () => new Promise<number[]>((resolve) => { finishOld = resolve; });
    const current = async () => [2];
    const { result, rerender } = renderHook(({ load }) => usePagedList(load), {
      initialProps: { load: old as () => Promise<number[]> },
    });
    rerender({ load: current });
    await waitFor(() => expect(result.current.items).toEqual([2]));
    await act(async () => finishOld([1]));
    expect(result.current.items).toEqual([2]);
  });
});
