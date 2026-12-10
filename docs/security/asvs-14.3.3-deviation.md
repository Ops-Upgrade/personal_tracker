# ASVS 5.0 — V14.3.3 deviation note (browser-stored key material)

> **Status:** Adopted 2026-12-11 — data-audit remediation item D3-2c.
> **Purpose:** record a deliberate, compensated deviation from OWASP ASVS 5.0 so future reviewers don't re-litigate it as a finding.

---

## 1. The requirement

ASVS 5.0, **V14.3.3 (Level 2)** — verbatim:

> Verify that data stored in browser storage (such as localStorage, sessionStorage, IndexedDB, or cookies) does not contain sensitive data, with the exception of session tokens.

## 2. The deviation

This app stores in IndexedDB (and only IndexedDB — never localStorage/sessionStorage/cookies, which hold only UI preferences and a vault-unlocked flag, pinned by the audit):

1. **The DEK** (`personal-tracker-keys` / `dek-store`) — the AES-256-GCM data-encryption key.
2. **The D2-3 search haystacks** (`personal-tracker-search`) — plaintext searchable fields (task names, note content, expense titles, education names, medical-record names; vault entries deliberately excluded).

Storing the DEK in the browser is **not an implementation shortcut — it is the architecture**. Client-side envelope encryption requires the key where the decryption happens; a server-side key would break the zero-knowledge requirement that the server never see plaintext (see `zero-knowledge-scope.md`). This is the same model Bitwarden and Proton ship.

## 3. Why the spirit of 14.3.3 is still met

| The requirement's intent | How this app meets it |
|---|---|
| Stored secrets must not be readable by page JS | The DEK is a **non-extractable** WebCrypto `CryptoKey` — there is no serialized secret to steal; page JS cannot export the key bytes. (It can only *use* the key as a decryption oracle — that residual is covered below.) |
| Storage must not outlive the session needlessly | `clearDEK` wipes the DEK on logout; decrypted data lives in memory only |
| Origin isolation | IndexedDB is origin-bound; the strict CSP, HSTS, and proxy session gating protect that origin |
| Nothing else sensitive in browser storage | localStorage/sessionStorage hold UI prefs only (pinned by `errorOpacity`-style tests and the audit) |

## 4. Compensating controls (the XSS defense-in-depth stack)

XSS on this origin is the one attack that can abuse the non-extractable DEK (audit §9, frontier finding #1). The compensating controls, all live and verified:

1. **Strict nonce-based CSP** in production (`buildCsp()` in `src/proxy.ts`): `'strict-dynamic'`, no `unsafe-inline`/`unsafe-eval` in script-src, `object-src 'none'`, `base-uri 'self'` (D1-11). `'wasm-unsafe-eval'` is scoped to script-src solely for hash-wasm Argon2id and does not enable `eval()`.
2. **No third-party scripts at all**; any future one must be SRI-pinned or not added (D2-4, recorded in CLAUDE.md).
3. **No raw HTML sinks anywhere** — `innerHTML`/`dangerouslySetInnerHTML`/`insertAdjacentHTML`/`document.write` are banned and pinned by `src/lib/__tests__/htmlSinks.test.ts`; any future path rendering Tiptap HTML must go through `sanitizeTiptapHtml()` (DOMPurify allowlist, D2-4).
4. **Trusted Types** (`require-trusted-types-for 'script'`) is a documented target with an exact unblock path (Tiptap `injectCSS` must be disabled + ProseMirror CSS vendored — comment in `buildCsp()`).
5. Session decisions via JWT-validated `getClaims()` everywhere; CSRF origin checks on all mutating routes (D1-12); `Cache-Control: no-store` on all API responses (D1-6); opaque errors pinned by tests.
6. Vault sections (the most sensitive data) additionally sit behind the PIN gate.

## 5. Accepted residual risk

- **XSS = plaintext compromise:** a script injected into this origin can ask the DEK to decrypt everything, even without exporting it. Accepted with the controls above; any regression in CSP, third-party scripts, or the no-raw-HTML invariant must be treated as critical (audit F16 / §9).
- **Search haystacks are plaintext in IndexedDB** and — flagged 2026-12-11 — are currently **not cleared on logout**. They are device-local, but the same XSS/or device compromise reads them directly. Recommended follow-up: clear `personal-tracker-search` in the logout flow, mirroring `clearDEK`.
- **Device-level compromise** (malware with filesystem access to the browser profile) reads IndexedDB data; this is outside what a web app's controls can prevent and is inherent to any client-side model, including session-token storage.

## 6. Verdict

Deviation from 14.3.3: **accepted, deliberate, and compensated.** Re-evaluate if any compensating control is removed or if the search index outgrows its current scope (e.g., vault fields are ever indexed).
