# Personal Tracker — Database Schema

> Canonical record of Supabase tables, columns, and RLS.  
> **Companion docs:** [`context.md`](./context.md) (app stack and conventions), [`PLAN-crypto.md`](./plans/PLAN-crypto.md) (crypto/KMS rollout).  
> **Source of truth:** the versioned migrations in [`../supabase/migrations/`](../supabase/migrations/) — on any disagreement the migration files win; update this file whenever a migration lands.

All DDL and RLS changes go through `supabase/migrations/` (the Supabase Dashboard is read-only for schema).

---

## Schema overview

| Schema  | Object          | Purpose |
|---------|-----------------|----------|
| `public` | `user_keys`    | Per-user wrapped DEK (client-side envelope encryption). |
| `public` | `tasks`        | Encrypted task blobs (task manager feature). |
| `public` | `notes`        | Encrypted note blobs (task manager feature). |
| `public` | `expenses`     | Encrypted expense blobs (expense tracker feature). |
| `public` | `educations`   | Encrypted education/course blobs (education feature). |
| `public` | `documents`    | Encrypted global document metadata blobs (used by multiple features). |
| `public` | `medical_records` | Encrypted medical records blobs (medical tracker feature). |
| `public` | `media`        | Encrypted media/movie/TV tracking blobs (media tracker feature). |
| `public` | `media_collections` | Encrypted collection grouping blobs (media tracker feature). |
| `public` | `vault_entries`  | Encrypted vault entry blobs — personal records, passwords, banks. |
| `public` | `keepalive`      | Connectivity/keepalive probe row (SELECT-only, no `user_id`). |
| `public` | `notes_notebooks` | Encrypted notebook blobs — notes overhaul (reserved, no client access yet). |
| `public` | `notes_pages`    | Encrypted page blobs — notes overhaul (reserved). |
| `public` | `notes_sections` | Encrypted section blobs — notes overhaul (reserved). |
| `public` | `notes_page_content` | Encrypted page-content blobs + `revision` — notes overhaul (reserved). |

### Functions

- `public.sync_user_keys_email()` — SECURITY DEFINER trigger function keeping `user_keys.email` lowercased and in sync with `auth.users.email` (trigger `on_auth_user_email_change`, `AFTER UPDATE OF email` on `auth.users`). Hardened: `SET search_path = ''`, execute revoked from PUBLIC/anon/authenticated.
- `public.get_server_date_ist()` — legacy server-date RPC; no longer called by the client (`serverDate.ts` is client-side). Hardened: `SET search_path = ''`.

### Grants & RLS posture (2026-12-07 hardening migration)

- `anon` is revoked on all 14 user-data tables; `authenticated` is restricted to DML (TRUNCATE/TRIGGER/REFERENCES/MAINTAIN revoked).
- All 14 user-table policies are `FOR ALL TO authenticated` with `USING ((SELECT auth.uid()) = user_id)` and `WITH CHECK ((SELECT auth.uid()) = user_id)`.
- `keepalive` is SELECT-only (`TO PUBLIC` read policy; writes revoked from `anon` and `authenticated`).

---

## `public.user_keys`

Stores one row per authenticated user: salt + IV + password-wrapped data encryption key (DEK). Plaintext DEK never leaves the client; Supabase only sees ciphertext.

| Column        | Type        | Nullable | Default   | Notes |
|---------------|-------------|----------|-----------|--------|
| `user_id`     | `UUID`      | NO       | —         | PK, `REFERENCES auth.users(id) ON DELETE CASCADE` |
| `salt`        | `TEXT`      | NO       | —         | Base64 salt for Argon2id → KEK |
| `iv`          | `TEXT`      | NO       | —         | Base64 IV used when wrapping DEK with KEK |
| `wrapped_dek` | `TEXT`      | NO       | —         | Base64 ciphertext of wrapped DEK |
| `created_at`  | `TIMESTAMPTZ` | YES    | `now()`   | Row creation time |
| `recovery_salt`        | `TEXT`      | YES    | —         | Base64 salt for Argon2id → recovery KEK |
| `recovery_iv`          | `TEXT`      | YES    | —         | Base64 IV used when wrapping DEK with recovery KEK |
| `recovery_wrapped_dek` | `TEXT`      | YES    | —         | Base64 ciphertext of DEK wrapped by recovery KEK |
| `updated_at`  | `TIMESTAMPTZ` | YES    | `now()`   | Last update time |
| `email`       | `TEXT`      | YES    | —         | Denormalized lowercase email, synced from `auth.users` by trigger `on_auth_user_email_change` (audit F7) |
| `vault_pin_hash`        | `TEXT`      | YES    | —         | Argon2id hash of the vault PIN |
| `vault_pin_salt`        | `TEXT`      | YES    | —         | Base64 salt for vault PIN hashing |
| `vault_pin_set_at`      | `TIMESTAMPTZ` | YES  | —         | When the vault PIN was created |
| `vault_failed_attempts`  | `INT`       | NO     | 0         | Cumulative wrong PIN attempt count (see "Vault PIN semantics" below) |
| `vault_last_failed_at`   | `TIMESTAMPTZ` | YES  | —         | Timestamp of the most recent failed PIN attempt |
| `vault_locked_out`      | `BOOL`      | NO     | false     | Lockout flag (cleared only by PIN reset) |

### DDL (source of truth)

```sql
CREATE TABLE public.user_keys (
    user_id     UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    salt        TEXT NOT NULL,
    iv          TEXT NOT NULL,
    wrapped_dek TEXT NOT NULL,
    recovery_salt        TEXT,
    recovery_iv          TEXT,
    recovery_wrapped_dek TEXT,
    email       TEXT,
    created_at  TIMESTAMPTZ DEFAULT now(),
    updated_at  TIMESTAMPTZ DEFAULT now(),
    vault_pin_hash        TEXT,
    vault_pin_salt        TEXT,
    vault_pin_set_at      TIMESTAMPTZ,
    vault_failed_attempts INT  NOT NULL DEFAULT 0,
    vault_last_failed_at  TIMESTAMPTZ,
    vault_locked_out      BOOL NOT NULL DEFAULT FALSE
);

CREATE UNIQUE INDEX user_keys_email_idx ON public.user_keys (email);

COMMENT ON TABLE public.user_keys IS
  'Stores per-user encrypted Data Encryption Keys. The wrapped_dek can only be decrypted client-side with the users password-derived KEK. Recovery columns hold a second wrapped copy of the DEK protected by a recovery phrase.';
```

### Vault PIN / recovery columns (historical ALTERs for existing deployments)

The vault-PIN and recovery columns were added to live deployments by ALTER TABLE; the current baseline migration (`supabase/migrations/20261129132338_remote_schema.sql`) creates them inline. The ALTERs below are kept as the historical upgrade path only.

```sql
ALTER TABLE public.user_keys
  ADD COLUMN vault_pin_hash        TEXT,
  ADD COLUMN vault_pin_salt        TEXT,
  ADD COLUMN vault_pin_set_at      TIMESTAMPTZ,
  ADD COLUMN vault_failed_attempts INT          NOT NULL DEFAULT 0,
  ADD COLUMN vault_last_failed_at  TIMESTAMPTZ,
  ADD COLUMN vault_locked_out      BOOL         NOT NULL DEFAULT FALSE;

ALTER TABLE public.user_keys
  ADD COLUMN recovery_salt        TEXT,
  ADD COLUMN recovery_iv          TEXT,
  ADD COLUMN recovery_wrapped_dek TEXT;
```

### Vault PIN semantics (audit §3.2)

The vault PIN is a **UX gate, not a cryptographic control** — vault data is encrypted with the DEK, never with the PIN. Lockout state (`vault_failed_attempts`, `vault_last_failed_at`, `vault_locked_out`) is cumulative across devices and is cleared only by PIN reset (re-authenticated with the account password). Lockout thresholds and decay are deliberate — do not tune them without the planner.

### Email sync (audit F7)

`user_keys.email` (lowercase, nullable) is written by `src/api/auth/keys.ts` on insert/upsert and kept in sync when the auth email changes by trigger `on_auth_user_email_change` on `auth.users` running `sync_user_keys_email()`. It is queried by `/api/auth/recovery-data` and `/api/auth/reset-password`.

### Row Level Security

- **RLS:** `ENABLE ROW LEVEL SECURITY` on `public.user_keys`.

| Policy name | Command | `USING` | `WITH CHECK` |
|-------------|---------|---------|----------------|
| `Users read/update their own key row` | `ALL` (TO `authenticated`) | `(SELECT auth.uid()) = user_id` | `(SELECT auth.uid()) = user_id` |

```sql
ALTER TABLE public.user_keys ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read/update their own key row"
    ON public.user_keys
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);
```

### Indexes

- Primary key on `user_id` (implicit unique index).
- Unique index `user_keys_email_idx` on `email` (baseline migration).

---

## `public.tasks`

Encrypted task data. Each row stores one task as an opaque AES-GCM ciphertext blob. All fields (name, description, priority, due date, mode, completion status) live inside the encrypted `data` JSON — no plaintext columns.

| Column       | Type          | Nullable | Default              | Notes |
|--------------|---------------|----------|----------------------|-------|
| `id`         | `UUID`        | NO       | `gen_random_uuid()`  | PK |
| `user_id`    | `UUID`        | NO       | —                    | FK → `auth.users(id) ON DELETE CASCADE` |
| `iv`         | `TEXT`        | NO       | —                    | Per-record AES-GCM IV (Base64) |
| `data`       | `TEXT`        | NO       | —                    | Base64 ciphertext (encrypted JSON blob) |
| `created_at` | `TIMESTAMPTZ` | YES      | `now()`              | Row creation timestamp |

### DDL (source of truth)

```sql
CREATE TABLE public.tasks (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    iv         TEXT NOT NULL,
    data       TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);
```

### Row Level Security

- **RLS:** `ENABLE ROW LEVEL SECURITY` on `public.tasks`.

| Policy name | Command | `USING` | `WITH CHECK` |
|-------------|---------|---------|----------------|
| `Users manage their own tasks` | `ALL` (TO `authenticated`) | `(SELECT auth.uid()) = user_id` | `(SELECT auth.uid()) = user_id` |

```sql
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage their own tasks"
    ON public.tasks
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);
```

### Indexes

- Primary key on `id` (implicit unique index).
- `idx_tasks_user` on `(user_id, created_at DESC, id DESC)` (M2 migration — paginated list lookups).

---

## `public.notes`

Encrypted note data. Each row stores one note as an opaque AES-GCM ciphertext blob. Content and timestamps live inside the encrypted `data` JSON — no plaintext columns.

| Column       | Type          | Nullable | Default              | Notes |
|--------------|---------------|----------|----------------------|-------|
| `id`         | `UUID`        | NO       | `gen_random_uuid()`  | PK |
| `user_id`    | `UUID`        | NO       | —                    | FK → `auth.users(id) ON DELETE CASCADE` |
| `iv`         | `TEXT`        | NO       | —                    | Per-record AES-GCM IV (Base64) |
| `data`       | `TEXT`        | NO       | —                    | Base64 ciphertext (encrypted JSON blob) |
| `created_at` | `TIMESTAMPTZ` | YES      | `now()`              | Row creation timestamp |

### DDL (source of truth)

```sql
CREATE TABLE public.notes (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    iv         TEXT NOT NULL,
    data       TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);
```

### Row Level Security

- **RLS:** `ENABLE ROW LEVEL SECURITY` on `public.notes`.

| Policy name | Command | `USING` | `WITH CHECK` |
|-------------|---------|---------|----------------|
| `Users manage their own notes` | `ALL` (TO `authenticated`) | `(SELECT auth.uid()) = user_id` | `(SELECT auth.uid()) = user_id` |

```sql
ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage their own notes"
    ON public.notes
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);
```

### Indexes

- Primary key on `id` (implicit unique index).
- `idx_notes_user` on `(user_id, created_at DESC, id DESC)` (M2 migration — paginated list lookups).

---

## `public.expenses`

Encrypted expense data. Each row stores one expense as an opaque AES-GCM ciphertext blob. All fields (title, amount, date, category, notes, linked document IDs) live inside the encrypted `data` JSON — no plaintext columns.

| Column       | Type          | Nullable | Default              | Notes |
|--------------|---------------|----------|----------------------|-------|
| `id`         | `UUID`        | NO       | `gen_random_uuid()`  | PK |
| `user_id`    | `UUID`        | NO       | —                    | FK → `auth.users(id) ON DELETE CASCADE` |
| `iv`         | `TEXT`        | NO       | —                    | Per-record AES-GCM IV (Base64) |
| `data`       | `TEXT`        | NO       | —                    | Base64 ciphertext (encrypted JSON blob) |
| `created_at` | `TIMESTAMPTZ` | YES      | `now()`              | Row creation timestamp |

### DDL (source of truth)

```sql
CREATE TABLE public.expenses (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    iv         TEXT NOT NULL,
    data       TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);
```

### Row Level Security

- **RLS:** `ENABLE ROW LEVEL SECURITY` on `public.expenses`.

| Policy name | Command | `USING` | `WITH CHECK` |
|-------------|---------|---------|----------------|
| `Users manage their own expenses` | `ALL` (TO `authenticated`) | `(SELECT auth.uid()) = user_id` | `(SELECT auth.uid()) = user_id` |

```sql
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage their own expenses"
    ON public.expenses
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);
```

### Indexes

- Primary key on `id` (implicit unique index).
- `idx_expenses_user` on `(user_id, created_at DESC, id DESC)` (M2 migration — paginated list lookups).

---

## `public.educations`

Encrypted education/course data. Each row stores one education record as an opaque AES-GCM ciphertext blob. Fields (course name, provider, status, start/end dates, notes, linked document IDs) live inside the encrypted `data` JSON.

| Column       | Type          | Nullable | Default              | Notes |
|--------------|---------------|----------|----------------------|-------|
| `id`         | `UUID`        | NO       | `gen_random_uuid()`  | PK |
| `user_id`    | `UUID`        | NO       | —                    | FK → `auth.users(id) ON DELETE CASCADE` |
| `iv`         | `TEXT`        | NO       | —                    | Per-record AES-GCM IV (Base64) |
| `data`       | `TEXT`        | NO       | —                    | Base64 ciphertext (encrypted JSON blob) |
| `created_at` | `TIMESTAMPTZ` | NO       | `now()`              | Row creation timestamp |

### DDL (source of truth)

```sql
CREATE TABLE public.educations (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    iv         TEXT NOT NULL,
    data       TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### Row Level Security

- **RLS:** `ENABLE ROW LEVEL SECURITY` on `public.educations`.

| Policy name | Command | `USING` | `WITH CHECK` |
|-------------|---------|---------|----------------|
| `Users can manage their own educations` | `ALL` (TO `authenticated`) | `(SELECT auth.uid()) = user_id` | `(SELECT auth.uid()) = user_id` |

```sql
ALTER TABLE public.educations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage their own educations"
    ON public.educations
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);
```

### Indexes

- Primary key on `id` (implicit unique index).
- `idx_educations_user` on `(user_id, created_at DESC, id DESC)` (M2 migration — paginated list lookups).

---

## `public.documents`

Encrypted global document metadata. Each row represents one document file attached to a domain record (expense, education, medical, taskmanager, vault) or uploaded independently to the Global Document Store. File content is stored encrypted in R2 storage; this table stores encrypted metadata (filename, MIME type, IV, linked ID, domain).

| Column       | Type          | Nullable | Default              | Notes |
|--------------|---------------|----------|----------------------|-------|
| `id`         | `UUID`        | NO       | `gen_random_uuid()`  | PK |
| `user_id`    | `UUID`        | NO       | —                    | FK → `auth.users(id) ON DELETE CASCADE` |
| `iv`         | `TEXT`        | NO       | —                    | Per-record AES-GCM IV (Base64) |
| `data`       | `TEXT`        | NO       | —                    | Base64 ciphertext (encrypted JSON blob) |
| `created_at` | `TIMESTAMPTZ` | NO       | `now()`              | Row creation timestamp |

### DDL (source of truth)

```sql
CREATE TABLE public.documents (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    iv         TEXT NOT NULL,
    data       TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### Row Level Security

- **RLS:** `ENABLE ROW LEVEL SECURITY` on `public.documents`.

| Policy name | Command | `USING` | `WITH CHECK` |
|-------------|---------|---------|----------------|
| `Users can manage their own certificates` | `ALL` (TO `authenticated`) | `(SELECT auth.uid()) = user_id` | `(SELECT auth.uid()) = user_id` |

> Live policy name is the legacy `certificates` name — kept from before the table was renamed to `documents`.

```sql
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage their own certificates"
    ON public.documents
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);
```

### Indexes

- Primary key on `id` (implicit unique index; PK constraint is legacy-named `certificates_pkey`).
- `idx_documents_user` on `(user_id, created_at DESC, id DESC)` (M2 migration — paginated list lookups).

---

## `public.medical_records`

Encrypted medical records data. Each row stores one medical record as an opaque AES-GCM ciphertext blob. Fields (name, clinic, date, diagnosis timeline, linked document IDs) live inside the encrypted `data` JSON.

| Column       | Type          | Nullable | Default              | Notes |
|--------------|---------------|----------|----------------------|-------|
| `id`         | `UUID`        | NO       | `gen_random_uuid()`  | PK |
| `user_id`    | `UUID`        | NO       | —                    | FK → `auth.users(id) ON DELETE CASCADE` |
| `iv`         | `TEXT`        | NO       | —                    | Per-record AES-GCM IV (Base64) |
| `data`       | `TEXT`        | NO       | —                    | Base64 ciphertext (encrypted JSON blob) |
| `created_at` | `TIMESTAMPTZ` | NO       | `now()`              | Row creation timestamp |

### DDL (source of truth)

```sql
CREATE TABLE public.medical_records (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    iv         TEXT NOT NULL,
    data       TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### Row Level Security

- **RLS:** `ENABLE ROW LEVEL SECURITY` on `public.medical_records`.

| Policy name | Command | `USING` | `WITH CHECK` |
|-------------|---------|---------|----------------|
| `Users can manage their own medical_records` | `ALL` (TO `authenticated`) | `(SELECT auth.uid()) = user_id` | `(SELECT auth.uid()) = user_id` |

```sql
ALTER TABLE public.medical_records ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage their own medical_records"
    ON public.medical_records
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);
```

### Indexes

- Primary key on `id` (implicit unique index).
- `idx_medical_user` on `(user_id, created_at DESC, id DESC)` (M2 migration — paginated list lookups).

---

## `public.media`

Encrypted media tracking data. Each row stores one movie or TV show as an opaque AES-GCM ciphertext blob. Fields (tmdb_id, type, title, status, rating, review_notes, collection_id, episodes) live inside the encrypted `data` JSON.

| Column       | Type          | Nullable | Default              | Notes |
|--------------|---------------|----------|----------------------|-------|
| `id`         | `UUID`        | NO       | `gen_random_uuid()`  | PK |
| `user_id`    | `UUID`        | NO       | —                    | FK → `auth.users(id) ON DELETE CASCADE` |
| `iv`         | `TEXT`        | NO       | —                    | Per-record AES-GCM IV (Base64) |
| `data`       | `TEXT`        | NO       | —                    | Base64 ciphertext (encrypted JSON blob) |
| `created_at` | `TIMESTAMPTZ` | YES      | `now()`              | Row creation timestamp |

### DDL (source of truth)

```sql
CREATE TABLE public.media (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    iv text NOT NULL,
    data text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
```

### Row Level Security

- **RLS:** `ENABLE ROW LEVEL SECURITY` on `public.media`.

| Policy name | Command | `USING` | `WITH CHECK` |
|-------------|---------|---------|----------------|
| `Users can manage their own media` | `ALL` (TO `authenticated`) | `(SELECT auth.uid()) = user_id` | `(SELECT auth.uid()) = user_id` |

```sql
ALTER TABLE public.media ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage their own media"
    ON public.media
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);
```

### Indexes

- Primary key on `id` (implicit unique index).
- `idx_media_user` on `(user_id, created_at DESC, id DESC)` (M2 migration — paginated list lookups).

---

## `public.media_collections`

Encrypted collection grouping data. Each row stores one collection (name, description, color) used to group media items.

| Column       | Type          | Nullable | Default              | Notes |
|--------------|---------------|----------|----------------------|-------|
| `id`         | `UUID`        | NO       | `gen_random_uuid()`  | PK |
| `user_id`    | `UUID`        | NO       | —                    | FK → `auth.users(id) ON DELETE CASCADE` |
| `iv`         | `TEXT`        | NO       | —                    | Per-record AES-GCM IV (Base64) |
| `data`       | `TEXT`        | NO       | —                    | Base64 ciphertext (encrypted JSON blob) |
| `created_at` | `TIMESTAMPTZ` | YES      | `now()`              | Row creation timestamp |

### DDL (source of truth)

```sql
CREATE TABLE public.media_collections (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    iv text NOT NULL,
    data text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
```

### Row Level Security

- **RLS:** `ENABLE ROW LEVEL SECURITY` on `public.media_collections`.

| Policy name | Command | `USING` | `WITH CHECK` |
|-------------|---------|---------|----------------|
| `Users can manage their own media_collections` | `ALL` (TO `authenticated`) | `(SELECT auth.uid()) = user_id` | `(SELECT auth.uid()) = user_id` |

```sql
ALTER TABLE public.media_collections ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage their own media_collections"
    ON public.media_collections
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);
```

### Indexes

- Primary key on `id` (implicit unique index).
- `idx_collections_user` on `(user_id, created_at DESC, id DESC)` (M2 migration — paginated list lookups).

---

## `public.vault_entries`

Encrypted vault entry data. Each row stores one vault entry (personal record, password credential, or bank) as an opaque AES-GCM ciphertext blob. The `section` column is stored in plaintext to enable efficient section-scoped queries; all business fields live inside the encrypted `data` JSON.

| Column       | Type          | Nullable | Default              | Notes |
|--------------|---------------|----------|----------------------|-------|
| `id`         | `UUID`        | NO       | `gen_random_uuid()`  | PK |
| `user_id`    | `UUID`        | NO       | —                    | FK → `auth.users(id) ON DELETE CASCADE` |
| `section`    | `TEXT`        | NO       | —                    | `'records'` \| `'passwords'` \| `'banks'` |
| `iv`         | `TEXT`        | NO       | —                    | Per-record AES-GCM IV (Base64) |
| `data`       | `TEXT`        | NO       | —                    | Base64 ciphertext (encrypted JSON blob) |
| `created_at` | `TIMESTAMPTZ` | YES      | `now()`              | Row creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | YES      | `now()`              | Last update timestamp |

### DDL (source of truth)

```sql
CREATE TABLE public.vault_entries (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    section     TEXT NOT NULL,
    iv          TEXT NOT NULL,
    data        TEXT NOT NULL,
    created_at  TIMESTAMPTZ DEFAULT now(),
    updated_at  TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.vault_entries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage their own vault entries"
    ON public.vault_entries
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE INDEX vault_entries_user_section_idx
    ON public.vault_entries(user_id, section);
```

### Row Level Security

- **RLS:** `ENABLE ROW LEVEL SECURITY` on `public.vault_entries`.

| Policy name | Command | `USING` | `WITH CHECK` |
|-------------|---------|---------|----------------|
| `Users manage their own vault entries` | `ALL` (TO `authenticated`) | `(SELECT auth.uid()) = user_id` | `(SELECT auth.uid()) = user_id` |

### Indexes

- Primary key on `id` (implicit unique index).
- `vault_entries_user_section_idx` on `(user_id, section)` for efficient section-scoped queries.

---

## `public.keepalive`

Infrastructure table — a single `message` text row used for connectivity/keepalive probes. No `user_id`, no encryption, no FK.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| `message` | `TEXT` | NO | — | PK |

### Row Level Security

- **RLS:** `ENABLE ROW LEVEL SECURITY`. A `TO PUBLIC` SELECT-only policy allows anyone to read the row; INSERT/UPDATE/DELETE are revoked from `anon` and `authenticated`.

---

## `public.notes_notebooks` / `public.notes_pages` / `public.notes_sections` / `public.notes_page_content`

Reserved encrypted-blob tables for the planned notes overhaul (notebooks → sections → pages → page content). They follow the standard encrypted shape — `id`, `user_id`, `iv`, `data`, `created_at` (none has `updated_at`; `notes_page_content` adds `revision INTEGER NOT NULL DEFAULT 0` and has no default `id`) — with `ON DELETE CASCADE` FKs to `auth.users`, `TO authenticated` RLS (`(SELECT auth.uid()) = user_id` with `WITH CHECK`), and baseline indexes `idx_notes_notebooks_user`, `idx_notes_pages_user`, `idx_notes_sections_user`, `idx_notes_page_content_user` (all on `user_id`).

**Client access is not wired up yet.** The in-flight `notes-overhaul` branch adds the client fetches for these tables; it is stale versus `main` and must be re-merged first. Treat these tables as reserved schema until that lands.

---

## Encrypted blob convention

All encrypted feature tables follow the same shape: `id`, `user_id`, `iv`, `data`, `created_at`. The `iv` + `data` columns hold the per-record AES-GCM payload. No plaintext columns. See [`PLAN-crypto.md`](./plans/PLAN-crypto.md) Phase 7 for the encrypt/decrypt patterns.

---

---

## Cloudflare R2 Storage

All file storage uses a single Cloudflare R2 bucket (`personal-tracker`) with one unified prefix for every feature. Files are client-side encrypted with the user's DEK before upload — R2 never sees plaintext.

Access control is enforced by Next.js API routes (`src/app/api/storage/`) that validate the user's Supabase session before granting presigned URLs or performing server-side deletes. There is no RLS — the API routes are the gatekeepers.

### R2 Bucket: `personal-tracker`

| Setting | Value |
|---------|-------|
| **Bucket name** | `personal-tracker` (configurable via `R2_BUCKET_NAME` env var) |
| **Region** | `auto` (Cloudflare R2 default) |
| **Endpoint** | `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com` |
| **Auth** | S3-compatible API via `@aws-sdk/client-s3` with R2 API token |
| **Max file size** | 45 MiB (client-side enforced, `src/lib/fileConstants.ts`) |
| **Content-Type** | `application/octet-stream` |

### Object key layout

Every object — regardless of feature — lives under:

```
personal-tracker/documents/{userId}/{uuid}.enc
```

The key is built **server-side** in `src/app/api/storage/upload/route.ts` from the authenticated session's `userId` (JWT-verified via `getClaims()` through auth-core). Callers send only `{ fileName }` and cannot choose a folder; the filename must match the UUID `.enc` pattern (`/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.enc$/i`, case-insensitive). File encryption uses AAD bound to `documents|{userId}|{fileName}`.

Legacy `expenses/`, `certificates/`, and `vault/` folder prefixes were migrated under `documents/` by `scripts/migrate-r2-to-documents.mjs` (dry-run by default; `--execute` applies).

### API Routes (Access Control)

| Route | Method | Purpose | Auth Check |
|-------|--------|---------|------------|
| `/api/storage/upload` | POST | Returns presigned PUT URL (5 min TTL) | Session → `getClaims()` + origin check |
| `/api/storage/download` | POST | Returns presigned GET URL (5 min TTL) | Session + origin check |
| `/api/storage/delete` | POST | Server-side `DeleteObjectCommand` | Session + origin check |

All routes validate:
1. Valid Supabase session (JWT signature verified via `getClaims()`)
2. Filename format: UUID `.enc` pattern
3. Same-origin request (`assertSameOrigin` from `src/app/api/_helpers/sameOrigin.ts`)
4. JSON responses carry `Cache-Control: no-store`

### Supabase Storage (`avatars` bucket)

The only remaining Supabase Storage bucket is `avatars` (public read; user-scoped INSERT/UPDATE/DELETE via RLS policies on `storage.objects` keyed to `storage.foldername(name)[1] = auth.uid()`). All other file data lives in R2.

### Environment Variables

| Variable | Scope | Purpose |
|----------|-------|---------|
| `R2_ACCOUNT_ID` | Server-only | Cloudflare account ID |
| `R2_ACCESS_KEY_ID` | Server-only | R2 API token access key |
| `R2_SECRET_ACCESS_KEY` | Server-only | R2 API token secret key |
| `R2_BUCKET_NAME` | Server-only | Bucket name (defaults to `personal-tracker`) |

These are **server-only** (no `NEXT_PUBLIC_` prefix) — the browser never sees R2 credentials. The browser uploads/downloads via presigned URLs, which are temporary and scoped to a single object.

### Encrypted Blob Fields (Global Document Store)

The `DocumentPlaintext` encrypted blob includes file metadata fields:

| Field | Type | Description |
|-------|------|-------------|
| `file_name` | `string` | Filename in R2 (e.g. `"<uuid>.enc"`), empty if no file attached |
| `file_iv` | `string` | Base64 IV used to encrypt the file, empty if no file |
| `file_mime` | `string` | Original MIME type (e.g. `"application/pdf"`), empty if no file |

### CSP Requirement

The `connect-src` CSP directive must allow `https://*.r2.cloudflarestorage.com` so the browser can `fetch()` directly to R2 presigned URLs — already present in `buildCsp()` (`src/proxy.ts`).

---

## Change log

| Date       | Change |
|------------|--------|
| 2026-04-11 | Initial doc: `public.user_keys` + RLS (Crypto plan Phase 1 complete). |
| 2026-04-12 | Added `public.tasks` + `public.notes` tables + RLS (Task Manager F1.1). |
| 2026-04-12 | Clarified task encrypted blob field wording from `note` to `description` for task content naming consistency. |
| 2026-04-12 | Confirmed no SQL/DDL change required for quick-complete/reopen actions and completion-date display; all use existing encrypted fields (`is_completed`, `completed_at`) in task `data` blob. |
| 2026-06-23 | Added `public.expenses` table + RLS + `expenses` storage bucket (Expense Tracker feature). |
| 2026-07-07 | Added `public.educations` + `public.certificates` tables + RLS + `certificates` storage bucket (Education feature). |
| 2026-07-08 | Schema doc brought up to date: documented all 3 previously undocumented tables and the certificates bucket. |
| 2026-07-13 | Renamed `public.certificates` to `public.documents` for Global Document Store. Added `public.medical_records` table + RLS (Medical Records feature). |
| 2026-07-15 | Added `public.media` + `public.media_collections` tables + RLS (Media Tracker feature). |
| 2026-07-23 | Added `recovery_salt`, `recovery_iv`, `recovery_wrapped_dek` nullable columns to `public.user_keys` (Recovery Key feature). |
| 2026-07-24 | Added `vault_pin_hash`, `vault_pin_salt`, `vault_pin_set_at`, `vault_failed_attempts`, `vault_last_failed_at`, `vault_locked_out` columns to `public.user_keys`. Added `public.vault_entries` table + RLS + index (Vault feature). Added `vault/` R2 folder. |
| 2026-08-09 | Updated `public.documents` documentation to formally include `taskmanager` and `vault` as supported domains (aligned with codebase `DocumentDomain` type). |
| 2026-12-07 | Grants/RLS hardening migration (`20261207181759_harden_grants_and_rls.sql`): all 14 user-table policies `TO authenticated` with `WITH CHECK`, `anon` revoked, DML-only `authenticated`, `search_path=''` on `sync_user_keys_email()` + `get_server_date_ist()`. |
| 2026-12-11 | Docs sync (post-remediation): unified R2 `documents/{userId}/{uuid}.enc` layout; M2 `idx_*_user` indexes (8); `user_keys.email` + sync trigger (F7); `ON DELETE CASCADE` FKs everywhere; added `keepalive` + `notes_*` reserved tables, functions, `avatars` bucket; `supabase/migrations/` declared source of truth. |
