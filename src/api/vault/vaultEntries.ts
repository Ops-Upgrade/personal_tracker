import { createBrowserClient as createClient } from "@ops-upgrade/auth-core";
import { encryptField, decryptField } from "@/lib/crypto";
import { fetchAllPaged } from "@/api/common/fetchAllPaged";
import { logError } from "@/lib/logger";
import type {
  VaultSection,
  PersonalRecord,
  PasswordEntry,
  BankEntry,
  VaultEntryPlaintextUnion,
} from "@/types/vault";

/** AAD feature id — the table name. Bound into every encrypted payload. */
const FEATURE = "vault_entries";

const SELECT_COLUMNS = "id, user_id, section, iv, data, created_at";

interface VaultRow {
  id: string;
  user_id: string;
  section: string;
  iv: string;
  data: string;
  created_at: string;
}

// ── Helpers ──

function parseVaultEntry<T extends VaultEntryPlaintextUnion>(
  row: { id: string; created_at: string },
  plaintext: T
): T & { id: string; created_at: string } {
  return { id: row.id, created_at: row.created_at, ...plaintext };
}

// ── Fetch ──

/**
 * Fetch all vault entries for a user (all sections).
 * Pages through the table so no single request hits the 1,000-row cap.
 */
export async function fetchVaultEntries(
  userId: string
): Promise<(PersonalRecord | PasswordEntry | BankEntry)[]> {
  const supabase = createClient();
  let rows: VaultRow[];
  try {
    rows = await fetchAllPaged<VaultRow>(supabase, "vault_entries", userId, SELECT_COLUMNS, {
      ascending: false,
    });
  } catch (err) {
    logError("vaultEntries.fetchVaultEntries", err);
    throw new Error(`Failed to fetch vault entries.`);
  }
  if (rows.length === 0) return [];

  return Promise.all(
    rows.map(async (row) => {
      const plaintext = await decryptField(row.user_id, row.iv, row.data, FEATURE, row.id);
      const raw = JSON.parse(plaintext) as VaultEntryPlaintextUnion;
      return parseVaultEntry(row, raw);
    })
  );
}

/**
 * Fetch vault entries for a specific section.
 * Pages through the table so no single request hits the 1,000-row cap.
 */
export async function fetchVaultEntriesBySection(
  userId: string,
  section: VaultSection
): Promise<(PersonalRecord | PasswordEntry | BankEntry)[]> {
  const supabase = createClient();
  let rows: VaultRow[];
  try {
    rows = await fetchAllPaged<VaultRow>(supabase, "vault_entries", userId, SELECT_COLUMNS, {
      ascending: false,
      extraEqFilters: [["section", section]],
    });
  } catch (err) {
    logError("vaultEntries.fetchVaultEntriesBySection", err);
    throw new Error(
      `Failed to fetch vault entries for ${section}.`
    );
  }
  if (rows.length === 0) return [];

  return Promise.all(
    rows.map(async (row) => {
      const plaintext = await decryptField(row.user_id, row.iv, row.data, FEATURE, row.id);
      const raw = JSON.parse(plaintext) as VaultEntryPlaintextUnion;
      return parseVaultEntry(row, raw);
    })
  );
}

// ── Create ──

/**
 * Create a new vault entry. Encrypts the plaintext blob before inserting.
 */
export async function createVaultEntry<T extends VaultEntryPlaintextUnion>(
  userId: string,
  plaintext: T
): Promise<T & { id: string; created_at: string }> {
  const supabase = createClient();
  const id = crypto.randomUUID();
  const encrypted = await encryptField(userId, JSON.stringify(plaintext), FEATURE, id);

  const { data, error } = await supabase
    .from("vault_entries")
    .insert({
      id,
      user_id: userId,
      section: plaintext.section,
      iv: encrypted.iv,
      data: encrypted.ciphertext,
    })
    .select("id, created_at")
    .single();

  if (error) {
    logError("vaultEntries.createVaultEntry", error);
    throw new Error(`Failed to create vault entry.`);
  }

  return parseVaultEntry(data, plaintext);
}

// ── Update ──

/**
 * Update an existing vault entry. Re-encrypts the full blob with a new IV.
 */
export async function updateVaultEntry<T extends VaultEntryPlaintextUnion>(
  userId: string,
  entryId: string,
  plaintext: T
): Promise<T & { id: string; created_at: string }> {
  const supabase = createClient();
  const encrypted = await encryptField(
    userId,
    JSON.stringify(plaintext),
    FEATURE,
    entryId
  );

  const { data, error } = await supabase
    .from("vault_entries")
    .update({ iv: encrypted.iv, data: encrypted.ciphertext })
    .eq("id", entryId)
    .select("id, created_at")
    .single();

  if (error) {
    logError("vaultEntries.updateVaultEntry", error);
    throw new Error(`Failed to update vault entry.`);
  }

  return parseVaultEntry(data, plaintext);
}

// ── Delete ──

/**
 * Permanently delete a vault entry by ID.
 */
export async function deleteVaultEntry(entryId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase
    .from("vault_entries")
    .delete()
    .eq("id", entryId);

  if (error) {
    logError("vaultEntries.deleteVaultEntry", error);
    throw new Error(`Failed to delete vault entry.`);
  }
}
