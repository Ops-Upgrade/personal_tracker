import { createBrowserClient as createClient } from "@ops-upgrade/auth-core";
import { encryptField, decryptField } from "@/lib/crypto";
import { fetchAllPaged, fetchPaged } from "@/api/common/fetchAllPaged";
import type { Expense, ExpensePlaintext } from "@/types/expense";

/** AAD feature id — the table name. Bound into every encrypted payload. */
const FEATURE = "expenses";

const SELECT_COLUMNS = "id, user_id, iv, data, created_at";

interface ExpenseRow {
  id: string;
  user_id: string;
  iv: string;
  data: string;
  created_at: string;
}

async function hydrateExpenses(rows: ExpenseRow[]): Promise<Expense[]> {
  return Promise.all(
    rows.map(async (row) => {
      const plaintext = await decryptField(row.user_id, row.iv, row.data, FEATURE, row.id);
      const raw = JSON.parse(plaintext);
      const parsed: ExpensePlaintext = {
        document_ids: [],
        ...raw,
      };
      return { id: row.id, created_at: row.created_at, ...parsed };
    })
  );
}

/**
 * Fetch all expenses for a user, decrypt each row, and return hydrated Expense[].
 * Pages through the table so no single request hits the 1,000-row cap.
 */
export async function fetchExpenses(userId: string): Promise<Expense[]> {
  const supabase = createClient();
  let rows: ExpenseRow[];
  try {
    rows = await fetchAllPaged<ExpenseRow>(supabase, "expenses", userId, SELECT_COLUMNS);
  } catch {
    throw new Error("Failed to fetch expenses.");
  }
  if (rows.length === 0) return [];

  return hydrateExpenses(rows);
}

/**
 * Fetch one page of expenses (for incremental "Load more" list views).
 * `from` is the 0-based offset of the first row; returns whether more rows
 * remain after this page.
 */
export async function fetchExpensesPage(
  userId: string,
  from: number,
  pageSize: number
): Promise<{ rows: Expense[]; hasMore: boolean }> {
  const supabase = createClient();
  try {
    const page = await fetchPaged<ExpenseRow>(supabase, "expenses", userId, SELECT_COLUMNS, {
      from,
      pageSize,
    });
    return { rows: await hydrateExpenses(page.rows), hasMore: page.hasMore };
  } catch {
    throw new Error("Failed to fetch expenses.");
  }
}

/**
 * Create a new expense. Encrypts the plaintext blob before inserting.
 */
export async function createExpense(
  userId: string,
  plaintext: ExpensePlaintext
): Promise<Expense> {
  const supabase = createClient();
  const id = crypto.randomUUID();
  const encrypted = await encryptField(userId, JSON.stringify(plaintext), FEATURE, id);

  const { data, error } = await supabase
    .from("expenses")
    .insert({
      id,
      user_id: userId,
      iv: encrypted.iv,
      data: encrypted.ciphertext,
    })
    .select("id, created_at")
    .single();

  if (error) throw new Error("Failed to create expense.");

  return { id: data.id, created_at: data.created_at, ...plaintext };
}

/**
 * Update an existing expense. Re-encrypts the full blob with a new IV.
 */
export async function updateExpense(
  userId: string,
  expenseId: string,
  plaintext: ExpensePlaintext
): Promise<Expense> {
  const supabase = createClient();
  const encrypted = await encryptField(
    userId,
    JSON.stringify(plaintext),
    FEATURE,
    expenseId
  );

  const { data, error } = await supabase
    .from("expenses")
    .update({ iv: encrypted.iv, data: encrypted.ciphertext })
    .eq("id", expenseId)
    .select("id, created_at")
    .single();

  if (error) throw new Error("Failed to update expense.");

  return { id: data.id, created_at: data.created_at, ...plaintext };
}

/**
 * Permanently delete an expense by ID.
 *
 * NOTE: Callers are responsible for cleaning up any associated document files
 * in R2 storage. This function only removes the
 * database row — storage cleanup happens at the UI layer in ExpenseView.
 */
export async function deleteExpense(expenseId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("expenses").delete().eq("id", expenseId);

  if (error) throw new Error("Failed to delete expense.");
}
