import { createBrowserClient as createClient } from "@ops-upgrade/auth-core";
import { encryptField, decryptField } from "@/lib/crypto";
import { fetchAllPaged, fetchPaged } from "@/api/common/fetchAllPaged";
import type { Education, EducationPlaintext } from "@/types/education";

/** AAD feature id — the table name. Bound into every encrypted payload. */
const FEATURE = "educations";

const SELECT_COLUMNS = "id, user_id, iv, data, created_at";

interface EducationRow {
  id: string;
  user_id: string;
  iv: string;
  data: string;
  created_at: string;
}

async function hydrateEducations(rows: EducationRow[]): Promise<Education[]> {
  return Promise.all(
    rows.map(async (row) => {
      const plaintext = await decryptField(row.user_id, row.iv, row.data, FEATURE, row.id);
      const raw = JSON.parse(plaintext);
      const parsed: EducationPlaintext = {
        document_ids: [],
        ...raw,
      };
      return { id: row.id, created_at: row.created_at, ...parsed };
    })
  );
}

/**
 * Fetch all educations for a user, decrypt each row, and return hydrated Education[].
 * Pages through the table so no single request hits the 1,000-row cap.
 */
export async function fetchEducations(userId: string): Promise<Education[]> {
  const supabase = createClient();
  let rows: EducationRow[];
  try {
    rows = await fetchAllPaged<EducationRow>(supabase, "educations", userId, SELECT_COLUMNS);
  } catch {
    throw new Error("Failed to fetch educations.");
  }
  if (rows.length === 0) return [];

  return hydrateEducations(rows);
}

/**
 * Fetch one page of educations (for incremental "Load more" list views).
 * `from` is the 0-based offset of the first row; returns whether more rows
 * remain after this page.
 */
export async function fetchEducationsPage(
  userId: string,
  from: number,
  pageSize: number
): Promise<{ rows: Education[]; hasMore: boolean }> {
  const supabase = createClient();
  try {
    const page = await fetchPaged<EducationRow>(supabase, "educations", userId, SELECT_COLUMNS, {
      from,
      pageSize,
    });
    return { rows: await hydrateEducations(page.rows), hasMore: page.hasMore };
  } catch {
    throw new Error("Failed to fetch educations.");
  }
}

/**
 * Create a new education. Encrypts the plaintext blob before inserting.
 */
export async function createEducation(
  userId: string,
  plaintext: EducationPlaintext
): Promise<Education> {
  const supabase = createClient();
  const id = crypto.randomUUID();
  const encrypted = await encryptField(userId, JSON.stringify(plaintext), FEATURE, id);

  const { data, error } = await supabase
    .from("educations")
    .insert({
      id,
      user_id: userId,
      iv: encrypted.iv,
      data: encrypted.ciphertext,
    })
    .select("id, created_at")
    .single();

  if (error) throw new Error("Failed to create education.");

  return { id: data.id, created_at: data.created_at, ...plaintext };
}

/**
 * Update an existing education. Re-encrypts the full blob with a new IV.
 */
export async function updateEducation(
  userId: string,
  educationId: string,
  plaintext: EducationPlaintext
): Promise<Education> {
  const supabase = createClient();
  const encrypted = await encryptField(
    userId,
    JSON.stringify(plaintext),
    FEATURE,
    educationId
  );

  const { data, error } = await supabase
    .from("educations")
    .update({ iv: encrypted.iv, data: encrypted.ciphertext })
    .eq("id", educationId)
    .select("id, created_at")
    .single();

  if (error) throw new Error("Failed to update education.");

  return { id: data.id, created_at: data.created_at, ...plaintext };
}

/**
 * Permanently delete an education by ID.
 *
 * NOTE: Callers are responsible for cleaning up any associated document files
 * in R2 storage (see deleteFile). This function only removes the
 * database row — storage cleanup happens at the UI layer in EducationView.
 */
export async function deleteEducation(educationId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("educations").delete().eq("id", educationId);

  if (error) throw new Error("Failed to delete education.");
}
