// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { fetchAllPaged, fetchPaged } from "@/api/common/fetchAllPaged";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Tier 1 — the bounded pagination helper (D1-1).
 *
 * Pins the two invariants that keep the 1,000-row silent-truncation bug
 * fixed: every fetch goes through fixed-size `.range()` pages ordered by
 * (created_at, id), and the loop stops only on a short page. The Supabase
 * client is a fake in-memory postgREST that slices by the last range and
 * reports an exact count, so page boundaries, hasMore, and the ascending/
 * descending order flags are all under test.
 */

interface Row {
  id: string;
  user_id: string;
  iv: string;
  data: string;
  created_at: string;
}

function makeRow(id: string, createdAt: number): Row {
  return {
    id,
    user_id: "u1",
    iv: "iv",
    data: "data",
    created_at: new Date(createdAt).toISOString(),
  };
}

const SENTINEL_DB_ERROR = { message: "SENTINEL_RAW_DB_DETAIL", code: "XX000" };

function makeSupabaseMock(dataset: Row[], error?: { message: string; code: string }) {
  const calls = {
    ranges: [] as Array<[number, number]>,
    orderColumns: [] as string[],
    orderAscending: [] as boolean[],
    eqFilters: [] as Array<[string, unknown]>,
  };

  const builder: Record<string, unknown> = {};
  builder.from = vi.fn(() => builder);
  builder.select = vi.fn(() => builder);
  builder.eq = vi.fn((column: string, value: unknown) => {
    calls.eqFilters.push([column, value]);
    return builder;
  });
  builder.order = vi.fn((column: string, opts: { ascending?: boolean }) => {
    calls.orderColumns.push(column);
    calls.orderAscending.push(opts?.ascending !== false);
    return builder;
  });
  builder.range = vi.fn((from: number, to: number) => {
    calls.ranges.push([from, to]);
    return builder;
  });
  builder.then = (resolve: (v: unknown) => void) =>
    Promise.resolve(
      error
        ? { data: null, error, count: null }
        : {
            data: dataset.slice(calls.ranges[calls.ranges.length - 1][0], calls.ranges[calls.ranges.length - 1][1] + 1),
            error: null,
            count: dataset.length,
          },
    ).then(resolve);

  return { client: builder as unknown as SupabaseClient, calls };
}

const DATASET = Array.from({ length: 12 }, (_, i) => makeRow(`id-${i}`, 1000 + i));

describe("fetchAllPaged", () => {
  it("returns every row across multiple bounded pages", async () => {
    const { client, calls } = makeSupabaseMock(DATASET);

    const rows = await fetchAllPaged<Row>(client, "tasks", "u1", "*", { pageSize: 5 });

    expect(rows).toHaveLength(12);
    expect(rows.map((r) => r.id)).toEqual(DATASET.map((r) => r.id));
    // 12 rows at 5 per page → ranges 0–4, 5–9, 10–14 (last page short)
    expect(calls.ranges).toEqual([
      [0, 4],
      [5, 9],
      [10, 14],
    ]);
  });

  it("stops on a short page without an extra request", async () => {
    const { client, calls } = makeSupabaseMock(DATASET);

    await fetchAllPaged<Row>(client, "tasks", "u1", "*", { pageSize: 20 });

    // 12 rows < 20 → exactly one page, then stop
    expect(calls.ranges).toEqual([[0, 19]]);
  });

  it("orders by (created_at, id) deterministically", async () => {
    const { client, calls } = makeSupabaseMock(DATASET);

    await fetchAllPaged<Row>(client, "tasks", "u1", "*", { pageSize: 5 });

    // Every page re-applies the order chain — the first page pins it.
    expect(calls.orderColumns.slice(0, 2)).toEqual(["created_at", "id"]);
    expect(calls.orderAscending.slice(0, 2)).toEqual([true, true]);
  });

  it("honors the descending flag for both order keys", async () => {
    const { client, calls } = makeSupabaseMock(DATASET);

    await fetchAllPaged<Row>(client, "vault_entries", "u1", "*", {
      pageSize: 5,
      ascending: false,
    });

    expect(calls.orderColumns.slice(0, 2)).toEqual(["created_at", "id"]);
    expect(calls.orderAscending.slice(0, 2)).toEqual([false, false]);
  });

  it("returns an empty array for an empty table", async () => {
    const { client } = makeSupabaseMock([]);

    const rows = await fetchAllPaged<Row>(client, "tasks", "u1", "*");

    expect(rows).toEqual([]);
  });

  it("propagates the raw supabase error (modules wrap it opaquely)", async () => {
    const { client } = makeSupabaseMock([], SENTINEL_DB_ERROR);

    await expect(fetchAllPaged<Row>(client, "tasks", "u1", "*")).rejects.toMatchObject({
      message: SENTINEL_DB_ERROR.message,
    });
  });
});

describe("fetchPaged (Load more building block)", () => {
  it("returns one page plus the exact total and hasMore", async () => {
    const { client, calls } = makeSupabaseMock(DATASET);

    const page = await fetchPaged<Row>(client, "tasks", "u1", "*", { from: 0, pageSize: 5 });

    expect(page.rows).toHaveLength(5);
    expect(page.total).toBe(12);
    expect(page.hasMore).toBe(true);
    expect(calls.ranges).toEqual([[0, 4]]);
  });

  it("reports hasMore=false on the last (short) page", async () => {
    const { client } = makeSupabaseMock(DATASET);

    const page = await fetchPaged<Row>(client, "tasks", "u1", "*", { from: 10, pageSize: 5 });

    expect(page.rows).toHaveLength(2);
    expect(page.hasMore).toBe(false);
  });

  it("applies extra equality filters alongside the base user filter", async () => {
    const { client, calls } = makeSupabaseMock(DATASET);

    await fetchPaged<Row>(client, "vault_entries", "u1", "*", {
      pageSize: 5,
      extraEqFilters: [["section", "passwords"]],
    });

    expect(calls.eqFilters).toContainEqual(["user_id", "u1"]);
    expect(calls.eqFilters).toContainEqual(["section", "passwords"]);
  });
});
