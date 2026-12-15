import { createBrowserClient as createClient } from "@ops-upgrade/auth-core";
import { encryptField, decryptField } from "@/lib/crypto";
import { fetchAllPaged, fetchPaged } from "@/api/common/fetchAllPaged";
import { putSearchDocs, deleteSearchDocs } from "@/lib/search/searchIndex";
import { medicalRecordHaystack } from "@/lib/search/haystacks";
import { logError } from "@/lib/logger";
import type { MedicalRecord, MedicalPlaintext } from "@/types/medical";

/** AAD feature id — the table name. Bound into every encrypted payload. */
const FEATURE = "medical_records";

const SELECT_COLUMNS = "id, user_id, iv, data, created_at";

interface MedicalRow {
  id: string;
  user_id: string;
  iv: string;
  data: string;
  created_at: string;
}

async function hydrateRecords(rows: MedicalRow[]): Promise<MedicalRecord[]> {
  return Promise.all(
    rows.map(async (row) => {
      const plaintext = await decryptField(row.user_id, row.iv, row.data, FEATURE, row.id);
      const raw = JSON.parse(plaintext);
      const parsed: MedicalPlaintext = {
        document_ids: [],
        ...raw,
      };
      return { id: row.id, created_at: row.created_at, ...parsed };
    })
  );
}

/**
 * Fetch all medical records for a user, decrypt each row, and return hydrated MedicalRecord[].
 * Pages through the table so no single request hits the 1,000-row cap.
 */
export async function fetchMedicalRecords(userId: string): Promise<MedicalRecord[]> {
  const supabase = createClient();
  let rows: MedicalRow[];
  try {
    rows = await fetchAllPaged<MedicalRow>(supabase, "medical_records", userId, SELECT_COLUMNS);
  } catch (err) {
    logError("records.fetchMedicalRecords", err);
    throw new Error(`Failed to fetch medical records.`);
  }
  if (rows.length === 0) return [];

  return hydrateRecords(rows);
}

/**
 * Fetch one page of medical records (for incremental "Load more" list views).
 * `from` is the 0-based offset of the first row; returns whether more rows
 * remain after this page.
 */
export async function fetchMedicalRecordsPage(
  userId: string,
  from: number,
  pageSize: number
): Promise<{ rows: MedicalRecord[]; hasMore: boolean }> {
  const supabase = createClient();
  try {
    const page = await fetchPaged<MedicalRow>(supabase, "medical_records", userId, SELECT_COLUMNS, {
      from,
      pageSize,
    });
    return { rows: await hydrateRecords(page.rows), hasMore: page.hasMore };
  } catch (err) {
    logError("records.fetchMedicalRecordsPage", err);
    throw new Error(`Failed to fetch medical records.`);
  }
}

/**
 * Fetch records by id (index-search results, D2-3). `.in()` is bounded by
 * PostgREST's URL length, so callers cap the id list — the search index
 * caps results at MAX_SEARCH_RESULTS for exactly this reason.
 */
export async function fetchMedicalRecordsByIds(
  userId: string,
  ids: string[],
): Promise<MedicalRecord[]> {
  if (ids.length === 0) return [];
  const supabase = createClient();
  let rows: MedicalRow[];
  try {
    const { data, error } = await supabase
      .from("medical_records")
      .select(SELECT_COLUMNS)
      .eq("user_id", userId)
      .in("id", ids);
    if (error) throw error;
    rows = (data ?? []) as MedicalRow[];
  } catch (err) {
    logError("records.fetchMedicalRecordsByIds", err);
    throw new Error(`Failed to fetch medical records.`);
  }
  return hydrateRecords(rows);
}

/**
 * Create a new medical record. Encrypts the plaintext blob before inserting.
 */
export async function createMedicalRecord(
  userId: string,
  plaintext: MedicalPlaintext
): Promise<MedicalRecord> {
  const supabase = createClient();
  const id = crypto.randomUUID();
  const encrypted = await encryptField(userId, JSON.stringify(plaintext), FEATURE, id);

  const { data, error } = await supabase
    .from("medical_records")
    .insert({
      id,
      user_id: userId,
      iv: encrypted.iv,
      data: encrypted.ciphertext,
    })
    .select("id, created_at")
    .single();

  if (error) {
    logError("records.createMedicalRecord", error);
    throw new Error(`Failed to create medical record.`);
  }

  const record: MedicalRecord = { id: data.id, created_at: data.created_at, ...plaintext };
  // Keep the local search index in sync (D2-3) — fire-and-forget; the
  // watermark probe is the safety net that rebuilds on any missed write.
  void putSearchDocs("records", [
    { id: record.id, userId, haystack: medicalRecordHaystack(record) },
  ]).catch(() => {});
  return record;
}

/**
 * Update an existing medical record. Re-encrypts the full blob with a new IV.
 */
export async function updateMedicalRecord(
  userId: string,
  recordId: string,
  plaintext: MedicalPlaintext
): Promise<MedicalRecord> {
  const supabase = createClient();
  const encrypted = await encryptField(
    userId,
    JSON.stringify(plaintext),
    FEATURE,
    recordId
  );

  const { data, error } = await supabase
    .from("medical_records")
    .update({ iv: encrypted.iv, data: encrypted.ciphertext })
    .eq("id", recordId)
    .select("id, created_at")
    .single();

  if (error) {
    logError("records.updateMedicalRecord", error);
    throw new Error(`Failed to update medical record.`);
  }

  const record: MedicalRecord = { id: data.id, created_at: data.created_at, ...plaintext };
  // Keep the local search index in sync (D2-3) — fire-and-forget; the
  // watermark probe is the safety net that rebuilds on any missed write.
  void putSearchDocs("records", [
    { id: record.id, userId, haystack: medicalRecordHaystack(record) },
  ]).catch(() => {});
  return record;
}

/**
 * Permanently delete a medical record by ID.
 */
export async function deleteMedicalRecord(recordId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("medical_records").delete().eq("id", recordId);

  if (error) {
    logError("records.deleteMedicalRecord", error);
    throw new Error(`Failed to delete medical record.`);
  }

  // Keep the local search index in sync (D2-3) — fire-and-forget.
  void deleteSearchDocs("records", [recordId]).catch(() => {});
}
