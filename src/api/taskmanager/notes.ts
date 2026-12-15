import { createBrowserClient as createClient } from "@ops-upgrade/auth-core";
import { encryptField, decryptField } from "@/lib/crypto";
import { fetchAllPaged } from "@/api/common/fetchAllPaged";
import { logError } from "@/lib/logger";
import type { Note, NotePlaintext } from "@/types/taskmanager";

/** AAD feature id — the table name. Bound into every encrypted payload. */
const FEATURE = "notes";

const SELECT_COLUMNS = "id, user_id, iv, data, created_at";

interface NoteRow {
  id: string;
  user_id: string;
  iv: string;
  data: string;
  created_at: string;
}

/**
 * Fetch all notes for a user, decrypt each row, and return hydrated Note[].
 * Pages through the table so no single request hits the 1,000-row cap.
 */
export async function fetchNotes(userId: string): Promise<Note[]> {
  const supabase = createClient();
  let rows: NoteRow[];
  try {
    rows = await fetchAllPaged<NoteRow>(supabase, "notes", userId, SELECT_COLUMNS);
  } catch (err) {
    logError("notes.fetchNotes", err);
    throw new Error(`Failed to fetch notes.`);
  }
  if (rows.length === 0) return [];

  return Promise.all(
    rows.map(async (row) => {
      const plaintext = await decryptField(row.user_id, row.iv, row.data, FEATURE, row.id);
      const parsed: NotePlaintext = JSON.parse(plaintext);
      return { id: row.id, created_at: row.created_at, ...parsed };
    })
  );
}

/**
 * Create a new note. Encrypts the plaintext blob before inserting.
 */
export async function createNote(
  userId: string,
  plaintext: NotePlaintext
): Promise<Note> {
  const supabase = createClient();
  const id = crypto.randomUUID();
  const encrypted = await encryptField(userId, JSON.stringify(plaintext), FEATURE, id);

  const { data, error } = await supabase
    .from("notes")
    .insert({
      id,
      user_id: userId,
      iv: encrypted.iv,
      data: encrypted.ciphertext,
    })
    .select("id, created_at")
    .single();

  if (error) {
    logError("notes.createNote", error);
    throw new Error(`Failed to create note.`);
  }

  return { id: data.id, created_at: data.created_at, ...plaintext };
}

/**
 * Update an existing note. Re-encrypts the full blob with a new IV.
 */
export async function updateNote(
  userId: string,
  noteId: string,
  plaintext: NotePlaintext
): Promise<Note> {
  const supabase = createClient();
  const encrypted = await encryptField(
    userId,
    JSON.stringify(plaintext),
    FEATURE,
    noteId
  );

  const { data, error } = await supabase
    .from("notes")
    .update({ iv: encrypted.iv, data: encrypted.ciphertext })
    .eq("id", noteId)
    .select("id, created_at")
    .single();

  if (error) {
    logError("notes.updateNote", error);
    throw new Error(`Failed to update note.`);
  }

  return { id: data.id, created_at: data.created_at, ...plaintext };
}

/**
 * Permanently delete a note by ID.
 */
export async function deleteNote(noteId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("notes").delete().eq("id", noteId);

  if (error) {
    logError("notes.deleteNote", error);
    throw new Error(`Failed to delete note.`);
  }
}
