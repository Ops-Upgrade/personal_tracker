import { createBrowserClient as createClient } from "@ops-upgrade/auth-core";
import { logError } from "@/lib/logger";

/**
 * Cheap freshness probe for the local search index (D2-3).
 *
 * One request returns the exact row count AND the newest created_at for a
 * user-scoped table. Both are server-side metadata only — no plaintext ever
 * leaves the browser. The probe result is compared against the watermark
 * stored beside the local index; a mismatch means another device (or a
 * missed write) changed the table and the index must be rebuilt.
 */
export interface TableWatermark {
  count: number;
  latestCreatedAt: string;
}

export async function fetchTableWatermark(
  table: string,
  userId: string,
): Promise<TableWatermark> {
  const supabase = createClient();
  const { data, error, count } = await supabase
    .from(table)
    .select("created_at", { count: "exact" })
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1);

  if (error) {
    logError("tableWatermark.fetchTableWatermark", error);
    throw new Error("Failed to probe search index freshness.");
  }

  const latestCreatedAt =
    (data?.[0] as { created_at?: string } | undefined)?.created_at ?? "";
  return { count: count ?? 0, latestCreatedAt };
}
