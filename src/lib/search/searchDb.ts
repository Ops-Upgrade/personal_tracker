/**
 * IndexedDB backing store for the local search index (D2-3).
 *
 * The index is CLIENT-ONLY: plaintext searchable fields live exclusively in
 * this browser's IndexedDB, so the server keeps its zero-knowledge
 * guarantee. The vault (password/bank records) is deliberately NOT among
 * the indexed stores — secrets never reach any persistent store, in-memory
 * filtering only (see GenericRecordStore).
 *
 * One object store per indexed feature table (keyed by row id) plus a
 * `meta` store holding per-(table, user) freshness watermarks.
 */

export const DB_NAME = "personal-tracker-search";
export const DB_VERSION = 1;

export const SEARCH_STORES = [
  "tasks",
  "notes",
  "expenses",
  "educations",
  "records",
] as const;

export type SearchStoreName = (typeof SEARCH_STORES)[number];

export const META_STORE = "meta";

let dbPromise: Promise<IDBDatabase> | null = null;

function openSearchDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      for (const store of SEARCH_STORES) {
        if (!db.objectStoreNames.contains(store)) {
          db.createObjectStore(store, { keyPath: "id" });
        }
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: "key" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });
  return dbPromise;
}

/**
 * The connection is held open for the session (unlike the DEK store, which
 * closes per operation — search traffic is frequent enough that reopening
 * would dominate query cost).
 */
export function getSearchDb(): Promise<IDBDatabase> {
  return openSearchDb();
}

/** Run an async operation inside a readwrite transaction; resolves on commit. */
export async function runInTransaction(
  stores: string[],
  mode: IDBTransactionMode,
  fn: (tx: IDBTransaction) => void,
): Promise<void> {
  const db = await getSearchDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    fn(tx);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("Transaction aborted."));
  });
}

/** Delete the whole search database (tests + an explicit "wipe" escape hatch). */
export async function deleteSearchDb(): Promise<void> {
  // Close the held connection first — a delete blocked by our own open
  // connection would silently no-op and the next open would return stale data.
  if (dbPromise) {
    try {
      (await dbPromise).close();
    } catch {
      // never opened successfully; nothing to close
    }
    dbPromise = null;
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve(); // someone else still holds it; give up quietly
  });
}
