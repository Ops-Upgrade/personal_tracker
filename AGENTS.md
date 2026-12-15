# AGENTS.md

Entrypoint for coding agents that look for `AGENTS.md` (Codex, Cursor, Antigravity, …). Claude Code agents should read [`CLAUDE.md`](./CLAUDE.md) first — it supersedes this file with the full rule set.

## Read first

- [`CLAUDE.md`](./CLAUDE.md) — full agent guidance: conventions, crypto KMS, UI rules, CSP.
- [`docs/context.md`](./docs/context.md) — stack, architecture, auth flow, milestones, deployment checklist. Always read before planning work.
- [`docs/schema.md`](./docs/schema.md) — Supabase tables, columns, DDL, RLS, storage. Always read before touching DB/DAL code.
- [`docs/plans/`](./docs/plans/) — feature-specific plans. Read the relevant plan before working on a feature.

## Non-negotiable invariants

- **Install with `npm ci`** (the lockfile is the source of truth — never `npm install`).
- **Always use the Webpack fallback:** `npm run dev` / `npm run build` (both scripts pass `--webpack`; Next 16 Turbopack dev does not emit Tailwind variant rules).
- **Components never call Supabase directly** — everything goes through the API layer (`src/api/<feature>/`), which encrypts on write and decrypts on read.
- **Auth decisions use `getClaims()`** (JWT signature verification against Supabase public keys). Never use `getUser()` / `getSession()` for auth decisions.
- **Supabase clients come from `@ops-upgrade/auth-core`** (`createBrowserClient` / `createServerClient`) — never instantiate supabase-js or `@supabase/ssr` clients directly.
- **Route paths are constants** in `src/routes/paths.ts` (`ROUTES.*`). Never hardcode path strings in links or `router.push()` calls.
- **All DDL/RLS changes go through versioned files in `supabase/migrations/`** (the Supabase Dashboard is read-only for schema). Never fix a `42501` permission error with `GRANT ALL` — grant least privilege.
- **`docs/context.md` and `docs/schema.md` are planner-owned — never edit them.** If they look stale or wrong, report the drift instead.
- **Enable the pre-push gate once per clone:** `git config core.hooksPath .githooks`.
- **Working plan files at the repo root (e.g. `*PLAN.md`, remediation-tracking notes) are intentionally untracked — never stage them.** `git add -A` / `git add .` are banned; stage explicit paths only.
- **No raw HTML sinks** (`innerHTML`, `dangerouslySetInnerHTML`, `insertAdjacentHTML`, `document.write`) — pinned by `src/lib/__tests__/htmlSinks.test.ts`. Rendering Tiptap HTML goes through `sanitizeTiptapHtml()` from `src/lib/sanitizeHtml`.
