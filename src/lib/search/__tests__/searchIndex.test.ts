import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  computeWatermark,
  deleteSearchDocs,
  putSearchDocs,
  querySearchIndex,
  rankSearchDoc,
  refreshSearchIndex,
  tokenizeQuery,
} from "@/lib/search/searchIndex";
import { deleteSearchDb } from "@/lib/search/searchDb";

interface Row {
  id: string;
  created_at: string;
  name: string;
}

const ROWS: Row[] = [
  { id: "a", created_at: "2026-01-01T00:00:00Z", name: "alpha clinic" },
  { id: "b", created_at: "2026-01-02T00:00:00Z", name: "beta cabinet" },
  { id: "c", created_at: "2026-01-03T00:00:00Z", name: "xalpha lab" },
];

const haystack = (row: Row) => row.name;

describe("search index store operations", () => {
  beforeEach(async () => {
    await deleteSearchDb();
  });

  it("refresh + query returns ranked matches (word-start beats contains)", async () => {
    await refreshSearchIndex("records", "u1", ROWS, haystack);

    const ids = await querySearchIndex("records", "u1", "alpha");
    expect(ids).toEqual(["a", "c"]); // "alpha clinic" starts with the term → first
  });

  it("requires every query term to match", async () => {
    await refreshSearchIndex("records", "u1", ROWS, haystack);

    // "alpha" matches a & c; "beta" matches only b → no row matches BOTH.
    expect(await querySearchIndex("records", "u1", "alpha beta")).toEqual([]);
  });

  it("scopes results to the querying user", async () => {
    await refreshSearchIndex("records", "u1", ROWS, haystack);
    // Row ids are UUIDs — a row belongs to exactly one user, so u2's copy
    // of the same-named row has its own id.
    const u2Row: Row = { ...ROWS[1], id: "b2" };
    await refreshSearchIndex("records", "u2", [u2Row], haystack);

    expect(await querySearchIndex("records", "u1", "beta")).toEqual(["b"]);
    expect(await querySearchIndex("records", "u2", "alpha")).toEqual([]);
    expect(await querySearchIndex("records", "u2", "beta")).toEqual(["b2"]);
  });

  it("deleteSearchDocs removes only the given rows", async () => {
    await refreshSearchIndex("records", "u1", ROWS, haystack);
    await deleteSearchDocs("records", ["a"]);

    expect(await querySearchIndex("records", "u1", "alpha")).toEqual(["c"]);
    expect(await querySearchIndex("records", "u1", "beta")).toEqual(["b"]);
  });

  it("putSearchDocs upserts (update keeps a stale row out of results)", async () => {
    await refreshSearchIndex("records", "u1", ROWS, haystack);
    await putSearchDocs("records", [
      { id: "a", userId: "u1", haystack: "renamed clinic" },
    ]);

    expect(await querySearchIndex("records", "u1", "alpha")).toEqual(["c"]);
    expect(await querySearchIndex("records", "u1", "renamed")).toEqual(["a"]);
  });
});

describe("search index pure helpers", () => {
  it("computeWatermark tracks count and the newest created_at", () => {
    expect(computeWatermark(ROWS)).toEqual({
      count: 3,
      latestCreatedAt: "2026-01-03T00:00:00Z",
    });
    expect(computeWatermark([])).toEqual({ count: 0, latestCreatedAt: "" });
  });

  it("tokenizeQuery lowercases and splits on whitespace", () => {
    expect(tokenizeQuery("  Alpha   Beta  ")).toEqual(["alpha", "beta"]);
    expect(tokenizeQuery("   ")).toEqual([]);
  });

  it("rankSearchDoc prefers word-boundary hits and rejects missing terms", () => {
    const terms = ["net"];
    const wordStart = rankSearchDoc("netflix account", terms);
    const contains = rankSearchDoc("cabinet key", terms);
    expect(wordStart).not.toBeNull();
    expect(contains).not.toBeNull();
    expect(wordStart!).toBeLessThan(contains!);

    expect(rankSearchDoc("unrelated", terms)).toBeNull();
  });
});
