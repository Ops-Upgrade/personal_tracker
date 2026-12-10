/**
 * Local search index core (D2-3) — IndexedDB-backed, zero-knowledge-safe.
 *
 * The index stores ONLY client-side plaintext haystacks (lowercased
 * searchable fields per row). The server never sees them, so the app's
 * zero-knowledge guarantee is untouched; the whole index lives beside the
 * DEK store in this browser.
 *
 * Freshness model:
 * - Eager pages (full row set already decrypted in memory) refresh the
 *   index from their rows before querying — free, always fresh.
 * - Paged pages probe a cheap server watermark (exact row count + newest
 *   created_at) and rebuild only on mismatch. KNOWN GAP: a cross-device
 *   UPDATE that changes neither the count nor the newest created_at is not
 *   detected (no updated_at column exists; D2-6 keeps this noted). Local
 *   writes on the paged path maintain the index incrementally via
 *   putSearchDocs/deleteSearchDocs, and a watermark mismatch always
 *   rebuilds, so the gap is limited to cross-device row edits — vanishingly
 *   rare in a single-user personal tracker.
 */

import {
  getSearchDb,
  runInTransaction,
  META_STORE,
  type SearchStoreName,
} from "./searchDb";

export type { SearchStoreName } from "./searchDb";

export interface SearchDoc {
  id: string;
  userId: string;
  /** Lowercased, HTML-stripped concatenation of the row's searchable fields. */
  haystack: string;
}

export interface SearchWatermark {
  count: number;
  latestCreatedAt: string;
}

/** Search store → live database table (probe/rebuild fetches use this). */
export const SEARCH_DB_TABLES: Record<SearchStoreName, string> = {
  tasks: "tasks",
  notes: "notes",
  expenses: "expenses",
  educations: "educations",
  records: "medical_records",
};

/** Hard cap on query results — also keeps the by-id fetch within URL limits. */
export const MAX_SEARCH_RESULTS = 100;

const metaKey = (table: SearchStoreName, userId: string) => `${table}:${userId}`;

// ── Pure helpers (unit-testable without IndexedDB) ──

/** Watermark of a row set: exact count + newest created_at (ISO strings sort lexicographically). */
export function computeWatermark(rows: Array<{ created_at: string }>): SearchWatermark {
  let latestCreatedAt = "";
  for (const row of rows) {
    if (row.created_at > latestCreatedAt) latestCreatedAt = row.created_at;
  }
  return { count: rows.length, latestCreatedAt };
}

/** Split a query into lowercase search terms. */
export function tokenizeQuery(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter((term) => term.length > 0);
}

/**
 * Score a haystack against the terms. Returns null when ANY term is missing
 * (every term must match). Lower is better: earlier matches rank first, with
 * a bonus for word-boundary/starts-with hits so "net" prefers "Netflix"
 * over "cabinet".
 */
export function rankSearchDoc(haystack: string, terms: string[]): number | null {
  let score = 0;
  for (const term of terms) {
    const index = haystack.indexOf(term);
    if (index === -1) return null;
    const previous = haystack[index - 1];
    const atWordStart =
      index === 0 || !previous || /[\s\p{P}\p{S}]/u.test(previous);
    score += index + (atWordStart ? -100 : 0);
  }
  return score;
}

// ── Store operations ──

/** Put (insert or replace) docs into a search store. */
export async function putSearchDocs(
  table: SearchStoreName,
  docs: SearchDoc[],
): Promise<void> {
  if (docs.length === 0) return;
  await runInTransaction([table], "readwrite", (tx) => {
    const store = tx.objectStore(table);
    for (const doc of docs) store.put(doc);
  });
}

/** Delete docs by row id (idempotent). */
export async function deleteSearchDocs(
  table: SearchStoreName,
  ids: string[],
): Promise<void> {
  if (ids.length === 0) return;
  await runInTransaction([table], "readwrite", (tx) => {
    const store = tx.objectStore(table);
    for (const id of ids) store.delete(id);
  });
}

/** Delete every doc one user owns in a store (cursor walk — userId is not the key). */
export async function clearUserSearchDocs(
  table: SearchStoreName,
  userId: string,
): Promise<void> {
  const db = await getSearchDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(table, "readwrite");
    const store = tx.objectStore(table);
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if ((cursor.value as SearchDoc).userId === userId) cursor.delete();
      cursor.continue();
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** List every doc one user owns in a store. */
export async function listUserSearchDocs(
  table: SearchStoreName,
  userId: string,
): Promise<SearchDoc[]> {
  const db = await getSearchDb();
  return new Promise((resolve, reject) => {
    const docs: SearchDoc[] = [];
    const tx = db.transaction(table, "readonly");
    const request = tx.objectStore(table).openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const doc = cursor.value as SearchDoc;
      if (doc.userId === userId) docs.push(doc);
      cursor.continue();
    };
    tx.oncomplete = () => resolve(docs);
    tx.onerror = () => reject(tx.error);
  });
}

// ── Watermarks ──

export async function getSearchWatermark(
  table: SearchStoreName,
  userId: string,
): Promise<SearchWatermark | null> {
  const db = await getSearchDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META_STORE, "readonly");
    const request = tx.objectStore(META_STORE).get(metaKey(table, userId));
    request.onsuccess = () => {
      const record = request.result as (SearchWatermark & { key: string }) | undefined;
      resolve(
        record
          ? { count: record.count, latestCreatedAt: record.latestCreatedAt }
          : null,
      );
    };
    request.onerror = () => reject(request.error);
  });
}

export async function setSearchWatermark(
  table: SearchStoreName,
  userId: string,
  watermark: SearchWatermark,
): Promise<void> {
  await runInTransaction([META_STORE], "readwrite", (tx) => {
    tx.objectStore(META_STORE).put({
      key: metaKey(table, userId),
      ...watermark,
      builtAt: Date.now(),
    });
  });
}

/**
 * Replace a user's entire search store for one table from an in-memory row
 * set. Order matters: clear docs → put docs → write watermark. Any
 * interruption leaves a stale watermark, which the freshness probe turns
 * into a rebuild on the next search — a torn index can never serve silently.
 */
export async function refreshSearchIndex<T extends { id: string; created_at: string }>(
  table: SearchStoreName,
  userId: string,
  rows: T[],
  getHaystack: (row: T) => string,
): Promise<void> {
  await clearUserSearchDocs(table, userId);
  await putSearchDocs(
    table,
    rows.map((row) => ({ id: row.id, userId, haystack: getHaystack(row) })),
  );
  await setSearchWatermark(table, userId, computeWatermark(rows));
}

/**
 * Query the index for one user, ranked best-first, capped at
 * MAX_SEARCH_RESULTS. Returns row ids in display order.
 */
export async function querySearchIndex(
  table: SearchStoreName,
  userId: string,
  query: string,
  limit: number = MAX_SEARCH_RESULTS,
): Promise<string[]> {
  const terms = tokenizeQuery(query);
  if (terms.length === 0) return [];

  const docs = await listUserSearchDocs(table, userId);
  const ranked: Array<{ id: string; score: number }> = [];
  for (const doc of docs) {
    const score = rankSearchDoc(doc.haystack, terms);
    if (score !== null) ranked.push({ id: doc.id, score });
  }
  ranked.sort((a, b) => a.score - b.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return ranked.slice(0, limit).map((entry) => entry.id);
}
