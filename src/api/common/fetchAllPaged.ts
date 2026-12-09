import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Bounded, ordered pagination for user-scoped tables.
 *
 * Supabase caps every response at 1,000 rows and silently drops the rest
 * (HTTP 200, error: null) — a single "fetch all my rows" request is a
 * truncation bug. These helpers page through the table in fixed-size ranges
 * ordered by (created_at, id). The order MUST stay explicit + unique:
 * without it PostgREST falls back to unstable ctid order and pages can
 * repeat or skip rows.
 */

export interface PagedRows<T> {
  /** Rows in this page. */
  rows: T[];
  /** Exact total rows matching the filter, or null when the server sent no count. */
  total: number | null;
  /** True while `rows` covers fewer than `total` rows. */
  hasMore: boolean;
}

export interface FetchPagedOptions {
  /** Rows per page. Default 500. */
  pageSize?: number;
  /** 0-based index of the first row to return. */
  from?: number;
  /** Sort direction for the (created_at, id) order. Default ascending. */
  ascending?: boolean;
  /**
   * Extra equality filters applied to the query (e.g. `["section", section]`).
   * The base user_id filter always applies.
   */
  extraEqFilters?: Array<[column: string, value: unknown]>;
}

interface RowLike {
  id: string;
}

function buildQuery(
  supabase: SupabaseClient,
  table: string,
  userId: string,
  columns: string,
  options: FetchPagedOptions,
) {
  const ascending = options.ascending !== false;
  let query = supabase
    .from(table)
    .select(columns, { count: "exact" })
    .eq("user_id", userId)
    .order("created_at", { ascending })
    .order("id", { ascending });
  for (const [column, value] of options.extraEqFilters ?? []) {
    query = query.eq(column, value);
  }
  return query;
}

/**
 * Fetch ONE bounded page (with the exact matching row count).
 * The building block for incremental "Load more" UIs.
 */
export async function fetchPaged<T extends RowLike>(
  supabase: SupabaseClient,
  table: string,
  userId: string,
  columns: string,
  options: FetchPagedOptions = {},
): Promise<PagedRows<T>> {
  const pageSize = options.pageSize ?? 500;
  const from = options.from ?? 0;
  const query = buildQuery(supabase, table, userId, columns, options);

  const { data, error, count } = await query.range(from, from + pageSize - 1);
  if (error) throw error;

  const rows = (data ?? []) as unknown as T[];
  const total = typeof count === "number" ? count : null;
  // Short-page fallback when no count came back: a full page may have more
  // rows after it, a short page is the last one.
  const hasMore =
    total !== null ? from + rows.length < total : rows.length === pageSize;

  return { rows, total, hasMore };
}

/**
 * Fetch EVERY row of a user-scoped table in bounded pages.
 * Loop stops on the first short page — the whole table is covered without
 * ever letting a single request hit the 1,000-row cap.
 */
export async function fetchAllPaged<T extends RowLike>(
  supabase: SupabaseClient,
  table: string,
  userId: string,
  columns: string,
  options: FetchPagedOptions = {},
): Promise<T[]> {
  const pageSize = options.pageSize ?? 500;
  const rows: T[] = [];
  let from = options.from ?? 0;
  for (;;) {
    const page = await fetchPaged<T>(supabase, table, userId, columns, {
      ...options,
      from,
      pageSize,
    });
    rows.push(...page.rows);
    if (!page.hasMore) break;
    from += pageSize;
  }
  return rows;
}
