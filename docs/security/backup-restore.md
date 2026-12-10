# Backup Set & Restore Procedure

> **Status:** Adopted 2026-12-11 — data-audit remediation item D3-2d. The restore path was **rehearsed locally on 2026-12-11** (§6); the remote-project drill and the decrypt smoke test are owner actions (§7).
> **Why this exists:** Supabase **Free tier has no automatic backups** (audit §6). A lost database means losing the wrapped DEKs — and without those, even a user with their password cannot decrypt anything. R2 has no native backup either. Backups are therefore the only recovery path and must be rehearsed, not assumed.

**Plain:** nothing is backed up for you on the free plan. The one file that lets you ever read your data again (the wrapped key row) lives in the same database as the data. Back up the database and the file bucket together, on a schedule, and practice restoring them.

---

## 1. The backup set (three pieces — capture them TOGETHER)

| Piece | What | Command / source |
|---|---|---|
| **1. Postgres rows** | The entire `public` schema: `user_keys` (**the decrypt linchpin** — salt/iv/wrapped_dek/recovery columns), all 14 user tables, `keepalive` | Supabase CLI data dump (below) |
| **2. R2 objects** | The whole `personal-tracker` bucket (`documents/{userId}/{uuid}.enc` encrypted files) | `aws s3 sync` / `rclone` against the S3 API endpoint (below) |
| **3. (Manual) env & config record** | Vercel env var names + Supabase dashboard settings that are not in any dump | Screenshots/notes, kept with the backups |

**Deliberately NOT backed up (and why):**
- **Supabase Auth passwords** — managed by Supabase, not in the Postgres dump. After a restore, recreate the auth users (Dashboard → Authentication → Users); users then log in and `bootstrapCrypto` unwraps with their password. A forgotten password is covered by the recovery-phrase flow.
- **Recovery phrases** — client-only by design (never stored anywhere; see the key-management policy). The user's paper copy is part of the disaster kit.
- **Upstash state** (rate counters, reset tokens, login tickets) — transient, self-heals within minutes.
- **12 h TMDB details cache** — rebuilds on demand.

## 2. Schedule & copies

- **Cadence:** weekly manual dump + R2 sync, aligned with the existing weekly-review runbook; plus an extra snapshot after any bulk import/change.
- **Retention of backups:** keep at least 4 weekly generations, stored **outside** the Vercel/Supabase machines.
- **Treat backups as secrets:** they contain ciphertext plus the wrapped DEKs. Anyone with the backup AND a user's password (or recovery phrase) can decrypt that user's data.

## 3. Backup commands (verified paths)

**Postgres data dump** (requires Docker Desktop running — the CLI runs pg_dump in a container; uses `supabase/.env.local` credentials; project ref `qljjxlcumtkaapwqvdvp`):

```bash
node --env-file-if-exists=supabase/.env.local node_modules/supabase/dist/supabase.js \
  db dump --remote --data-only --schema public -f backup-YYYYMMDD.sql
```

Full dump variant for rebuilding into a **new** project from scratch (schema + data + roles): omit `--data-only --schema public`. Normally schema restore comes from the migration files themselves (they are the source of truth), so the data-only dump is the routine backup.

**R2 sync** (S3-compatible endpoint only — presigned URLs are validated on the S3 API, audit V8):

```bash
aws s3 sync s3://personal-tracker ./r2-backup \
  --endpoint-url https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com
# or, with rclone:
rclone sync :s3,provider=Cloudflare,env_auth=true:personal-tracker ./r2-backup
```

`R2_ACCOUNT_ID` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` are the server-only env vars from Vercel (`src/lib/r2/client.ts`). The listing half of this path was verified against the live bucket on 2026-12-11 (`ListObjectsV2` via the app's own SDK returned the full object set, no truncation).

## 4. Restore procedure (into a fresh or reset project)

1. **Schema first:** on the fresh Supabase project, apply migrations — `npm run db:push` (CLI, linked to the new project) or, locally, `npx supabase db reset`. Migrations, not the dump, rebuild the schema.
2. **Data second:** load the dump with `ON_ERROR_STOP=1` so any failure aborts instead of half-restoring:

   ```bash
   psql "postgresql://postgres.<new-ref>:<db-password>@<db-host>:5432/postgres" \
     -v ON_ERROR_STOP=1 -f backup-YYYYMMDD.sql
   ```

   Use the **direct/session** connection (port 5432) from Dashboard → Project Settings → Database — not the transaction pooler — for bulk loads.
3. **R2 third:** reverse the sync into the bucket.
4. **Auth users:** recreate them in the dashboard (they are not in the dump). Their `user_keys` row is already in place, so the first login completes `bootstrapCrypto` normally.
5. **Verify (do all five):** per-table row counts match the dump; every `user_keys` row has non-null `salt`/`iv`/`wrapped_dek`; open each feature page and confirm data appears; download one file through the app; log in as a second user if more than one exists.

## 5. RPO / RTO (honest numbers)

- **RPO** with a weekly cadence: up to 7 days of new rows/files (plus anything added between the last backup and the incident).
- **RTO:** minutes — migrations + dump load + R2 sync are each a single command; recreating auth users is the only manual step.

## 6. Restore test — REHEARSED 2026-12-11 (local, this machine)

| Step | Result |
|---|---|
| Data dump from production (`db dump --remote --data-only --schema public`) | ✅ Succeeded (Docker-contained pg_dump) |
| Fresh local stack built **from migrations alone** (`db reset` → 3 migration files applied) | ✅ Succeeded — schema restore path proven |
| Dump loaded into the fresh DB (`psql -v ON_ERROR_STOP=1`, exit 0) | ✅ Zero errors, all 15 tables restored |
| Count check — every table's restored rows vs the dump | ✅ All 15 tables matched exactly |
| Key-material check — `user_keys` rows with complete salt/iv/wrapped_dek, recovery blobs present | ✅ 4/4 complete |
| R2 listing path against the live bucket | ✅ Read-only listing succeeded (backup sync itself not executed — ciphertext-only, safe to rehearse at any time) |

## 7. Remaining owner drill (not executable by an agent)

- [ ] Full restore into a **fresh remote project** (needs a new project + dashboard access), following §4.
- [ ] **Decrypt smoke test:** log in as a real user on the restored project and open a page with data — this needs a human password and is the only proof that the backup actually decrypts.
- [ ] Run the R2 `aws s3 sync` backup once and confirm the object count in the copy.
- [ ] Rehearse once per quarter, or after any schema migration.
