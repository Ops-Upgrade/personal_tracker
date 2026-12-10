/**
 * Async control-flow helpers (D2-2 — media write batching).
 */

/**
 * Map an array through an async function behind a bounded concurrency pool.
 * Results preserve input order.
 *
 * Used to drain the media collection staging loops (per-title
 * create/update calls) through a semaphore instead of a serial N+1 chain —
 * the same fan-out pattern as `useNewSeasonChecks`. Items are independent
 * by construction there (each write touches a distinct row), so running up
 * to `limit` of them concurrently is safe and turns a big edit into
 * bounded parallel batches.
 *
 * Error semantics: the FIRST rejection rejects the returned promise
 * (remaining in-flight workers finish or fail silently) — callers surface
 * one error, matching the previous serial-loop behavior.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const workerCount = Math.min(Math.max(1, limit), items.length);
  const workers = Array.from({ length: workerCount }, async () => {
    for (;;) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      results[index] = await fn(items[index], index);
    }
  });

  await Promise.all(workers);
  return results;
}
