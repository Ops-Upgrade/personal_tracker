import { createBrowserClient as createClient } from "@ops-upgrade/auth-core";
import { encryptField, decryptField } from "@/lib/crypto";
import { fetchAllPaged } from "@/api/common/fetchAllPaged";
import { logError } from "@/lib/logger";
import type { MediaCollection, MediaCollectionPlaintext } from "@/types/media";
import { listMedia, unlinkFromCollection } from "./media";

/** AAD feature id — the table name. Bound into every encrypted payload. */
const FEATURE = "media_collections";

const SELECT_COLUMNS = "id, user_id, iv, data, created_at";

interface CollectionRow {
  id: string;
  user_id: string;
  iv: string;
  data: string;
  created_at: string;
}

/**
 * Fetch all collection rows for a user, decrypt each, and return hydrated MediaCollection[].
 * Pages through the table so no single request hits the 1,000-row cap.
 */
export async function listCollections(
  userId: string
): Promise<MediaCollection[]> {
  const supabase = createClient();
  let rows: CollectionRow[];
  try {
    rows = await fetchAllPaged<CollectionRow>(supabase, "media_collections", userId, SELECT_COLUMNS);
  } catch (err) {
    logError("collections.listCollections", err);
    throw new Error("Failed to fetch collections.");
  }
  if (rows.length === 0) return [];

  return Promise.all(
    rows.map(async (row) => {
      const plaintext = await decryptField(row.user_id, row.iv, row.data, FEATURE, row.id);
      const raw = JSON.parse(plaintext);
      const parsed: MediaCollectionPlaintext = {
        name: raw.name,
        ...raw,
      };
      return { id: row.id, created_at: row.created_at, ...parsed };
    })
  );
}

/**
 * Create a new collection. Encrypts the plaintext blob before inserting.
 */
export async function createCollection(
  userId: string,
  input: { name: string; description?: string; color?: string; ordered_media_ids?: string[] }
): Promise<MediaCollection> {
  const supabase = createClient();
  const plaintext: MediaCollectionPlaintext = {
    ...input,
    ordered_media_ids: input.ordered_media_ids ?? [],
  };
  const id = crypto.randomUUID();
  const encrypted = await encryptField(userId, JSON.stringify(plaintext), FEATURE, id);

  const { data, error } = await supabase
    .from("media_collections")
    .insert({
      id,
      user_id: userId,
      iv: encrypted.iv,
      data: encrypted.ciphertext,
    })
    .select("id, created_at")
    .single();

  if (error) {
    logError("collections.createCollection", error);
    throw new Error("Failed to create collection.");
  }

  return { id: data.id, created_at: data.created_at, ...plaintext };
}

/**
 * Update an existing collection with any partial patch (name, color, description,
 * ordered_media_ids, etc.). Re-encrypts the full blob.
 */
export async function updateCollection(
  userId: string,
  id: string,
  patch: Partial<MediaCollectionPlaintext>
): Promise<MediaCollection> {
  const supabase = createClient();

  const { data: current, error: fetchErr } = await supabase
    .from("media_collections")
    .select("id, iv, data, created_at")
    .eq("id", id)
    .single();

  if (fetchErr || !current) {
    logError("collections.updateCollection", fetchErr);
    throw new Error(
      `Failed to fetch collection for update.`
    );
  }

  const plaintext = await decryptField(userId, current.iv, current.data, FEATURE, current.id);
  const existing = JSON.parse(plaintext) as MediaCollectionPlaintext;
  const merged: MediaCollectionPlaintext = { ...existing, ...patch };
  const encrypted = await encryptField(userId, JSON.stringify(merged), FEATURE, current.id);

  const { data, error } = await supabase
    .from("media_collections")
    .update({ iv: encrypted.iv, data: encrypted.ciphertext })
    .eq("id", id)
    .select("id, created_at")
    .single();

  if (error) {
    logError("collections.updateCollection", error);
    throw new Error(`Failed to update collection.`);
  }

  return { id: data.id, created_at: data.created_at, ...merged };
}

/**
 * Delete a collection AND unlink all its media (non-destructive).
 * Media rows are NOT deleted — their collection_id is set to null.
 */
export async function deleteCollection(
  userId: string,
  id: string
): Promise<void> {
  const supabase = createClient();

  // Unlink media first to avoid FK-by-convention orphans
  const allMedia = await listMedia(userId);
  await unlinkFromCollection(userId, id, allMedia);

  const { error } = await supabase
    .from("media_collections")
    .delete()
    .eq("id", id);

  if (error) {
    logError("collections.deleteCollection", error);
    throw new Error(`Failed to delete collection.`);
  }
}
