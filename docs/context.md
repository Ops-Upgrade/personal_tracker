# Personal Tracker — Project Context

> Handover file for agents and developers. Update after each major change.

---

## Overview

Personal tracker app for 1–3 trusted users to track expenses, tasks, and more.
No public signup — users are pre-created in Supabase dashboard.
Target deployment: Vercel with custom domain `personal.ops-upgrade.net`.
**Status: Live in production at [personal.ops-upgrade.net](https://personal.ops-upgrade.net) since 2026-08-10.**

---

## Stack & Versions (as of 2026-12-11)

| Tool               | Version  | Notes                                        |
|--------------------|----------|----------------------------------------------|
| Next.js            | 16.4.6   | App Router, `src/` directory                 |
| React / React DOM  | 19.3.1   |                                              |
| TypeScript         | ^5       | Strict mode                                  |
| Tailwind CSS       | ^4.3.2   | Via `@tailwindcss/postcss`                   |
| @ops-upgrade/auth-core | 3.0.2 | Auth + defense package: `createBrowserClient` / `createServerClient` / `getSessionForRequest` / `coreSignOut`, `/defense` rate-limit + login-ticket + reset-token helpers, `/ui` (`Navbar`, `ThemeSwitcher`) |
| @supabase/supabase-js | ^2.118.0 |                                        |
| @tiptap/*          | ^3.32.0  | Headless rich-text editor (`react`, `core`, `pm`, `starter-kit`, `highlight`, `text-align`, `text-style`) |
| hash-wasm          | 4.12.0   | Argon2id WASM. Used only in `primitives.ts` (exact-pinned) |
| @wrksz/themes      | ^0.9.7   | Theme provider (light/dark/system). Fixes React 19 hydration issues present in `next-themes`. |
| @aws-sdk/client-s3 | ^3.1158.0 | AWS S3 SDK for Cloudflare R2-compatible object storage |
| @aws-sdk/s3-request-presigner | ^3.1158.0 | Presigned URL generation for R2 direct upload/download |
| @upstash/ratelimit | ^2.0.8   | Rate limiting — used inside auth-core `/defense` (no direct `src/` imports) |
| @upstash/redis     | ^1.38.0  | Upstash REST client — used inside auth-core `/defense` |
| react-day-picker   | ^10.0.1  | `DatePicker` popover calendar |
| react-easy-crop    | ^6.2.2   | Avatar/image cropping |
| react-colorful     | ^5.8.0   | Color picker (media collections) |
| @dnd-kit/*         | core ^6.3.1, sortable ^10.0.0, utilities ^3.2.2 | Drag-and-drop media sorting (`SortableMediaGrid`) |
| dompurify          | 3.5.1    | Tiptap HTML sanitization (`src/lib/sanitizeHtml.ts`) |
| date-fns           | ^4.4.0   | Date utilities |
| lucide-react       | ^1.63.0  | Icon library |
| clsx               | ^2.1.1   | Class name utility |
| vitest             | ^5.0.5   | Test runner — `npm test` (hermetic Tier 1 unit tests); `npm run test:integration` (media Tier 2/3 against the real Supabase project as the dummy test user; gated behind gitignored `.env.test.local`, excluded from `npm test`) |
| vite               | ^8.3.5   | Test bundler |
| supabase           | 3.4.0    | Exact-pinned CLI `devDependency` for the `npm run db:*` migration workflow (no global CLI) |
| Node.js            | >=26.12.1 | `engines.node` in `package.json`            |

---

## Project Structure

src/
├── app/                        # Next.js App Router pages
│   ├── layout.tsx              # Root layout (consumes the per-request `x-nonce` CSP nonce)
│   ├── error.tsx               # Route-level error boundary
│   ├── global-error.tsx        # Root error boundary
│   ├── logout/
│   │   ├── page.tsx            # Logout page (clearDEK → coreSignOut)
│   │   └── resolveLogoutRedirect.ts
│   ├── (auth)/
│   │   ├── layout.tsx
│   │   ├── login/              # Public login page (+ LoginLogo)
│   │   └── forgot-password/    # Two-step recovery flow (recovery phrase → reset)
│   ├── (protected)/
│   │   ├── layout.tsx          # Server session check + Navbar + CryptoProvider
│   │   ├── dashboard/          # Landing page after login
│   │   ├── taskmanager/        # page/, completed/, notes/, all/, store/
│   │   ├── expense/            # page/, all/, store/
│   │   ├── education/          # page/, completed/, all/, store/
│   │   ├── medical/            # page/, all/, store/
│   │   ├── media/              # page/, collection/[id]/, collection/new_collection/, movie/[tmdb_id]/, tv/[tmdb_id]/ (+ tv/[tmdb_id]/episode/[season]/[episode]/)
│   │   ├── settings/
│   │   │   └── profile/        # Profile (avatar/name), change password, recovery-key regeneration
│   │   └── vault/              # layout.tsx + PIN gate; records/, passwords/, banks/ (+ banks/[bankId]/), documents/
│   ├── api/
│   │   ├── _helpers/
│   │   │   ├── apiNoStore.ts   # JSON responder with `Cache-Control: no-store` (D1-6)
│   │   │   └── sameOrigin.ts   # `assertSameOrigin` origin check (D1-12)
│   │   ├── auth/
│   │   │   ├── callback/       # OAuth/magic-link callback (exchangeCodeForSession)
│   │   │   ├── login-guard/    # Rate limiting + single-use login ticket (auth-core /defense)
│   │   │   ├── login-result/   # Ticket-bound login outcome recording
│   │   │   ├── recovery-data/  # Recovery key material + single-use reset token
│   │   │   └── reset-password/ # Reset flow with key-material rollback (D1-4)
│   │   ├── storage/            # R2 storage API routes (presigned URLs + delete)
│   │   │   ├── _helpers/auth.ts  # `getAuthenticatedUserId()` via auth-core + getClaims()
│   │   │   ├── upload/         # POST — presigned PUT (key: documents/{userId}/{uuid}.enc)
│   │   │   ├── download/       # POST — presigned GET
│   │   │   └── delete/         # POST — server-side DeleteObjectCommand
│   │   └── tmdb/               # TMDB proxy routes (search/details/discover/season + _helpers/headers.ts)
├── api/                        # Service layer (wraps Supabase SDK calls)
│   ├── auth/
│   │   ├── auth.ts             # login, logout, changePassword, getSession
│   │   ├── keys.ts             # user_keys CRUD (incl. recovery key upsert)
│   │   └── index.ts            # auth sub-barrel
│   ├── common/                 # Global API utilities
│   │   ├── documents.ts        # encrypted CRUD for global documents table
│   │   ├── encryptedFileStorage.ts # uploadFile/downloadFile/deleteFile (unified R2 documents/ prefix)
│   │   ├── fetchAllPaged.ts    # fetchAllPaged / fetchPaged pagination (D1-1)
│   │   └── tableWatermark.ts
│   ├── taskmanager/            # tasks.ts, notes.ts, index.ts
│   ├── expense/                # expenses.ts, index.ts
│   ├── education/              # educations.ts, index.ts
│   ├── medical/                # records.ts, index.ts
│   ├── media/                  # media.ts, collections.ts, tmdb.ts, handlers.ts, index.ts
│   ├── vault/
│   │   ├── vaultPin.ts         # Server Actions: verify/set/reset vault PIN
│   │   ├── vaultEntries.ts     # encrypted CRUD for vault_entries
│   │   └── index.ts            # vault sub-barrel
│   ├── serverDate.ts           # getServerDateIST() — client-side Intl.DateTimeFormat (no RPC)
│   └── index.ts                # Barrel export
├── components/                 # Reusable UI
│   ├── auth/                   # LoginForm, ForgotPasswordForm, ProfileForm, ChangePasswordForm, RecoveryKeySetupModal, RegenerateRecoveryKeyForm, profileMessages.ts
│   ├── layout/                 # Navbar wrapper, ThemeProvider
│   ├── common/                 # Shared primitives and generic pages
│   │   ├── Button.tsx          # Variant-based button (primary/secondary/danger/ghost)
│   │   ├── BoxContainer.tsx    # Standardized scrollable box wrapper
│   │   ├── DatePicker.tsx      # react-day-picker v10 popover (DD/MM/YYYY free-typing)
│   │   ├── DocPreviewPanel.tsx # Encrypted file preview panel (PDF/image)
│   │   ├── TileView.tsx        # Tile grid view for generic document store
│   │   ├── ViewToggle.tsx      # Toggle between list/tile views
│   │   ├── RichTextEditor.tsx  # Tiptap-powered global rich text area
│   │   ├── GenericViewPage.tsx # Generic "View All" page (pagination, virtualization, selection, sorting)
│   │   ├── GenericDomainPage.tsx # Generic domain shell (header, layout, loading state)
│   │   ├── GenericDomainModal.tsx # Schema-driven modal replacing all domain modals
│   │   ├── GenericDataGrid.tsx # Data grid with auto-sizing tracks + subgrid alignment + virtual rows
│   │   ├── columns.tsx         # Shared column factories (colPriority, colFiles, colRichtext, colDate)
│   │   ├── modalDomainConfig.ts # Domain modal dispatch config (incl. file upload/download)
│   │   ├── GenericMonthRow.tsx # 5-item preview row for month-grouped data
│   │   └── store/              # Global Document Store components (GenericStorePage, GlobalStoreView, BulkLinkModal, storeAdapters)
│   ├── taskmanager/            # TaskManagerView.tsx
│   ├── expense/                # ExpenseView.tsx
│   ├── education/              # EducationView.tsx, ActiveEducationsBox, CompletedEducationsBox, helpers.ts
│   ├── medical/                # MedicalView.tsx
│   ├── vault/                  # VaultProvider, VaultLockScreen, VaultPinSetup, VaultPinReset, VaultHeader, VaultHome, SecretField + records/passwords/banks/documents sections
│   └── media/                  # MediaView, CollectionFilterBar, CollectionModal, MediaGrid, MediaCard, TmdbAttribution, views/, pages/, shared/ (SortableMediaGrid/Item — @dnd-kit)
├── hooks/                      # Feature + shared hooks
│   ├── useVirtualRows.ts       # Virtualized row windowing (no third-party virtualizer)
│   ├── usePagedList.ts         # "Load more" pagination state
│   ├── useIndexedSearch.ts     # Client-side local search over IndexedDB haystacks
│   └── …                       # useSelection, useTableSort, useDeleteConfirm, per-feature hooks
├── lib/                        # Core utilities
│   ├── crypto/                 # Client-side encryption (see below)
│   │   ├── primitives.ts       # Web Crypto + Argon2id + `v1|` AAD envelope packing
│   │   ├── store.ts            # IndexedDB DEK persistence
│   │   ├── manager.ts          # High-level orchestrator (bootstrapCrypto, rewrapDEK, recovery phrases)
│   │   ├── CryptoProvider.tsx  # React context — DEK readiness gate + recovery-key enforcement
│   │   └── index.ts            # Barrel export
│   ├── r2/                     # Cloudflare R2 client (S3-compatible; `R2_BUCKET` export)
│   ├── search/                 # searchDb.ts, searchIndex.ts, haystacks.ts — IndexedDB search engine
│   ├── tmdb/                   # fetchTmdb.ts — TMDB fetch wrapper
│   ├── supabase-admin.ts       # createAdminClient() — service-role client (route handlers only)
│   ├── async.ts                # Async control-flow helpers (media write batching)
│   ├── constants.ts            # Session cookie options (NEXT_PUBLIC_COOKIE_DOMAIN / VERCEL_ENV)
│   ├── fileConstants.ts        # MAX_FILE_SIZE / ALLOWED_TYPES for storage helpers
│   ├── format.ts               # formatBytes / formatShortDate (only date formatter)
│   ├── sanitizeHtml.ts         # DOMPurify wrapper (sanitizeTiptapHtml)
│   ├── virtualRange.ts         # Pure windowing math for virtualized grids
│   ├── viewHelpers.ts          # sort comparators, stripHtml, trunc, getUniqueFileName, groupByStatus
│   └── …                       # useAuthBootstrap, useHashModal, useHashRouter, useLocalStorage, useQueryModal, utils, priorityColors, collectionThemes
├── routes/                     # Centralized route paths + config (ROUTES + API_PATHS)
├── types/                      # Shared TypeScript types
└── proxy.ts                    # Next.js proxy (auth guard, per-request CSP nonce, session refresh + cookie forwarding)
```

Root-level (not under `src/`):

- `supabase/migrations/` — versioned DDL/RLS/grants migrations (**source of truth for schema**; see `docs/schema.md`).
- `scripts/prepush-check.mjs` — pre-push security gate (npm audit, Shai-Hulud cross-check, gitleaks, remote migration check).
- `scripts/migrate-r2-to-documents.mjs` — one-off legacy R2 prefix migration (dry-run by default).

**Key conventions:**
- Components import from `@/api/` — never call Supabase directly.
- Route paths are constants in `@/routes/paths.ts` — no hardcoded strings.
- `proxy.ts` (not `middleware.ts`) — Next.js 16 renamed the convention.
- Auth session refresh uses `getClaims()` (not `getUser()` or `getSession()`).
- Supabase clients come from `@ops-upgrade/auth-core` (`createBrowserClient` / `createServerClient`) — never instantiate supabase-js or `@supabase/ssr` clients directly.
- Env var is `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (not legacy `ANON_KEY`).
- Database schema and RLS are documented in [`schema.md`](./schema.md); versioned DDL lives in `supabase/migrations/` (the source of truth).
- Crypto implementation plan and progress tracked in [`plans/PLAN-crypto.md`](./plans/PLAN-crypto.md).
- Task Manager feature plan and progress tracked in [`plans/PLAN-taskmanager.md`](./plans/PLAN-taskmanager.md).
- Expense Tracker feature plan and progress tracked in [`plans/PLAN-expense.md`](./plans/PLAN-expense.md).
- Education feature plan tracked in [`plans/PLAN-education.md`](./plans/PLAN-education.md).
- Medical Records + Global Document Store plan tracked in [`plans/PLAN-medical-records.md`](./plans/PLAN-medical-records.md).
- Global QoL (buttons, boxcontainer, date) plan in [`plans/PLAN-global_QOL.md`](./plans/PLAN-global_QOL.md).
- **All pages must be responsive** (laptop + mobile). Use Tailwind breakpoints (`sm`, `md`, `lg`) — no fixed-width layouts.
- UI preferences (view modes, sort state) are persisted via `useLocalStorage` hook — no server-side changes needed.

---

## Auth Architecture

- **Login only, no signup.** Users created manually in Supabase dashboard.
- **Cookie-based sessions** via `@ops-upgrade/auth-core` (not localStorage).
- **Persistent login** — cookies survive browser close/reopen.
- **Multi-device** — independent refresh tokens per device.
- **Cross-subdomain ready** — `NEXT_PUBLIC_COOKIE_DOMAIN` controls the cookie domain: `localhost` in dev, `.ops-upgrade.net` in production (dropped on preview deployments via `NEXT_PUBLIC_VERCEL_ENV`).
- **Proxy** runs `getSessionForRequest` (auth-core) on every request: refreshes the session, forwards refreshed session cookies onto redirects, and redirects unauthenticated users to `/login`.
- **Protected layouts** (app root + vault) validate the session server-side as defense-in-depth.
- **Login defense:** `/api/auth/login-guard` (rate limiting + single-use login ticket) then `/api/auth/login-result` (ticket-bound outcome recording) wrap every sign-in.
- **Logout** (`/logout`) clears the DEK from IndexedDB and signs out this device only.

---

## Client-Side Encryption (Crypto KMS)

- **Envelope encryption:** each user has a Data Encryption Key (DEK) wrapped by a password-derived Key Encryption Key (KEK).
- **KEK derivation:** Argon2id via `hash-wasm`.
- **DEK storage:** non-extractable CryptoKey persisted in IndexedDB (`personal-tracker-keys` / `dek-store`).
- **Supabase table:** `public.user_keys` holds salt + IV + wrapped DEK, a second DEK wrapping protected by a recovery phrase (`recovery_*` columns), vault-PIN lockout state, and a synced email — ciphertext only, the server never sees plaintext key material.
- **Login flow:** Supabase auth → `bootstrapCrypto(userId, password, email)` → DEK available in IndexedDB.
- **Logout flow:** `clearDEK(userId)` → IndexedDB wiped → `coreSignOut()` (this device only).
- **Session persistence:** `CryptoProvider` in protected layout checks DEK on mount; redirects to `/login` if missing and forces recovery-key setup on first access when none exists.
- **Change password:** `rewrapDEK` re-wraps DEK with new KEK, then `updateUser` changes Supabase auth password, with best-effort rollback (`new -> old`) if auth update fails.
- **Recovery key:** generated client-side as a recovery phrase (`generateRecoveryPhrase` → `setupRecoveryKey` → `user_keys.recovery_*`). `/forgot-password` derives the recovery KEK from the phrase and walks `/api/auth/recovery-data` (wrapped material + single-use reset token; deterministic dummy data for unknown emails) then `/api/auth/reset-password` (single-use token, new key material, admin password update with rollback of the key material on failure).
- **Data encryption (Phase 7):** complete and in production code paths. `encryptField(userId, plaintext, feature, rowId)` / `decryptField(userId, iv, data, feature, rowId)`. Field payloads are versioned envelopes — `v1|<aad-b64>|<ciphertext-b64>` — with GCM AAD bound to `feature|userId|rowId` (blobs: `v1|<aad-b64>|` + ciphertext, AAD `documents|userId|fileName`). Legacy `v0` rows decrypt without AAD and migrate lazily on rewrite.

---

## Security Headers & CSP

Two layers:

**Dynamic per-request nonce CSP (primary)** — built by `buildCsp()` in `src/proxy.ts`. Every request gets a fresh nonce (injected as the `x-nonce` request header, consumed by the root layout → `ThemeProvider`). Production directives: `default-src 'self'`; `script-src 'self' 'nonce-…' 'wasm-unsafe-eval' 'strict-dynamic'`; `style-src 'self' 'unsafe-inline'`; `connect-src 'self' https://*.supabase.co https://*.r2.cloudflarestorage.com`; `img-src 'self' blob: data: https://*.supabase.co https://image.tmdb.org`; `object-src 'none'`; `base-uri 'self'` (D1-11); `frame-ancestors 'none'`; `frame-src blob:`. Preview deployments add Vercel-live entries; dev relaxes `script-src`.

`'wasm-unsafe-eval'` is required for `hash-wasm` Argon2id WASM. This does NOT enable JS `eval()`. Do not remove it.

**Static headers** — `next.config.ts` `headers()` on all routes:

| Header | Value |
|--------|-------|
| X-Content-Type-Options | `nosniff` |
| X-Frame-Options | `DENY` |
| Referrer-Policy | `strict-origin-when-cross-origin` |
| Strict-Transport-Security | `max-age=63072000; includeSubDomains` |
| Permissions-Policy | `camera=(), microphone=(), geolocation=()` |

Production builds also strip `console.*` except `console.error` (`removeConsole: { exclude: ["error"] }` in `next.config.ts`).

---

## Environment Variables

Names and purposes only — real values live in gitignored `.env.local` / `.env.test.local` / `supabase/.env.local` and on Vercel; never commit them.

| Variable                              | Purpose |
|---------------------------------------|---------|
| `NEXT_PUBLIC_SUPABASE_URL`            | Supabase project URL (admin client, avatar URLs, integration tests) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`| Supabase publishable API key (NOT the legacy `ANON_KEY`) |
| `NEXT_PUBLIC_COOKIE_DOMAIN`           | Session cookie domain (`localhost` dev, `.ops-upgrade.net` prod) |
| `NEXT_PUBLIC_VERCEL_ENV`              | Preview detection (drops the cookie domain on previews) |
| `SUPABASE_SECRET_KEY`                 | Service-role key for `src/lib/supabase-admin.ts` — server-only, RLS-bypassing admin client |
| `R2_ACCOUNT_ID` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | Cloudflare R2 credentials for `src/lib/r2/client.ts` (server-only, required) |
| `R2_BUCKET_NAME`                      | R2 bucket name (server-only, default `personal-tracker`) |
| `TMDB_API_KEY`                        | Server-only TMDB API key for the `/api/tmdb/*` proxy routes |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Upstash Redis backing the auth-core `/defense` rate limiters |
| `LOGIN_TICKET_SECRET`                 | Login ticket signing secret, consumed by `@ops-upgrade/auth-core` |
| `TEST_USER_EMAIL` / `TEST_USER_PASSWORD` | Dummy integration-test user (gitignored `.env.test.local`) |
| `VERCEL_ENV` / `NODE_ENV`             | Deployment context (CSP branches in `proxy.ts`, cookie `secure`, origin checks) |

---

## Milestones

| Date       | What                                                        |
|------------|-------------------------------------------------------------|
| 2026-02-08 | Project scaffolded. Login + dashboard pages built. Auth flow complete (proxy, session refresh, persistent cookies). |
| 2026-04-11 | Crypto KMS: Phases 1–6, 8–9 complete. `user_keys` table + RLS, full crypto module (`src/lib/crypto/`), login/logout integration, CryptoProvider, change password flow, security headers. Phase 7 (data encryption wrappers) deferred until first feature table. Phase 10 (manual testing) pending. |
| 2026-04-12 | Crypto Phase 7 completed and verified via Task Manager feature integration (encrypted `tasks` + `notes` tables). API layer refactored into feature subdirectories (`src/api/auth/*`, `src/api/taskmanager/*`). |
| 2026-04-12 | Task Manager feature F1.1–F1.10 completed: `/taskmanager` route, modular UI components, active/completed dual views, hash-modals, task/note CRUD, dashboard-tile entry integration, responsive + loading/error polish. |
| 2026-04-12 | Password change flow hardened with best-effort key rollback if Supabase auth update fails after DEK re-wrap. |
| 2026-06-22 | Expense Tracker plan drafted (`plans/PLAN-expense.md`). Minor navbar/layout visual polish. |
| 2026-06-23 | Expense Tracker feature F2.1–F2.10 completed: `/expense` route, `expenses` table + RLS, encrypted CRUD API layer (`src/api/expense/`), 6 UI components (`ExpenseView`, `MonthRow`, `ExpenseTable`, `ExpenseModal`, `FullMonthModal`, `YearDropdown`), year-grouped calendar view with 12 month rows, inline expand/retract with 5-item preview, hash-based full-month modal, create/edit/delete with `ConfirmDialog`, ₹ formatting, dashboard tile integration, responsive layout, loading/error states. |
| 2026-07-01 | Expense Tracker: month rows layout changed from vertical stack to 2-column grid (`lg:grid-cols-2`). Task Manager bug fix: fixed past-year tasks showing in current year section + server-side year fetching. |
| 2026-07-02 | Expense Tracker invoice file upload completed: Added client-side encrypted file uploads for expense attachments, storage bucket RLS, and inline previews. |
| 2026-07-06 | Global QoL improvements: Global `Button` component + variants, `BoxContainer` for uniform scrollable areas, `useLocalStorage` hook for persisting UI prefs (view modes, sort state). Expense Table columns now have sort indicators. |
| 2026-07-06 | Light/Dark/System theme switch added: `@wrksz/themes` + `lucide-react` installed, `ThemeProvider` + `ThemeSwitcher` components, Navbar integration, CSS updated to `.dark` class selector. |
| 2026-07-06 | IST date integration: `serverDate.ts` (`getServerDateIST`) replacing `serverYear.ts`, Navbar displays current IST date, current month highlighted in Task Manager + Expense views, modals pre-fill today's date. |
| 2026-07-07 | Education feature plan drafted (`plans/PLAN-education.md`). `educations` + `certificates` tables + RLS + `certificates` storage bucket created in Supabase. |
| 2026-07-08 | Education Manager feature completed: `/education` route (3-box layout: Active, Completed, Certificate Store), `/education/store` sub-page (tile view), encrypted CRUD for educations + certificates, multi-file certificate upload/download with `DocPreviewPanel` and `TileView`, full modal flows for Education + Certificate + Certificate Store. Dashboard tile integration. |
| 2026-07-12 | Migrated file storage from Supabase Storage to Cloudflare R2. Added `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`, R2 client singleton (`src/lib/r2/`), presigned-URL API routes (`src/app/api/storage/`), rewrote `encryptedFileStorage.ts` to use R2 via API routes. Removed all `supabase.storage` SDK calls. Updated CSP, docs, and UI text. |
| 2026-07-13 | Medical Records, Global Document Store & Rich Text Editor completed: Extracted Store out of Education into reusable `documents` table + global components. Tiptap Rich Text Editor integrated into Task, Expense, Education, and new Medical domains. Built `/medical` feature route with `MedicalModal` and `MedicalView`. |
| 2026-07-15 | Media Tracker feature completed: `/media` route, `media` + `media_collections` tables (HLD documented in schema.md), 4 TMDB proxy routes (`/api/tmdb/*`), encrypted CRUD API layer (`src/api/media/`), 12 UI components (MediaView orchestrator, DefaultView with Watching/Unwatched/Watched lanes, CollectionView, DiscoverView with TMDB search, MoviePage, TvSeriesPage with episode matrix, EpisodePage, CollectionDetailPage, MediaCard with inline status/rating, CollectionModal with color picker, CollectionFilterBar, TmdbAttribution), dashboard tile integration (violet), `next.config.ts` TMDB image domain + CSP update, StarRating common component. |
| 2026-07-24 | Vault feature completed: `/vault` route with PIN-protected access, server-side Argon2id PIN hashing with brute-force protection, 4 sub-sections (Personal Records, Password Manager, Bank Manager, Document Vault), `vault_entries` encrypted table + RLS, vault storage bucket folder, 2×2 gray-themed dashboard tile replacing Analytics placeholder, brief navigation-away grace period. |
| 2026-08-09 | Global Architecture Refactor: Eliminated structural duplication by standardizing list views, store views, main domain shells, media details, and modals into generic composable components (`GenericViewPage`, `GenericStorePage`, `GenericDomainPage`, `GenericMediaPage`, `GenericDomainModal`). Replaced domain-specific modals and duplicate list pages. Added `/all` query-param-driven routes for Task Manager, Education, Expense, and Medical domains. |
| 2026-08-10 | **App deployed to production** at `personal.ops-upgrade.net` on Vercel. All env vars set, redirect URLs configured in Supabase Auth, user accounts created. |
| 2026-08-15 | Column Definition Deduplication (per `plans/note-column-deduplication.md`): Added shared column factories in `common/columns.tsx` (`colPriority`, `colFiles`, `colRichtext`, `colDate`); domain configs export atomic columns composed from them; all widgets/pages assemble per-view arrays from atoms. Date formatting consolidated into `lib/format.ts` `formatShortDate` (timezone-safe); local copies deleted everywhere. |
| 2026-08-16 | Media Manager Stage 11 complete: vitest test suite introduced in three tiers — Tier 1 (35 hermetic unit tests, `src/api/media/__tests__/`), Tier 2 (29 DB integration tests against a dummy test user, `npm run test:integration`, gated behind `.env.test.local`), Tier 3 (5 collection-independence tests). Handler logic extracted to `handlers.ts`. |
| 2026-08-17 | Cross-cutting QoL fixes: "Unscheduled" bucket for dateless items added across all domain views; `DataListView.tsx` extracted for shared bulk selection; selection checkboxes + bulk-delete action bar added to all 6 list pages; `formatShortDate` switched to Indian DD/MM/YY; newest-5 previews fixed; `/all` pages get default sort state; expense total metric added to `/expense/all`. |
| 2026-08-18 | Dateless records: removed required-date guardrails on expense/medical; "Unscheduled" month filter shows dateless records. Native `<input type="date">` replaced with `common/DatePicker.tsx` (DD/MM/YYYY free-typing, react-day-picker v10 popover, clear button). Priority grouped views now have working sort headers. |
| 2026-08-22 | Global Refactor Stage 7 Pass 1: `GenericViewPage` rewritten to accept raw data and internally own the year dropdown (URL-synced), month filtering, 3-state sort, selection checkboxes + bulk delete, and declarative `ColumnToken` cells. All 7 list routes gutted to ~40-line configs; route-level `useSelection`/`useTableSort` call sites deleted. |
| 2026-08-22 | Global Refactor Stage 7 Pass 2: `GenericStorePage` rewritten as a self-contained smart component with a domain adapter registry (`common/store/storeAdapters.ts`). Internally owns data loading, CRUD, modal instantiation, search bar, and view toggle. All 9 store routes gutted to ~25-line declarative configs. |
| 2026-08-23 | Global Refactor Stage 7 Pass 3: `GenericDomainModal` upgraded to a fully self-contained engine with form state, deep dirty checking, file staging queues, and automatic save routing via `common/modalDomainConfig.ts`. The 10 legacy domain modal wrappers deleted. All adopting views/routes migrated to the declarative `target` API. |
| 2026-08-23 | Global Refactor Stage 7 Pass 4: `GenericDomainPage` upgraded to the dashboard engine — internally owns year dropdown + strict year filtering (fixes all-years gap), month bucketing with Unscheduled, priority/month/multi views, and masonry layout. `renderBody` closures banned; `GenericActiveBox` and domain active-box wrappers deleted. The 4 dashboards gutted to declarative config. |
| 2026-08-23 | Tier 1 test suite extended to all Stage 7 layers: `viewHelpers.test.ts` (all 8 exports — sort comparators, `stripHtml`, `trunc`, `getUniqueFileName`, `groupByStatus`), `storeAdapters.test.ts` (all 9 domain keys — dispatch, capability flags, `modalInitialData` plaintext hygiene), `storage/routes.test.ts` (R2 auth guard, folder allowlist, UUID filename validation, user-scoped `{folder}/{userId}/{file}` path enforcement on upload/download/delete). `stripHtml` entity decode order fixed (`&amp;` last to prevent `&amp;lt;` double-decode). 247 tests total. No source bugs surfaced. |
| 2026-08-23 | Tier 1 crypto test suite added covering all of `src/lib/crypto/primitives.ts` and `manager.ts`: IV uniqueness (10,000 calls, zero collisions), AES-GCM tamper detection, wrong-key rejection, encrypt/decrypt + blob round-trips, wrap/unwrap with extractable flag, `rewrapDEK` atomicity (Supabase failure leaves IndexedDB untouched; wrong old password blocked before any write). Argon2id mocked with FNV-1a stand-in (password/salt-sensitive) to correctly exercise wrong-password rejection. 285 tests total. No source bugs surfaced. |
| 2026-12-08 | Security hardening rollout (`fix/security-cleanup`, PR #102): `@ops-upgrade/auth-core` 3.x integration (`createBrowserClient`/`createServerClient`, `getSessionForRequest`, `/defense` helpers, `/ui` components), recovery-key setup + `/forgot-password` two-step reset with reset-token rollback, `/api/auth/login-guard` + `/api/auth/login-result` ticket flow, crypto AAD binding (`v1|` envelopes) with legacy `v0` fallback parsing, cumulative vault-PIN lockout on `user_keys`, `error.tsx`/`global-error.tsx`, `.githooks/pre-push` + `scripts/prepush-check.mjs` (npm audit, Shai-Hulud compromised-package cross-check, gitleaks, remote migration check), CSP tightening (`object-src 'none'`, `base-uri 'self'`, per-request nonce), `removeConsole` keeps `console.error` in production, opaque auth/profile errors (`profileMessages.ts`), `/auth/login` redirect fix, `src/lib/supabase/` removed in favor of auth-core, public `SECURITY.md` + `/security` page removed in favor of private ops docs (`docs/security/`). |
| 2026-12-11 | Data audit remediation (`fix/data-remediation`): Supabase migrations baseline captured (`supabase/migrations/`) + `user_id` lookup indexes (8 `idx_*_user`) + grants/RLS hardening (14 user tables `TO authenticated` with `WITH CHECK`, `anon` revoked, DML-only `authenticated`, `search_path=''` functions); `fetchAllPaged`/`fetchPaged` pagination with "Load more" (`/all` views); `Cache-Control: no-store` API helper; `assertSameOrigin` origin checks; proxy redirect cookie forwarding; unified R2 `documents/{userId}/{uuid}.enc` prefix (legacy prefixes migrated via `scripts/migrate-r2-to-documents.mjs`); virtualized grids (`useVirtualRows` + `virtualRange.ts`), concurrent media saves, client-side local search (`lib/search/` + `useIndexedSearch`); operational policy docs (`docs/security/`: key management, zero-knowledge scope, ASVS 14.3.3 deviation, backup/restore, retention & orphan-R2 sweep). |

---

## What's Not Built Yet

- Session management UI (global sign-out / device revocation) — designed in `docs/plans/PLAN-auth-architecture.md`, not implemented; sign-out today is device-local only.
- Trusted Types CSP (`require-trusted-types-for 'script'`) — blocked by Tiptap's `injectCSS` innerHTML write; see the comment in `src/proxy.ts` `buildCsp()` for the exact unblock path.
- Logout does not clear the D2-3 client search IndexedDB (`personal-tracker-search`) — known follow-up, documented in `docs/security/asvs-14.3.3-deviation.md` §5 and `docs/security/zero-knowledge-scope.md` §3.
- Client access for the reserved `notes_*` tables (notes overhaul) — schema exists in migrations; the in-flight `notes-overhaul` branch needs a `main` re-merge before the client fetches land.
- Argon2id `deriveKEK` timing benchmark on slowest device not formally recorded (Phase 10 item — login feels responsive in production)

---

## Production Deployment

**Live at:** `personal.ops-upgrade.net` (Vercel, since 2026-08-10)

- Env vars set on Vercel (`PUBLISHABLE_KEY`, `COOKIE_DOMAIN=.ops-upgrade.net`)
- Build Command: `npm run build` (pins `next build --webpack`; avoids Turbopack divergence)
- Redirect URLs configured in Supabase Auth settings
- Custom domain added in Vercel project settings
- User accounts created in Supabase dashboard
