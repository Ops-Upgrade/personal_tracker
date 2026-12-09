import { createBrowserClient as createClient } from "@ops-upgrade/auth-core";
import { encryptField, decryptField } from "@/lib/crypto";
import { fetchAllPaged, fetchPaged } from "@/api/common/fetchAllPaged";
import type { Task, TaskPlaintext } from "@/types/taskmanager";

/** AAD feature id — the table name. Bound into every encrypted payload. */
const FEATURE = "tasks";

const SELECT_COLUMNS = "id, user_id, iv, data, created_at";

interface TaskRow {
  id: string;
  user_id: string;
  iv: string;
  data: string;
  created_at: string;
}

async function hydrateTasks(rows: TaskRow[]): Promise<Task[]> {
  return Promise.all(
    rows.map(async (row) => {
      const plaintext = await decryptField(row.user_id, row.iv, row.data, FEATURE, row.id);
      const parsed: TaskPlaintext = JSON.parse(plaintext);
      return { id: row.id, created_at: row.created_at, ...parsed };
    })
  );
}

/**
 * Fetch all tasks for a user, decrypt each row, and return hydrated Task[].
 * Pages through the table so no single request hits the 1,000-row cap.
 */
export async function fetchTasks(userId: string): Promise<Task[]> {
  const supabase = createClient();
  let rows: TaskRow[];
  try {
    rows = await fetchAllPaged<TaskRow>(supabase, "tasks", userId, SELECT_COLUMNS);
  } catch {
    throw new Error(`Failed to fetch tasks.`);
  }
  if (rows.length === 0) return [];

  return hydrateTasks(rows);
}

/**
 * Fetch one page of tasks (for incremental "Load more" list views).
 * `from` is the 0-based offset of the first row; returns whether more rows
 * remain after this page.
 */
export async function fetchTasksPage(
  userId: string,
  from: number,
  pageSize: number
): Promise<{ rows: Task[]; hasMore: boolean }> {
  const supabase = createClient();
  try {
    const page = await fetchPaged<TaskRow>(supabase, "tasks", userId, SELECT_COLUMNS, {
      from,
      pageSize,
    });
    return { rows: await hydrateTasks(page.rows), hasMore: page.hasMore };
  } catch {
    throw new Error(`Failed to fetch tasks.`);
  }
}

/**
 * Create a new task. Encrypts the plaintext blob before inserting.
 */
export async function createTask(
  userId: string,
  plaintext: TaskPlaintext
): Promise<Task> {
  const supabase = createClient();
  const id = crypto.randomUUID();
  const encrypted = await encryptField(userId, JSON.stringify(plaintext), FEATURE, id);

  const { data, error } = await supabase
    .from("tasks")
    .insert({
      id,
      user_id: userId,
      iv: encrypted.iv,
      data: encrypted.ciphertext,
    })
    .select("id, created_at")
    .single();

  if (error) throw new Error(`Failed to create task.`);

  return { id: data.id, created_at: data.created_at, ...plaintext };
}

/**
 * Update an existing task. Re-encrypts the full blob with a new IV.
 */
export async function updateTask(
  userId: string,
  taskId: string,
  plaintext: TaskPlaintext
): Promise<Task> {
  const supabase = createClient();
  const encrypted = await encryptField(
    userId,
    JSON.stringify(plaintext),
    FEATURE,
    taskId
  );

  const { data, error } = await supabase
    .from("tasks")
    .update({ iv: encrypted.iv, data: encrypted.ciphertext })
    .eq("id", taskId)
    .select("id, created_at")
    .single();

  if (error) throw new Error(`Failed to update task.`);

  return { id: data.id, created_at: data.created_at, ...plaintext };
}

/**
 * Permanently delete a task by ID.
 */
export async function deleteTask(taskId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("tasks").delete().eq("id", taskId);

  if (error) throw new Error(`Failed to delete task.`);
}
