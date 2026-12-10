# Retention & Deletion Policy (incl. orphan-R2 sweep)

> **Status:** Adopted 2026-12-11 — data-audit remediation item D3-2e.
> **Sources:** verified against the current code (`src/api/common/encryptedFileStorage.ts`, `src/components/common/store/*`, `use*Actions` hooks, `supabase/migrations/`).

**Plain:** data stays until its owner deletes it — nothing expires on its own. Deleting a record should also delete its attached file; this document says how that works today, where orphans can still appear, and how to sweep them.

---

## 1. Retention

- **No automatic expiry.** Every feature row and file is kept until the user deletes it (or the account is deleted). This is deliberate for a personal-data app.
- **Local state is not retention:** the DEK and search index are per-device and cleared/rebuilt via logout/login; Vercel logs live 1 hour, Supabase logs ~1 day (audit V5). No longer-lived server-side copies of plaintext exist.
- **Account deletion:** deleting a Supabase auth user cascades — all 14 user tables carry `ON DELETE CASCADE` FKs to `auth.users` (verified in the baseline migration; `documents`' FK is the legacy-named `certificates_user_id_fkey`). Row data disappears with the account. **R2 objects do NOT cascade** — the whole `documents/{userId}/` folder becomes orphaned (see sweep tier 1).

## 2. Deletion behavior today (code-verified)

- **Documents (the only table with files):** the delete flow is `deleteFile` (R2 object via `/api/storage/delete`) **then** `deleteDocument` (row). Correct ordering — the row is removed only after the object delete is attempted.
- **Best-effort reality:** several paths wrap `deleteFile` in `try/catch` (e.g. `GenericStorePage`, `useExpenseActions`, `useMedicalActions`). If the R2 delete fails but the row delete succeeds, one orphaned ciphertext object remains. This is bounded (one object per failure, no plaintext exposure, failures logged) but it is the known source of tier-2 orphans.
- **Feature rows without files** (tasks, notes, expenses, educations, medical records, media, collections, vault entries): deleting the row is complete destruction — no files hang off them (attachments live on `documents` rows).
- **Vault documents:** same `documents` pipeline; same behavior.

## 3. Orphan-R2-object sweep

The bucket holds only `documents/{userId}/{uuid}.enc` keys. Two tiers of orphans exist, and — because the server cannot decrypt `documents.data` — only tier 1 is fully server-side.

### Tier 1 — user-gone orphans (safe, fully server-side)

Objects whose `userId` folder belongs to a deleted auth user. Their rows are already gone (cascade), so the objects are unreferenced by construction.

1. **List objects:** `aws s3 ls --recursive s3://personal-tracker --endpoint-url https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com` (or the SDK `ListObjectsV2` path verified in the backup doc).
2. **List existing users:** Supabase Dashboard → Authentication → Users, or SQL editor: `SELECT id, email FROM auth.users;`
3. **Diff:** every `documents/{userId}/` prefix whose `userId` is not in the user list is an orphan.
4. **Delete with a dry-run first:**
   ```bash
   aws s3 rm s3://personal-tracker/documents/<orphaned-userId>/ --recursive --dryrun \
     --endpoint-url https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com
   # review the list, then repeat without --dryrun
   ```

**Guardrails:** never delete without the dry-run review; only ever touch the `documents/` prefix; the public `avatars` bucket is excluded (plaintext profile pictures, self-managed, accepted by design — audit F12).

### Tier 2 — same-user orphans (failed `deleteFile` in the past)

The server cannot match R2 keys to `documents` rows because file names are inside the encrypted metadata — a direct consequence of the zero-knowledge design. Sweeping these requires a client that can decrypt: the pragmatic path is a future maintenance feature where the logged-in user's browser diffs decrypted `file_name` sets against an R2 listing. **Flagged as future work** (do not build it as a server-only script — it would need plaintext names server-side, which breaks `zero-knowledge-scope.md`).

Residual risk meanwhile: bounded, ciphertext-only, and invisible to other users — acceptable.

## 4. Deletion verification checklist (when changing delete code)

1. Delete a document with a file → the list refreshes without it.
2. The R2 object is gone (spot-check via the listing command above).
3. Delete an account (test project) → all 14 tables' rows for that user are gone; the `documents/{userId}/` R2 folder is swept by tier 1.
4. Vault/media in-memory caches do not resurrect deleted rows within the session.

## 5. Destruction guarantee

Because every copy of business data is either (a) an encrypted row/file or (b) ephemeral client memory, deleting the rows and R2 objects **is** destruction — there are no server-side plaintext copies to hunt down. The only short-lived residue is request metadata in Vercel/Supabase logs (1 h / ~1 day).
