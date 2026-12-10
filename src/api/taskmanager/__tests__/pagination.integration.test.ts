import { afterEach, describe, expect, it } from "vitest";
import { getTestSession } from "@/test/testSession";
import { createTask, fetchTasks } from "@/api/taskmanager/tasks";

/**
 * Tier 2 — the >1,000-row truncation regression (D1-1).
 *
 * The audit proved live that an unpaginated fetch returns exactly 1,000
 * rows and silently drops the rest (HTTP 200, error: null) — the server
 * cannot detect it, so the client must. This test seeds 1,050 tasks for
 * the dummy test user through the production create path, then asserts the
 * paginated fetch returns every seeded row. The shared integration setup
 * wipes media tables per test; this file wipes its own tasks rows the same
 * way (single RLS-scoped delete — the dummy user owns no production data).
 */

const SEED_COUNT = 1050; // must exceed the 1,000-row cap
const BATCH_SIZE = 30;

async function seedTasks(userId: string, count: number): Promise<string[]> {
  const ids: string[] = [];

  for (let start = 0; start < count; start += BATCH_SIZE) {
    const batch = Array.from(
      { length: Math.min(BATCH_SIZE, count - start) },
      (_, i) => i + start
    );
    const created = await Promise.all(
      batch.map((i) =>
        createTask(userId, {
          name: `Pagination probe ${i}`,
          priority: "low",
          due_date: null,
          mode: "offline",
          description: "",
          is_completed: false,
          completed_at: null,
          updated_at: new Date().toISOString(),
        })
      )
    );
    ids.push(...created.map((task) => task.id));
  }

  expect(ids).toHaveLength(count);
  return ids;
}

afterEach(async () => {
  const { client, userId } = await getTestSession();
  // RLS confines the delete to the dummy user's own rows; one request clears
  // every row this test seeded.
  const { error } = await client.from("tasks").delete().eq("user_id", userId);
  if (error) {
    throw new Error(`Pagination test wipe failed: ${error.message}`);
  }
});

describe("paginated fetches (D1-1 regression)", () => {
  it(
    "returns every row when a user has more than 1,000 tasks",
    async () => {
      const session = await getTestSession();
      const seededIds = await seedTasks(session.userId, SEED_COUNT);

      const fetched = await fetchTasks(session.userId);

      expect(fetched.length).toBe(SEED_COUNT);
      const fetchedIds = new Set(fetched.map((task) => task.id));
      for (const id of seededIds) {
        expect(fetchedIds.has(id), `task ${id} missing from the fetch`).toBe(
          true
        );
      }
    },
    120_000
  );
});
