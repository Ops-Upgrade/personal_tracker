"use client";

import { useEffect, useRef, useState } from "react";
import {
  getSearchWatermark,
  querySearchIndex,
  refreshSearchIndex,
  SEARCH_DB_TABLES,
  type SearchStoreName,
} from "@/lib/search/searchIndex";
import { fetchTableWatermark } from "@/api/common/tableWatermark";
import { logError } from "@/lib/logger";

/**
 * Index-backed search for feature list pages (D2-3).
 *
 * Two modes:
 * - EAGER (pass `items`): the page already holds the full decrypted row set,
 *   so the index is rebuilt from it on EVERY query (no extra network, and
 *   always current — the rows are the device's source of truth, refetched
 *   after every local edit), and ranked ids map straight back to items.
 * - PAGED (pass `fetchAll` + `fetchByIds`): the page holds only loaded pages.
 *   A cheap watermark probe decides whether the index is fresh; on mismatch
 *   the index is rebuilt from a full fetch, then matching ids are hydrated
 *   by id — search reaches rows the user never loaded.
 *
 * Queries are debounced and out-of-order results are discarded. Failures
 * fail soft (empty results + structured error log) — search never breaks
 * the page.
 */
export interface UseIndexedSearchOptions<T extends { id: string; created_at: string }> {
  /** Which search store (and feature table) to query. */
  table: SearchStoreName;
  userId: string | null;
  /** Builds the searchable haystack for one row (see lib/search/haystacks). */
  getHaystack: (item: T) => string;
  /** Eager mode: the full in-memory row set. */
  items?: T[];
  /** Paged mode: hydrate search-result ids into full rows. */
  fetchByIds?: (ids: string[]) => Promise<T[]>;
  /** Paged mode: full refresh source used when the watermark probe mismatches. */
  fetchAll?: () => Promise<T[]>;
  /** Query debounce in ms. Default 150. */
  debounceMs?: number;
}

export interface IndexedSearchState<T> {
  query: string;
  setQuery: (query: string) => void;
  /** Ranked matching rows (empty while not searching). */
  results: T[];
  /** True when a non-empty query is active. */
  isSearching: boolean;
  /** True while the index is being rebuilt behind a query. */
  isIndexing: boolean;
}

export function useIndexedSearch<T extends { id: string; created_at: string }>({
  table,
  userId,
  getHaystack,
  items,
  fetchByIds,
  fetchAll,
  debounceMs = 150,
}: UseIndexedSearchOptions<T>): IndexedSearchState<T> {
  const [query, setQuery] = useState("");
  // Results are stored together with the query that produced them so the
  // returned state can be DERIVED (empty while idle/stale) instead of
  // set synchronously in the effect body.
  const [searchState, setSearchState] = useState<{ query: string; results: T[] }>({
    query: "",
    results: [],
  });
  const [isIndexing, setIsIndexing] = useState(false);
  const sequenceRef = useRef(0);

  const trimmedQuery = query.trim();
  const isSearching = !!userId && trimmedQuery.length > 0;
  const isCurrent = searchState.query === trimmedQuery;

  useEffect(() => {
    const sequence = ++sequenceRef.current;
    if (!userId || trimmedQuery.length === 0) {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      const commit = (rows: T[]) => {
        setSearchState({ query: trimmedQuery, results: rows });
      };
      try {
        if (items) {
          // Eager mode: the page's in-memory rows are the device's source
          // of truth (they are refetched after every local edit), so the
          // index is rebuilt from them on every query — no watermark skip.
          // A skip is NOT safe here: the watermark only carries (count,
          // newest created_at), and an EDIT of an existing row changes
          // neither, so a skipped refresh would keep serving the pre-edit
          // haystack indefinitely (stale search results across reloads).
          // Unlike records.ts, the eager APIs have no incremental index
          // hooks — rebuilding on query is what keeps them correct.
          // Cost is bounded by the eager set (a few thousand small docs).
          await refreshSearchIndex(table, userId, items, getHaystack);
          if (cancelled || sequenceRef.current !== sequence) return;
          const ids = await querySearchIndex(table, userId, trimmedQuery);
          if (cancelled || sequenceRef.current !== sequence) return;
          const byId = new Map(items.map((item) => [item.id, item]));
          commit(ids.map((id) => byId.get(id)).filter((r): r is T => !!r));
          return;
        }

        if (fetchAll && fetchByIds) {
          // Paged mode: probe freshness (2 server metadata values), rebuild
          // on mismatch, query, hydrate matches by id.
          setIsIndexing(true);
          const [watermark, probe] = await Promise.all([
            getSearchWatermark(table, userId),
            fetchTableWatermark(SEARCH_DB_TABLES[table], userId),
          ]);
          if (cancelled || sequenceRef.current !== sequence) return;
          const isFresh =
            watermark !== null &&
            watermark.count === probe.count &&
            watermark.latestCreatedAt === probe.latestCreatedAt;
          if (!isFresh) {
            const rows = await fetchAll();
            if (cancelled || sequenceRef.current !== sequence) return;
            await refreshSearchIndex(table, userId, rows, getHaystack);
          }
          if (cancelled || sequenceRef.current !== sequence) return;
          const ids = await querySearchIndex(table, userId, trimmedQuery);
          if (cancelled || sequenceRef.current !== sequence) return;
          const rows = await fetchByIds(ids);
          if (cancelled || sequenceRef.current !== sequence) return;
          const byId = new Map(rows.map((row) => [row.id, row]));
          commit(ids.map((id) => byId.get(id)).filter((r): r is T => !!r));
          return;
        }
      } catch (error) {
        if (cancelled || sequenceRef.current !== sequence) return;
        logError("search.query", error);
        commit([]);
      } finally {
        if (!cancelled && sequenceRef.current === sequence) setIsIndexing(false);
      }
    }, debounceMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmedQuery, userId, table, getHaystack, items, fetchByIds, fetchAll, debounceMs]);

  return {
    query,
    setQuery,
    results: isSearching && isCurrent ? searchState.results : [],
    isSearching,
    isIndexing: isSearching ? isIndexing : false,
  };
}
