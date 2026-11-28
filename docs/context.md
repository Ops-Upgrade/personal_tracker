# Personal Tracker — Project Context

> Handover file for agents and developers. Update after each major change.

---

## Overview

Personal tracker app for 1–3 trusted users to track expenses, tasks, and more.
No public signup — users are pre-created in Supabase dashboard.
Target deployment: Vercel with custom domain `personal.ops-upgrade.net`.
**Status: Live in production at [personal.ops-upgrade.net](https://personal.ops-upgrade.net) since 2026-08-10.**

---

## Stack & Versions (as of 2026-07-08)

| Tool               | Version  | Notes                                        |
|--------------------|----------|----------------------------------------------|
| Next.js            | 16.2.10  | App Router, `src/` directory                 |
| React              | 19.2.3   |                                              |
| TypeScript         | ^5       | Strict mode                                  |
| Tailwind CSS       | ^4       | Via `@tailwindcss/postcss`                   |
| @supabase/ssr      | ^0.8.0   | Replaces deprecated `auth-helpers`           |
| @supabase/supabase-js | ^2.95.3 |                                           |
| @tiptap/react      | ^3.27.3  | Headless rich-text editor core               |
| @tiptap/starter-kit| ^3.27.3  | Basic rich-text formatting extensions        |
| hash-wasm          | ^4.12.0  | Argon2id WASM (~11 KB). Used only in `primitives.ts` |
| @wrksz/themes      | ^0.9.7   | Theme provider (light/dark/system). Fixes React 19 hydration issues present in `next-themes`. |
| @aws-sdk/client-s3 | ^3.1085.0 | AWS S3 SDK for Cloudflare R2-compatible object storage |
| @aws-sdk/s3-request-presigner | ^3.1079.0 | Presigned URL generation for R2 direct upload/download |
| lucide-react       | ^1.23.0  | Icon library (Sun/Moon for theme toggle, etc.) |
| Node.js            | 22+      | Required by Next.js 16                       |
| clsx               | ^2.1.1   | Class name utility                           |
| vitest             | ^4.1.10  | Test runner — `npm test` (hermetic Tier 1 unit tests); `npm run test:integration` (media Tier 2/3 against the real Supabase project as the dummy test user; gated behind gitignored `.env.test.local`, excluded from `npm test`) |

---

## Project Structure

src/
├── app/                        # Next.js App Router pages
│   ├── (auth)/login/           # Public login page
│   ├── (protected)/            # Auth-guarded pages
│   │   ├── layout.tsx          # Session check + Navbar + CryptoProvider
│   │   ├── dashboard/          # Landing page after login
│   │   ├── taskmanager/        # Task manager feature page
│   │   │   ├── all/            # Generic View All page for tasks
│   │   │   ├── completed/
│   │   │   ├── notes/
│   │   │   └── store/
│   │   ├── expense/            # Expense tracker feature page
│   │   │   ├── all/            # Generic View All page for expenses
│   │   │   └── store/
│   │   ├── education/          # Education manager feature page
│   │   │   ├── all/            # Generic View All page for educations
│   │   │   ├── completed/
│   │   │   └── store/
│   │   ├── medical/            # Medical records feature page
│   │   │   ├── all/            # Generic View All page for medical records
│   │   │   └── store/          # Medical Document Store sub-page
│   │   ├── vault/              # Vault feature pages
│   │   │   ├── records/        # Personal Records
│   │   │   ├── passwords/      # Password Manager
│   │   │   ├── banks/          # Bank Manager
│   │   │   │   └── [bankId]/   # Generic Store Page for Bank detail
│   │   │   └── documents/      # Document Vault store
│   │   └── settings/
│   │       └── change-password/ # Change password page
│   ├── api/auth/callback/      # Supabase auth callback endpoint
│   └── api/storage/            # R2 storage API routes (presigned URLs + delete)
│       ├── _helpers/auth.ts    # Shared auth check for storage routes
│       ├── upload/             # POST — presigned PUT URL
│       ├── download/           # POST — presigned GET URL
│       └── delete/             # POST — server-side delete
├── api/                        # Service layer (wraps Supabase SDK calls)
│   ├── auth/
│   │   ├── auth.ts             # login, logout, changePassword, getSession
│   │   ├── keys.ts             # fetchUserKeys, upsertUserKeys
│   │   └── index.ts            # auth sub-barrel
│   ├── common/                 # Global API utilities
│   │   ├── documents.ts        # encrypted CRUD for global documents table
│   │   └── documentStorage.ts  # encrypted file upload/download for documents
│   ├── taskmanager/
│   │   ├── tasks.ts            # encrypted CRUD for tasks table
│   │   ├── notes.ts            # encrypted CRUD for notes table
│   │   └── index.ts            # taskmanager sub-barrel
│   ├── expense/
│   │   ├── expenses.ts         # encrypted CRUD for expenses table
│   │   ├── invoiceStorage.ts   # encrypted file upload/download for expenses bucket
│   │   └── index.ts            # expense sub-barrel
│   ├── education/
│   │   ├── educations.ts       # encrypted CRUD for educations table
│   │   └── index.ts            # education sub-barrel
│   ├── medical/
│   │   ├── records.ts          # encrypted CRUD for medical_records table
│   │   └── index.ts            # medical sub-barrel
│   ├── media/
│   │   ├── media.ts            # encrypted CRUD for media table
│   │   ├── collections.ts      # encrypted CRUD for media_collections table
│   │   ├── tmdb.ts             # client wrappers for TMDB proxy routes
│   │   └── index.ts            # media sub-barrel
│   ├── vault/
│   │   ├── vaultPin.ts         # Server Actions: verify/set/reset vault PIN
│   │   ├── vaultEntries.ts     # encrypted CRUD for vault_entries table
│   │   ├── vaultDocumentStorage.ts  # encrypted file upload/download for vault docs
│   │   └── index.ts            # vault sub-barrel
│   ├── serverDate.ts           # getServerDateIST() — IST date from Supabase RPC
│   └── index.ts                # Barrel export
├── components/                 # Reusable UI
│   ├── auth/                   # LoginForm, ChangePasswordForm
│   ├── layout/                 # Navbar, ThemeProvider
│   ├── common/                 # Shared primitives and generic pages
│   │   ├── Button.tsx          # Variant-based button (primary/secondary/danger/ghost)
│   │   ├── BoxContainer.tsx    # Standardized scrollable box wrapper
│   │   ├── ThemeSwitcher.tsx   # Light/Dark/System theme toggle
│   │   ├── MonthTile.tsx       # Month tile with current-month highlight support
│   │   ├── DocPreviewPanel.tsx # Encrypted file preview panel (PDF/image)
│   │   ├── TileView.tsx        # Tile grid view for generic document store
│   │   ├── ViewToggle.tsx      # Toggle between list/tile views
│   │   ├── RichTextEditor.tsx  # Tiptap-powered global rich text area
│   │   ├── GenericViewPage.tsx # Generic "View All" page (data + config in; year/month state, sorting, selection internal)
│   │   ├── GenericDomainPage.tsx # Generic domain shell (header, layout, loading state)
│   │   ├── GenericDomainModal.tsx # Schema-driven modal replacing all domain modals
│   │   ├── GenericDataGrid.tsx # Data grid with auto-sizing tracks + subgrid alignment
│   │   ├── columns.tsx         # Shared column factories (colPriority, colFiles, colRichtext, colDate)
│   │   ├── GenericMonthRow.tsx # 5-item preview row for month-grouped data
│   │   └── store/              # Global Document Store components
│   │       ├── GenericStorePage.tsx # Generic wrapper for document/record stores
│   │       ├── GlobalStoreView.tsx
│   │       └── BulkLinkModal.tsx
│   ├── taskmanager/            # Task manager feature components + helpers
│   │   └── TaskManagerView.tsx
│   ├── expense/                # Expense tracker feature components
│   │   └── ExpenseView.tsx
│   ├── education/              # Education manager feature components
│   │   ├── EducationView.tsx   # Main controller for education page
│   │   ├── ActiveEducationsBox.tsx
│   │   ├── CompletedEducationsBox.tsx
│   │   └── helpers.ts
│   ├── medical/                # Medical Records feature components
│   │   └── MedicalView.tsx     # Main controller for medical records
│   ├── vault/                  # Vault feature components
│   │   ├── VaultProvider.tsx    # Context + state machine + grace timer
│   │   ├── VaultLockScreen.tsx  # Numpad PIN entry
│   │   ├── VaultPinSetup.tsx    # First-time PIN setup
│   │   ├── VaultPinReset.tsx    # Forgot PIN → reset via password
│   │   ├── VaultHeader.tsx      # Lock button + grace countdown
│   │   ├── VaultHome.tsx        # 2×2 section tile grid
│   │   ├── SecretField.tsx      # Masked value with reveal toggle + copy
│   │   ├── records/             # Personal Records section
│   │   ├── passwords/           # Password Manager section
│   │   ├── banks/               # Bank Manager section
│   │   └── documents/           # Document Vault section
│   └── media/                  # Media Tracker feature components
│       ├── MediaView.tsx       # Main orchestrator (tabs, data, CRUD)
│       ├── CollectionFilterBar.tsx # Filter bar for DefaultView
│       ├── CollectionModal.tsx # Create/rename/delete collection + color picker
│       ├── MediaGrid.tsx       # CSS grid for media posters
│       ├── MediaCard.tsx       # Poster, title, quick status/rating controls
│       ├── TmdbAttribution.tsx # TMDB ToS attribution footer
│       ├── views/
│       │   ├── DefaultView.tsx # Tracked library (Watching/Not Watched/Watched)
│       │   ├── CollectionView.tsx # Grid of color-coded collections
│       │   └── DiscoverView.tsx # Untracked TMDB search/trending browser
│       └── pages/
│           ├── GenericMediaPage.tsx # Generic detail page for Movie/TV
│           ├── TvSeriesPageWrapper.tsx # TV-specific wrapper for GenericMediaPage
│           ├── EpisodePage.tsx  # Single episode details, form, comments
│           └── CollectionDetailPage.tsx # Views all media for a collection
├── lib/                        # Core utilities
│   ├── crypto/                 # Client-side encryption (see below)
│   │   ├── primitives.ts       # Web Crypto + Argon2id wrappers
│   │   ├── store.ts            # IndexedDB DEK persistence
│   │   ├── manager.ts          # High-level orchestrator
│   │   ├── CryptoProvider.tsx  # React context — DEK readiness gate
│   │   └── index.ts            # Barrel export
│   ├── r2/                     # Cloudflare R2 client (S3-compatible)
│   │   ├── client.ts           # S3Client singleton + R2_BUCKET constant
│   │   └── index.ts            # Barrel export
│   ├── supabase/               # 3 client factories: client.ts, server.ts, proxy.ts
│   └── useLocalStorage.ts      # Generic hook: state synced with localStorage
├── routes/                     # Centralized route paths + config
├── types/                      # Shared TypeScript types
│   ├── education.ts            # Education + Certificate types
│   └── ...                     # Other feature types
└── proxy.ts                    # Next.js proxy (auth guard + session refresh)
```

**Key conventions:**
- Components import from `@/api/` — never call Supabase directly.
- Route paths are constants in `@/routes/paths.ts` — no hardcoded strings.
- `proxy.ts` (not `middleware.ts`) — Next.js 16 renamed the convention.
- Auth session refresh uses `getClaims()` (not `getUser()` or `getSession()`).
- Env var is `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (not legacy `ANON_KEY`).
- Database schema and RLS are documented in [`schema.md`](./schema.md).
- Crypto implementation plan and progress tracked in [`plans/PLAN-crypto.md`](./plans/PLAN-crypto.md).
- Task Manager feature plan and progress tracked in [`plans/PLAN-taskmanager.md`](./plans/PLAN-taskmanager.md).
- Expense Tracker feature plan and progress tracked in [`plans/PLAN-expense.md`](./plans/PLAN-expense.md).
- Education feature plan tracked in [`plans/PLAN-education.md`](./plans/PLAN-education.md).
- Medical Records + Global Document Store plan tracked in [`plans/PLAN-medical-records.md`](./plans/PLAN-medical-records.md).
- Global QoL (buttons, boxcontainer, date) plan in [`plans/PLAN-qol-global.md`](./plans/PLAN-qol-global.md).
- **All pages must be responsive** (laptop + mobile). Use Tailwind breakpoints (`sm`, `md`, `lg`) — no fixed-width layouts.
- UI preferences (view modes, sort state) are persisted via `useLocalStorage` hook — no server-side changes needed.

---

## Auth Architecture

- **Login only, no signup.** Users created manually in Supabase dashboard.
- **Cookie-based sessions** via `@supabase/ssr` (not localStorage).
- **Persistent login** — cookies survive browser close/reopen.
- **Multi-device** — independent refresh tokens per device.
- **Cross-subdomain ready** — `NEXT_PUBLIC_COOKIE_DOMAIN` env var controls cookie domain. Set to `localhost` for dev, `.ops-upgrade.net` for production.
- **Proxy** refreshes session + redirects unauthed users to `/login`.
- **Protected layout** validates session server-side as defense-in-depth.

---

## Client-Side Encryption (Crypto KMS)

- **Envelope encryption:** each user has a Data Encryption Key (DEK) wrapped by a password-derived Key Encryption Key (KEK).
- **KEK derivation:** Argon2id via `hash-wasm`.
- **DEK storage:** non-extractable CryptoKey persisted in IndexedDB (`personal-tracker-keys` / `dek-store`).
- **Supabase table:** `public.user_keys` holds salt + IV + wrapped DEK (ciphertext only — server never sees plaintext key).
- **Login flow:** Supabase auth → `bootstrapCrypto(userId, password)` → DEK available in IndexedDB.
- **Logout flow:** `clearDEK(userId)` → IndexedDB wiped → `signOut()`.
- **Session persistence:** `CryptoProvider` in protected layout checks DEK on mount; redirects to `/login` if missing.
- **Change password:** `rewrapDEK` re-wraps DEK with new KEK, then `updateUser` changes Supabase auth password, with best-effort rollback (`new -> old`) if auth update fails.
- **Data encryption (Phase 7):** complete and in production code paths. Task and notes writes call `encryptField(userId, plaintext, feature, rowId)`, reads call `decryptField(userId, iv, data, feature, rowId)`. Field payloads use a versioned format binding feature, userId, and row id as GCM AAD (legacy rows migrate lazily on rewrite).

---

## Security Headers

Applied via `next.config.ts` `headers()` on all routes:

| Header | Value |
|--------|-------|
| Content-Security-Policy | `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://*.supabase.co https://*.r2.cloudflarestorage.com; img-src 'self' blob: data:; frame-ancestors 'none'` |
| X-Content-Type-Options | `nosniff` |
| X-Frame-Options | `DENY` |
| Referrer-Policy | `strict-origin-when-cross-origin` |
| Strict-Transport-Security | `max-age=63072000; includeSubDomains` |
| Permissions-Policy | `camera=(), microphone=(), geolocation=()` |

`'wasm-unsafe-eval'` is required for `hash-wasm` Argon2id WASM. Does not enable JS `eval()`.

---

## Environment Variables

| Variable                              | Purpose                       | Dev value       |
|---------------------------------------|-------------------------------|-----------------|
| `NEXT_PUBLIC_SUPABASE_URL`            | Supabase project URL          | `https://xxx.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`| Supabase publishable API key  | `sb_publishable_...` |
| `NEXT_PUBLIC_COOKIE_DOMAIN`           | Cookie domain scope           | `localhost`     |
| `R2_ACCOUNT_ID`                       | Cloudflare account ID (server-only) | —               |
| `R2_ACCESS_KEY_ID`                    | R2 API token access key (server-only) | —               |
| `R2_SECRET_ACCESS_KEY`                | R2 API token secret key (server-only) | —               |
| `R2_BUCKET_NAME`                      | R2 bucket name (server-only, default: `personal-tracker`) | —               |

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

---

## What's Not Built Yet

- Cross-subdomain deployment (config-only change when ready)
- Argon2id `deriveKEK` timing benchmark on slowest device not formally recorded (Phase 10 item — login feels responsive in production)

---

## Production Deployment

**Live at:** `personal.ops-upgrade.net` (Vercel, since 2026-08-10)

- Env vars set on Vercel (`PUBLISHABLE_KEY`, `COOKIE_DOMAIN=.ops-upgrade.net`)
- Build Command: `npm run build` (pins `next build --webpack`; avoids Turbopack divergence)
- Redirect URLs configured in Supabase Auth settings
- Custom domain added in Vercel project settings
- User accounts created in Supabase dashboard
