# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Quick reference

- **Dev server:** `npm run dev` (uses `--webpack` for Next.js 16 Webpack fallback)
- **Build:** `npm run build` (also `--webpack` — Next 16 Turbopack dev mode does not emit Tailwind variant rules, so the Webpack fallback is mandatory for both)
- **Lint:** `npm run lint` (ESLint 9 with `eslint-config-next`)
- **Tests:** `npm test` (vitest, config `vitest.config.mts`) — Tier 1 pure-function unit tests (hermetic, `vi.mock`ed Supabase/crypto). `npm run test:integration` (config `vitest.integration.config.mts`) — media Tier 2/3 suites against the REAL Supabase project as the dummy test user (credentials in gitignored `.env.test.local`; fails fast if absent; excluded from `npm test`; per-test teardown wipes only the dummy user's rows). See `docs/plans/PLAN-mediamanager.md` Stage 11. Component tests exist for the generic engines: `GenericDomainModal` and `DatePicker` run under jsdom via per-file `// @vitest-environment jsdom` pragmas (no config change), using `@testing-library/react` + `user-event` with plain assertions (no jest-dom). JSX in tests requires the `.tsx` extension (Oxc parses JSX only in `.tsx`); `@vitejs/plugin-react` is NOT required. Still verify complex UI changes by driving the UI (`npm run dev`).
- **Pre-push gate:** `.githooks/pre-push` (npm audit + compromised-package cross-check + gitleaks on config/env/`supabase/` changes + remote migration check when pushing `supabase/migrations/` to `main`). Enable once per clone: `git config core.hooksPath .githooks`.
- **Database CLI:** `supabase` is pinned in `devDependencies` (installed by `npm ci`, no global CLI required). Remote dry-runs and pushes are **local-only** (no CI secret holds `SUPABASE_ACCESS_TOKEN`). One-time credential setup per developer: `npx supabase login` (prefer an expiring, project-scoped `sbp_fc...` token — or set `SUPABASE_ACCESS_TOKEN` in gitignored `supabase/.env.local`), `npx supabase link --project-ref <ref>`, and set `SUPABASE_DB_PASSWORD` in `supabase/.env.local`.

## Essential docs (read first)

- **[`docs/context.md`](docs/context.md)** — stack, architecture, auth flow, crypto KMS, milestones, conventions, deployment checklist. **Always read this before planning work.**
- **[`docs/schema.md`](docs/schema.md)** — Supabase tables, columns, DDL, RLS policies, storage buckets. **Always read this before touching DB/DAL code.**
- **[`docs/security/`](docs/security/)** — operational security policies: key management, zero-knowledge scope, ASVS 14.3.3 deviation, backup/restore, retention & orphan-R2 sweep.
- **[`docs/plans/`](docs/plans/)** — feature-specific plans (`PLAN-crypto.md`, `PLAN-taskmanager.md`, `PLAN-expense.md`, `PLAN-education.md`, `PLAN-medical-records.md`, `PLAN-mediamanager.md`, `PLAN-vault.md`, `PLAN-global_QOL.md`). Read the relevant plan before working on a feature. Completed plans stay as historical design notes — verify current behavior against the live code before following their instructions.

**Do NOT edit `docs/context.md` or `docs/schema.md`.** Only the planner agent updates them. Always read them before planning work; if they look stale or wrong, report it to the user/planner — never edit them yourself. Invited teammates and their agents: flag doc drift in PR descriptions. Direct doc updates happen only on dedicated `docs/*` sync branches (like `docs/repo-catchup`), which get owner review via `.github/CODEOWNERS`.

## Architecture patterns you won't see from a single file

### Encrypted blob convention

Every feature table (`tasks`, `notes`, `expenses`, `educations`, `documents`, `medical_records`, `media`, `media_collections`, `vault_entries`) has the same shape: `id`, `user_id`, `iv`, `data`, `created_at`. The `iv` + `data` columns hold the AES-GCM-encrypted JSON payload. **No plaintext business columns** — the only exceptions are `vault_entries.section` (plaintext `'records'|'passwords'|'banks'` for section-scoped queries) and `vault_entries.updated_at`. `user_keys` is separate: it stores the wrapped DEK plus recovery/PIN metadata, not feature data. The API layer (`src/api/<feature>/`) encrypts on write and decrypts on read via `encryptField`/`decryptField` from `src/lib/crypto/`. Components never call Supabase directly — they go through the API layer.

### Auth & session flow

All Supabase clients come from `@ops-upgrade/auth-core` — never instantiate supabase-js clients directly. The package provides `createBrowserClient` (client components + API layer), `createServerClient` (server components + route handlers), `getSessionForRequest` (proxy), `coreSignOut`, `/defense` server helpers (`createLoginGuard`, `ipLimiter`, `emailLimiter`, `mintLoginTicket`/`consumeLoginTicket`, `generateResetToken`/`consumeResetToken`, …), and `/ui` components (`Navbar`, `ThemeSwitcher`).

1. `proxy.ts` (NOT `middleware.ts` — Next.js 16 renamed the convention) runs on every request and calls `getSessionForRequest(request)`, which validates the JWT signature against Supabase public keys via `getClaims()` (invalid sessions clear the `sb-*` cookies). Never use `getUser()` or `getSession()` for auth decisions.
2. `(protected)/layout.tsx` and `(protected)/vault/layout.tsx` do a second server-side session check (`getClaims()`) as defense-in-depth.
3. `CryptoProvider` (React context in protected layout) verifies the DEK exists in IndexedDB; redirects to `/login` if missing, and forces recovery-key setup on first access when none exists.
4. Login wraps sign-in with `/api/auth/login-guard` (rate limit + single-use ticket) and `/api/auth/login-result` (ticket-bound outcome recording), then `bootstrapCrypto(userId, password, email)` derives the KEK → unwraps the DEK → persists it in IndexedDB.
5. Logout (`/logout`) runs `clearDEK(userId)` then `coreSignOut()` — this device only.

### Route convention

All route paths are constants in `@/routes/paths.ts` (`ROUTES.LOGIN`, `ROUTES.DASHBOARD`, etc.). Never hardcode path strings in links or `router.push()` calls.

### Feature structure pattern

Every feature follows the same layered pattern:
```
src/api/<feature>/      # Service layer (wraps Supabase SDK, handles encryption)
src/components/<feature>/ # UI components + helpers.ts
src/app/(protected)/<feature>/  # Page route(s)
```

### Client-side encryption (crypto KMS)

- **Envelope encryption:** DEK (AES-GCM key) wrapped by password-derived KEK (Argon2id via `hash-wasm`). KDF parameters are deliberate — do not tune them without the planner.
- **AAD binding:** every encrypted field payload is a versioned envelope — `v1|<aad-b64>|<ciphertext-b64>` — with GCM AAD bound to `feature|userId|rowId` (blobs: `v1|<aad-b64>|` header + ciphertext, AAD `documents|userId|fileName`). Legacy `v0` rows decrypt without AAD and migrate lazily on rewrite.
- **DEK storage:** non-extractable `CryptoKey` in IndexedDB (`personal-tracker-keys` / `dek-store`).
- **Login flow:** `bootstrapCrypto(userId, password, email)` → DEK ready in IndexedDB.
- **Logout flow:** `clearDEK(userId)` → `coreSignOut()` (this device only).
- **Change password:** `rewrapDEK` wraps DEK with new KEK → `updateUser` changes auth password, with best-effort rollback if auth update fails.
- **Recovery key:** generated client-side as a recovery phrase (`generateRecoveryPhrase` → `setupRecoveryKey`), stored as `recovery_*` columns on `user_keys` — a second DEK wrapping protected by the phrase. `/forgot-password` walks a two-step flow through `/api/auth/recovery-data` (wrapped material + single-use reset token; deterministic dummy data for unknown emails) and `/api/auth/reset-password` (token consumption, new key material, admin password update with **rollback of the key material if the auth update fails** — D1-4). `/settings/profile` offers regeneration.
- **Vault PIN:** cumulative lockout state lives on `user_keys` (`vault_failed_attempts`, `vault_last_failed_at`, `vault_locked_out`); lockouts clear only via PIN reset re-authenticated by password. Thresholds are deliberate — do not tune them without the planner.
- **Module:** `src/lib/crypto/` — `primitives.ts` (Web Crypto + Argon2id + envelope packing), `store.ts` (IndexedDB), `manager.ts` (orchestrator), `CryptoProvider.tsx` (React context gate).

### Storage bucket pattern

All feature file uploads (invoices, certificates, medical files, vault documents, global documents) are client-side encrypted with the DEK before upload. Files are stored in Cloudflare R2 (`personal-tracker` bucket) under one unified prefix: `documents/{userId}/{uuid}.enc`. The object key is built **server-side** in `src/app/api/storage/upload/route.ts` from the session `userId` (JWT-verified via `getClaims()`) — callers cannot choose a folder, and the filename must match the UUID `.enc` format. The client gets presigned URLs from the storage API routes (`/api/storage/upload`, `/api/storage/download`, `/api/storage/delete`; PUT/GET signed via `@aws-sdk/s3-request-presigner`, server-side delete via `DeleteObjectCommand`). Files are stored as `application/octet-stream` with `.enc` extension; encryption uses AAD bound to `documents|{userId}|{fileName}`. Metadata (filename, MIME, IV) is stored inside the parent record's encrypted `data` blob. Legacy `expenses/`/`certificates/`/`vault/` prefixes were migrated under `documents/` via `scripts/migrate-r2-to-documents.mjs`.

### UI conventions

- `Button` component (`src/components/common/Button.tsx`) with variants: `primary`, `secondary`, `danger`, `ghost`. Use it instead of raw `<button>`.
- `BoxContainer` (`src/components/common/BoxContainer.tsx`) for standardized scrollable boxes.
- `useLocalStorage` hook for persisting UI preferences (view modes, sort state).
- All pages must be responsive — use Tailwind breakpoints (`sm`, `md`, `lg`), no fixed-width layouts.
- Theme: `@wrksz/themes` with `.dark` class selector; `ThemeSwitcher` in Navbar.
- Data tables: `GenericDataGrid` renders all domain tables. Column widths come from `ColumnDef.sizing` — `"fixed"` gets `minmax(max-content, var(--fixed-expand))` (content-fit on mobile; expands by one `fr` share from the `md` breakpoint up so leftover space spreads evenly between every column) and `"flex"` gets `minmax(1ch, weightFr)` (names, descriptions, providers; CSS ellipsis truncates, never shrinks below one character). `--fixed-expand` (`0fr` → `1fr` at 768px) lives in `globals.css`. Header and rows are CSS Grid **subgrids** of one outer grid, so tracks are sized across all rows at once and can never drift. Never hand-roll `grid-cols-12`/`col-span-*` math for tables — there is no breakpoint arithmetic to maintain. The grid's outermost container keeps `w-full min-w-0` so the grid can never widen the page beyond its parent.
- Richtext cells: description/reason/diagnosis columns store Tiptap HTML. Always render them through `stripHtml()` from `@/lib/viewHelpers` so tags like `<p>` never leak into table cells; CSS ellipsis (not `trunc()`) handles length.
- Column factories: shared column concepts (priority badge, files count, richtext, date) are built ONLY in `src/components/common/columns.tsx` (`colPriority`, `colFiles`, `colRichtext`, `colDate`). Domain configs export atoms composed from them (e.g. `TASK_PRIORITY`), and widgets/pages assemble per-view arrays from atoms — never re-declare a column's render/sizing/align inline. Date rendering goes through `formatShortDate` from `@/lib/format` (the only date formatter in the codebase).
- Virtualization: long lists render through `useVirtualRows` (`src/hooks/useVirtualRows.ts`) backed by pure windowing math in `src/lib/virtualRange.ts` — no third-party virtualizer library.

### Date handling

Use `getServerDateIST()` from `src/api/serverDate.ts` to get the current IST calendar date — computed client-side via `Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" })` (no RPC; session-cached, reset with `resetServerDateCache()`). Don't use `new Date()` directly for "today" in feature logic — the user may be in a different timezone than the server.

### CSP considerations

`'wasm-unsafe-eval'` is required in the script-src directive for `hash-wasm` Argon2id. This does NOT enable JS `eval()`. Do not remove it.
- **Third-party scripts: SRI or nothing (D2-4).** The strict CSP trusts only `'self'` + per-request nonces. Any future third-party script must be pinned with SRI (`integrity` + `crossorigin`) or not added at all — an unpinned CDN script would be both a supply-chain and a CSP-model violation.
- **Trusted Types are a known target, not yet enabled (D2-4).** `require-trusted-types-for 'script'` is blocked by Tiptap's `injectCSS` innerHTML write; see the comment in `src/proxy.ts` `buildCsp()` for the exact unblock path.
- **No raw HTML sinks.** Never add `innerHTML` / `dangerouslySetInnerHTML` / `insertAdjacentHTML` / `document.write` to app code — `src/lib/__tests__/htmlSinks.test.ts` pins this. Any future path that renders Tiptap HTML as HTML must go through `sanitizeTiptapHtml()` from `@/lib/sanitizeHtml` (DOMPurify allowlist).

### Key env vars

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL (admin client, avatar URLs, integration tests) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable API key (note: NOT `ANON_KEY`) |
| `NEXT_PUBLIC_COOKIE_DOMAIN` | Session cookie domain: `localhost` in dev, `.ops-upgrade.net` in prod |
| `NEXT_PUBLIC_VERCEL_ENV` | Preview detection (drops the cookie domain on preview deployments) |
| `SUPABASE_SECRET_KEY` | Service-role key for `src/lib/supabase-admin.ts` — server-only, RLS-bypassing admin client |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Cloudflare R2 credentials for `src/lib/r2/client.ts` (server-only, required) |
| `R2_BUCKET_NAME` | R2 bucket name (server-only, default `personal-tracker`) |
| `TMDB_API_KEY` | Server-only TMDB API key for the `/api/tmdb/*` proxy routes |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Upstash Redis backing the auth-core defense checks (login guard / rate limiting) |
| `LOGIN_TICKET_SECRET` | Login ticket signing secret, consumed by `@ops-upgrade/auth-core` |
| `TEST_USER_EMAIL`, `TEST_USER_PASSWORD` | Dummy integration-test user (gitignored `.env.test.local`) |
| `VERCEL_ENV`, `NODE_ENV` | Deployment context (CSP branches in `proxy.ts`, cookie `secure`, origin checks) |

## Common tasks

### Adding a new feature table

Treat the Supabase Dashboard SQL/Table editor as **read-only for schema** — all DDL and RLS changes must go through versioned files in `supabase/migrations/`.

1. Create a migration with `npm run db:new <name>` and write the table DDL using the standard encrypted-blob shape (`id UUID PK`, `user_id UUID FK → auth.users ON DELETE CASCADE`, `iv TEXT`, `data TEXT`, `created_at TIMESTAMPTZ`) with `ENABLE ROW LEVEL SECURITY`, a `TO authenticated` policy (`USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)`), an `anon` privilege revoke, and the lookup index (`CREATE INDEX IF NOT EXISTS idx_<table>_user ON <table>(user_id, created_at DESC, id DESC)`) — all in the same migration (D2-5). **Never fix a `42501` permission error with `GRANT ALL`** — grant the least privilege the task actually needs (D2-5).
2. Validate locally before touching remote: `npm run db:reset` (recommended, requires local Docker) → `npm run db:dry-run` → `npm run db:push` → `npm run db:status`.
3. Create `src/api/<feature>/<feature>.ts` with encrypted CRUD functions.
4. Create `src/api/<feature>/index.ts` barrel export.
5. Flag `docs/schema.md` / `docs/context.md` updates for the planner (do not edit them directly).

### Linking file storage to a feature

1. All features share one unified R2 prefix — `documents/{userId}/{uuid}.enc`. The key is built server-side in `src/app/api/storage/upload/route.ts` from the session `userId`; there are no per-feature folders and no `allowedFolders` list.
2. Use the shared helpers in `src/api/common/encryptedFileStorage.ts` (`uploadFile`, `downloadFile`, `deleteFile`) — they handle DEK encryption (AAD-bound to `documents|{userId}|{fileName}`), the presigned-URL round trip, and file metadata. Do not re-implement per-feature storage modules.
3. Include file metadata (filename, IV, MIME) inside the parent record's encrypted `data` blob.
4. No RLS policies needed — access control is enforced by the Next.js API routes via the session (`getAuthenticatedUserId()` → `getClaims()`).

### New data & API module requirements (D1 remediation patterns)

- **Pagination:** any list that can grow past a page must use `fetchAllPaged` / `fetchPaged` from `src/api/common/fetchAllPaged.ts` (D1-1) — Supabase silently truncates results at 1,000 rows. List pages use `fetchPaged` with "Load more".
- **API responses:** JSON from API routes goes through the no-store helper in `src/app/api/_helpers/apiNoStore.ts` (D1-6); `/api/auth/*` redirects set `Cache-Control: no-store` too.
- **Origin checks:** routes that mutate or return sensitive data must call `assertSameOrigin` from `src/app/api/_helpers/sameOrigin.ts` (D1-12) before doing any work.
- **Node:** `engines.node` is `>=26.12.1` — keep local Node on a current 26.x before running dev/build.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
