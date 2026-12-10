"use client";

import { useCallback, useRef, useState } from "react";
import { useAuthBootstrap } from "@/lib/useAuthBootstrap";

export interface PagedFetchResult<T> {
  rows: T[];
  hasMore: boolean;
}

interface UsePagedListOptions<T> {
  /** Fetch one page starting at the 0-based `from` offset. */
  fetchPage: (
    userId: string,
    from: number,
    pageSize: number
  ) => Promise<PagedFetchResult<T>>;
  /** Rows per page (default 250). */
  pageSize?: number;
}

/**
 * List-view data hook with incremental "Load more" support (D1-1).
 *
 * The first page loads during auth bootstrap; loadMore() appends the next
 * page. refreshData() reloads from page 0 (used after edits/deletes so a
 * stale page window is never kept). Appended rows are deduplicated by id —
 * offset paging can drift when rows are written between page fetches, and a
 * shifted page must never render a row twice.
 */
export function usePagedList<T extends { id: string }>({
  fetchPage,
  pageSize = 250,
}: UsePagedListOptions<T>) {
  const [items, setItems] = useState<T[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const uidRef = useRef<string | null>(null);
  const loadedRef = useRef(0);

  const loadFirstPage = useCallback(
    async (uid: string) => {
      uidRef.current = uid;
      loadedRef.current = 0;
      const { rows, hasMore: more } = await fetchPage(uid, 0, pageSize);
      setItems(rows);
      setHasMore(more);
      loadedRef.current = rows.length;
    },
    [fetchPage, pageSize],
  );

  const loadMore = useCallback(async () => {
    const uid = uidRef.current;
    if (!uid || !hasMore || loadingMore) return;
    setLoadingMore(true);
    try {
      const { rows, hasMore: more } = await fetchPage(uid, loadedRef.current, pageSize);
      setItems((prev) => {
        const known = new Set(prev.map((item) => item.id));
        return [...prev, ...rows.filter((row) => !known.has(row.id))];
      });
      setHasMore(more);
      loadedRef.current += rows.length;
    } finally {
      setLoadingMore(false);
    }
  }, [fetchPage, pageSize, hasMore, loadingMore]);

  const { userId, nowYear, nowMonth, isLoading, error, refreshData } =
    useAuthBootstrap({ loadData: loadFirstPage });

  return {
    userId,
    nowYear,
    nowMonth,
    isLoading,
    error,
    refreshData,
    items,
    hasMore,
    loadingMore,
    loadMore,
  };
}
