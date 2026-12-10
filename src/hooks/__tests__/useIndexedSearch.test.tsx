// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useIndexedSearch } from "@/hooks/useIndexedSearch";
import {
  computeWatermark,
  listUserSearchDocs,
  refreshSearchIndex,
} from "@/lib/search/searchIndex";
import { deleteSearchDb } from "@/lib/search/searchDb";
import { fetchTableWatermark } from "@/api/common/tableWatermark";

vi.mock("@/api/common/tableWatermark", () => ({
  fetchTableWatermark: vi.fn(),
}));

const mockedProbe = vi.mocked(fetchTableWatermark);

interface Row {
  id: string;
  created_at: string;
  name: string;
}

const ROWS: Row[] = [
  { id: "a", created_at: "2026-01-01T00:00:00Z", name: "Alpha Clinic" },
  { id: "b", created_at: "2026-01-02T00:00:00Z", name: "Beta Cabinet" },
];

const getHaystack = (row: Row) => row.name.toLowerCase();

describe("useIndexedSearch", () => {
  beforeEach(async () => {
    await deleteSearchDb();
    mockedProbe.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("eager mode: refreshes the index from items and returns ranked matches", async () => {
    const { result } = renderHook(() =>
      useIndexedSearch({
        table: "records",
        userId: "u1",
        getHaystack,
        items: ROWS,
        debounceMs: 0,
      }),
    );

    act(() => result.current.setQuery("alpha"));
    await waitFor(() => expect(result.current.results.map((r) => r.id)).toEqual(["a"]));

    // No server probe is ever needed in eager mode.
    expect(mockedProbe).not.toHaveBeenCalled();

    // Clearing the query clears the results.
    act(() => result.current.setQuery(""));
    expect(result.current.results).toEqual([]);
    expect(result.current.isSearching).toBe(false);
  });

  it("eager mode: an edit with unchanged count/newest created_at is reflected in the next search", async () => {
    // Regression (reviewer finding, 2026-12-11): the watermark only carries
    // (count, newest created_at) — an EDIT changes neither, so a
    // watermark-gated refresh would keep serving the pre-edit haystack.
    const rowsV2 = [{ ...ROWS[0], name: "Renamed Clinic" }, ROWS[1]];
    expect(rowsV2.map((r) => r.created_at)).toEqual(ROWS.map((r) => r.created_at));

    const { result, rerender } = renderHook(
      ({ items }: { items: Row[] }) =>
        useIndexedSearch({
          table: "records",
          userId: "u1",
          getHaystack,
          items,
          debounceMs: 0,
        }),
      { initialProps: { items: ROWS } },
    );

    // First search builds the index from the original rows.
    act(() => result.current.setQuery("alpha"));
    await waitFor(() => expect(result.current.results.map((r) => r.id)).toEqual(["a"]));
    let docs = await listUserSearchDocs("records", "u1");
    expect(docs.find((d) => d.id === "a")?.haystack).toBe("alpha clinic");

    // Edit row "a" (same id, same created_at) and search for the NEW text.
    rerender({ items: rowsV2 });
    act(() => result.current.setQuery("renamed"));
    await waitFor(() => expect(result.current.results.map((r) => r.id)).toEqual(["a"]));

    // The stored haystack was replaced — the refresh ran despite the
    // unchanged watermark (querying happens after the refresh in the hook).
    docs = await listUserSearchDocs("records", "u1");
    expect(docs.find((d) => d.id === "a")?.haystack).toBe("renamed clinic");
  });

  it("paged mode: rebuilds on a stale watermark, then hydrates matches by id", async () => {
    const fetchAll = vi.fn(async () => ROWS);
    const fetchByIds = vi.fn(async (ids: string[]) => ROWS.filter((r) => ids.includes(r.id)));
    // Probe disagrees with the (missing) local watermark → rebuild.
    mockedProbe.mockResolvedValue({ count: 2, latestCreatedAt: ROWS[1].created_at });

    const { result } = renderHook(() =>
      useIndexedSearch({
        table: "records",
        userId: "u1",
        getHaystack,
        fetchAll,
        fetchByIds,
        debounceMs: 0,
      }),
    );

    act(() => result.current.setQuery("beta"));
    await waitFor(() => expect(result.current.results.map((r) => r.id)).toEqual(["b"]));

    expect(mockedProbe).toHaveBeenCalledWith("medical_records", "u1");
    expect(fetchAll).toHaveBeenCalledTimes(1);
    expect(fetchByIds).toHaveBeenCalledWith(["b"]);
  });

  it("paged mode: skips the full fetch when the watermark is fresh", async () => {
    // Pre-build the index so the local watermark matches the probe.
    await refreshSearchIndex("records", "u1", ROWS, getHaystack);
    const fetchAll = vi.fn(async () => ROWS);
    const fetchByIds = vi.fn(async (ids: string[]) => ROWS.filter((r) => ids.includes(r.id)));
    const watermark = computeWatermark(ROWS);
    mockedProbe.mockResolvedValue(watermark);

    const { result } = renderHook(() =>
      useIndexedSearch({
        table: "records",
        userId: "u1",
        getHaystack,
        fetchAll,
        fetchByIds,
        debounceMs: 0,
      }),
    );

    act(() => result.current.setQuery("alpha"));
    await waitFor(() => expect(result.current.results.map((r) => r.id)).toEqual(["a"]));

    expect(fetchAll).not.toHaveBeenCalled();
    expect(fetchByIds).toHaveBeenCalledWith(["a"]);
  });

  it("does nothing without a user or a query", async () => {
    const fetchAll = vi.fn();
    const { result } = renderHook(() =>
      useIndexedSearch({
        table: "records",
        userId: null,
        getHaystack,
        fetchAll,
        fetchByIds: vi.fn(),
        debounceMs: 0,
      }),
    );

    act(() => result.current.setQuery("alpha"));
    await waitFor(() => expect(result.current.isSearching).toBe(false));
    expect(fetchAll).not.toHaveBeenCalled();
    expect(result.current.results).toEqual([]);
  });
});
