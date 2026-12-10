# Zero-Knowledge Scope (precise claim)

> **Status:** Adopted 2026-12-11 — data-audit remediation item D3-2b.
> **Purpose:** state exactly what the server can and cannot see, so the privacy claim is never over- or under-sold. "Zero-knowledge" here means **content confidentiality**, not traffic anonymity.
> **Sources:** `DATA-AUDIT.md` (verified against code + live runs), `src/` crypto/API/storage routes.

**Plain:** the server can never read what you store — but it can see *that* you stored something, when, how big it is, and which feature it belongs to. This document is the complete list.

---

## 1. The promise

The Supabase database (PostgREST + Postgres), the Vercel-hosted app server, and Cloudflare R2 **can never decrypt record contents or file contents**. Every business field lives inside an AES-256-GCM ciphertext blob (`iv` + `data` columns), and every file is client-encrypted before upload. The DEK, KEKs, passwords, and recovery phrases never reach any server.

## 2. What the server CANNOT do

- Decrypt any field payload or file (no key material server-side).
- Search, sort, filter, or paginate on business fields — which is exactly why the app downloads full tables and processes them in the browser (bounded by D1 pagination) and why search is a client-side IndexedDB index (D2-3).
- Read filenames, MIME types, file IVs, or linked record ids — they live inside the parent record's encrypted metadata.
- Read task names, note content, expense amounts, education details, medical records, media watch status, vault entries.
- Recover a user's data without the password or the recovery phrase (by design — see the key-management policy §3).

## 3. What the server CAN see (complete, honest list)

**Supabase Postgres (per row):** table name, row existence, `id`, `user_id`, the random `iv` (no information), the ciphertext length (an approximation of plaintext size), `created_at`/`updated_at` timestamps, and per-table row counts — including how those grow over time (usage patterns). Plus these plaintext columns, which are deliberate:

| Column | Where | Why it is plaintext |
|---|---|---|
| `email` (lowercased) | `user_keys` | Required for the unauthenticated recovery routes to find the key row (audit F7); kept in sync by the `sync_user_keys_email` trigger |
| `vault_pin_hash` + counters | `user_keys` | The PIN is a server-side-checked UX gate, not a crypto control (audit §3.2). **Caveat:** a 4-digit PIN is ~13.3 bits — if this hash ever leaked, offline guessing is fast. The online lockout (30 attempts) is the real defense |
| `section` | `vault_entries` | `records` / `passwords` / `banks` category label, needed for section-scoped queries |

**Supabase Auth:** email addresses, user ids, sign-in history, last-sign-in times, email-change history.

**Cloudflare R2:** object keys `documents/{userId}/{uuid}.enc` (user id + random uuid — no filenames), object sizes, upload timestamps. Separately, the **public `avatars` bucket** holds plaintext profile pictures by design (audit F12 — accepted and recorded).

**Vercel app server:** request IPs and user-agents, route hits and timing, the TMDB proxy queries (title search terms, type, page — the server must see these to proxy them; only `details` responses are cached, 12 h), and error logs (Hobby tier keeps logs 1 hour — audit V5). The server does **not** see POST bodies of encrypted rows beyond their ciphertext.

**Upstash (auth-core defense):** sha256 hashes of reset tokens, HMAC login tickets (2-minute single-use), and rate-limit counters — all transient.

**In the browser (not the server — the boundary matters):** decrypted data lives in memory while the app is open; the DEK lives in IndexedDB as a non-extractable key; the D2-3 search index stores **plaintext searchable fields** (task names, note content, expense titles, education names, medical-record names — not vault entries) in IndexedDB. These are device-local and never transmitted, but a compromised device/browser session can read them. Known gap flagged 2026-12-11: **the search index is not cleared on logout** — recommended follow-up to `clearDEK`.

## 4. Consequences of the model (deliberate, not bugs)

- Every feature page fetches its whole table and decrypts in the browser (D1 pagination bounds it; D2-1 virtualization bounds rendering).
- Search is local-only (D2-3 option b chosen by the user, 2026-12-11); a server-side search index over plaintext would break this document — that decision stays with the user, never a default.
- No server-side analytics on content, no export path (revisit with a re-auth gate if one ships — D2-4 note), no admin content preview.

## 5. The honest summary

> "The server cannot decrypt your data" — true and verified. It is also true that the server sees **metadata**: which features you use, how many rows each has, when you add them, ciphertext sizes, your email address, and the vault PIN hash. If the threat model ever requires hiding *usage patterns* (not just contents), that is a different architecture — and not this one.
