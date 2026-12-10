# Key Management Policy

> **Status:** Adopted 2026-12-11 — data-audit remediation item D3-2a (OWASP ASVS 11.1.1 / 11.1.2 gap).
> **Scope:** the client-side envelope-encryption KMS (`src/lib/crypto/`, `src/api/auth/keys.ts`, the recovery/password flows).
> **Sources:** `DATA-AUDIT.md` (evidence), `docs/plans/PLAN-crypto.md`, code in `src/lib/crypto/primitives.ts` + `manager.ts`.
> **Living document:** update it whenever any key flow, parameter, or storage location changes.

**Plain:** this is the "who has which key, how long it lives, and what to do when one leaks" document for the app's encryption. The short version: the data key lives only in your browser and is never readable even there (non-extractable), the server only ever sees copies locked with your password or recovery phrase, and the only unrecoverable event is losing both the password and the recovery phrase.

---

## 1. Key inventory

| Key / secret | Algorithm & parameters | Generated | Stored | Used for | What the server sees |
|---|---|---|---|---|---|
| **DEK** (data encryption key) | AES-256-GCM | Client (WebCrypto), at first login; extractable only transiently during generation/rewrap | IndexedDB `personal-tracker-keys` / `dek-store` as a **non-extractable** CryptoKey, plus an in-memory cache (`store.ts`); cleared on logout (`clearDEK`) | Encrypt/decrypt every feature field and every uploaded file | Only wrapped copies (below) |
| **KEK** (password key-encryption key) | Argon2id(password, 16-byte random salt, 19 MiB / 2 iterations / 1 parallelism, 32-byte output) via hash-wasm → imported as a non-extractable AES-GCM wrap/unwrap-only key | Derived in memory per key operation | **Never** — exists only during the operation | Wraps/unwraps the DEK | The salt only (in `user_keys`) |
| **Recovery KEK** | Same Argon2id parameters, derived from the recovery phrase + `recovery_salt` (a distinct salt, so the derivation context stays separate from the password KEK) | Derived in memory per recovery operation | **Never** | Wraps/unwraps the DEK during forgot-password recovery | `recovery_salt` only |
| **Recovery phrase** | 32 random bytes → base64, `opsugrade_` prefix + 6-char hyphen groups (`manager.ts` `generateRecoveryPhrase`) | Client, shown exactly once | **Nowhere** — the server stores no copy, only the wrapped DEK it protects; the phrase exists on the user's paper | Derives the recovery KEK | Nothing |
| **Wrapped DEK (password)** | AES-GCM `wrapKey` with a fresh random 96-bit IV | On key creation, password change, and password reset | `user_keys.salt` / `iv` / `wrapped_dek` | `bootstrapCrypto` unwraps it at login | Ciphertext only |
| **Wrapped DEK (recovery)** | Same mechanism | On recovery-key setup/regeneration | `user_keys.recovery_salt` / `recovery_iv` / `recovery_wrapped_dek` | Forgot-password flow unwraps it | Ciphertext only |
| **Vault PIN** | **Not a cryptographic key** — a UX gate (audit §3.2). Server-side Argon2id hash (19 MiB/2/1) | User sets it | `user_keys.vault_pin_hash` / `vault_pin_salt` + failure counters (`vault_failed_attempts`, `vault_last_failed_at`, `vault_locked_out`) | Vault screen lock; 30-attempt cumulative lockout, 1/hr decay | The hash and counters |
| **Session tokens** | Supabase JWT (asymmetric `getClaims()` validation) | Supabase Auth | Cookie: `SameSite=Lax`, `Secure` in prod, domain `.ops-upgrade.net`, JS-readable (audit F16) | PostgREST access | — |
| **Server-side secrets** | R2 S3 token, Supabase service-role key (`sb_secret_` form), Upstash keys, TMDB Bearer key, `LOGIN_TICKET_SECRET` | Provider dashboards | Vercel env vars, server-only (no `NEXT_PUBLIC_`) | API routes (`/api/storage/*`, recovery, TMDB proxy, auth-core defense) | — |

The invariant that makes the model zero-knowledge: **no plaintext key material (DEK, KEK, recovery KEK, password, recovery phrase) ever leaves the client.** The database and R2 hold only ciphertext and salts.

## 2. Cryptoperiods & rotation

| Key | Cryptoperiod | Rotation | Trigger to revisit |
|---|---|---|---|
| DEK | Account lifetime (no rotation implemented) | Rotating the DEK means re-encrypting every row and file client-side — only the user's browser can do it. Do this together with the v2 envelope work (D2-6, `primitives.ts` comment). The AES-GCM 2^32-invocations-per-key bound is trivially far away at this app's write rate (documented in `primitives.ts`). | v2 envelope (`alg`/`kdf`/`key_id`) lands |
| KEK | Password lifetime | **Change password:** `rewrapDEK` derives the old KEK, unwraps the DEK extractable, wraps under a new salt + new KEK, upserts the row, re-imports the DEK non-extractable. If the upsert fails the old row is intact and the old password still works — no rollback needed. **Forgot password:** client unwraps with the recovery KEK, wraps under the new password, then `reset-password` writes the new blob and the auth password with a server-side rollback of the old blob on auth failure (D1-4). | Every password change |
| Recovery KEK | Until regenerated | Regeneration requires the current password (`setupRecoveryKey` proves DEK ownership before writing). | Recovery phrase suspected compromised |
| Wrapped-DEK copies | Follow their KEKs | Refreshed on every password change/reset and recovery regeneration. | — |
| Session | Access token ~1 h; refresh token rotates (single-use) on every refresh | Logout clears the DEK and signs out the local device. | — |

## 3. Compromise recovery

| What happened | What to do | Effect |
|---|---|---|
| Password compromised | Change password in Settings | DEK re-wrapped under a new KEK; the stolen password stops working immediately after the auth update |
| Attacker changed the password | Forgot-password flow with the recovery phrase | Restores access and re-wraps under a new password |
| Recovery phrase compromised | Regenerate it in Profile (requires current password) | Old phrase stops working |
| **Password AND recovery phrase both lost** | Nothing can be done | **Permanent data loss by design** — zero-knowledge means no escrow, no admin backdoor. The only mitigation is keeping the phrase written down offline |
| Device/browser compromised (XSS or malware) | Sign out everywhere, rotate password + recovery phrase | Treat the compromised device's session as fully exposed: same-origin code can *use* the non-extractable DEK as a decryption oracle even though it cannot export it (audit §9) |
| Server/DB/R2 breach | No key rotation strictly required — everything leaked is ciphertext; Argon2id stands between the wrapped DEKs and any key | Optional hygiene: rotate password + phrase |

## 4. Crypto agility

The payload format carries a single `v1|` version marker today. The upgrade path is documented in the D2-6 comment block in `src/lib/crypto/primitives.ts`: future envelopes add explicit `alg` / `kdf` / `key_id` fields beside the version marker (`v2|alg=aes-256-gcm|kdf=argon2id-v1|key_id=…|…`), old parsers stay for read-compatibility, rows migrate re-encrypt-on-write, AES-KW is the candidate for future nonce-free DEK wraps, and the password-KEK vs recovery-KEK derivation contexts must stay distinct.

## 5. Invariants (never break any of these)

1. Plaintext key material never leaves the client; only wrapped blobs and salts cross the wire.
2. The DEK is non-extractable at rest in IndexedDB; extractable only in memory during rewrap operations.
3. First-login key creation is a **plain INSERT** (`insertUserKeys`) — Postgres 23505 refuses to overwrite an existing (possibly RLS-invisible) DEK. Upserts are reserved for flows that already proved DEK ownership.
4. Rewrap-before-auth-update ordering, with rollback of the old key blob if the auth update fails (reset-password D1-4; change-password's old row stays intact by construction).
5. Password-KEK and recovery-KEK derivation contexts remain distinct (separate salts; D2-6).
6. Every field write binds AAD `feature|userId|rowId` (v1 envelope) — a row moved between tables, users, or ids no longer decrypts.
