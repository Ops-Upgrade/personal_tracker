/**
 * Structured error logging (issue #105).
 *
 * Every failure in the app funnels through `logError` — never raw
 * `console.*` (pinned by `src/lib/__tests__/noRawConsole.test.ts`).
 *
 * Runtime boundary policy:
 * - Server (`typeof window === "undefined"`): always emits a single-line
 *   structured, redacted JSON log — in development AND production — so
 *   Vercel runtime logs capture every API route / Server Action failure.
 * - Browser (`typeof window !== "undefined"`): logs only in dev/test
 *   (`NODE_ENV !== "production"`). In production the call is a silent
 *   no-op — nothing is ever written to the browser console.
 *
 * The returned `referenceId` lets callers correlate an opaque server
 * response (`{ error, referenceId }`) with the server log line that
 * carries the real diagnostic detail. The detail itself never crosses
 * the server→client boundary.
 *
 * Redaction: the VALUE under any key that could carry secrets or PII is
 * replaced with `[redacted]` — the key label itself is kept (the label
 * names the field; the value is the secret). Keys are matched on
 * camelCase / snake_case token boundaries so short fragments like `iv`,
 * `pin`, `dek` never false-match benign keys such as `activity` or
 * `index`. Presigned-URL query strings are stripped, and Bearer tokens /
 * email addresses embedded in messages are masked. Only the safe
 * Supabase diagnostic fields `{ name, code, message, details, hint }`
 * are extracted from error objects — raw SDK / request objects are
 * never dumped verbatim.
 */

/** Split a key into camelCase / snake_case / kebab-case tokens. */
function keyTokens(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Sensitive tokens — a key containing any of these tokens gets its VALUE
 * redacted. Token-boundary matching keeps benign keys like `activity`
 * (contains "iv") or `index` from matching the short fragments.
 */
const SENSITIVE_TOKENS = new Set([
  "password",
  "passwd",
  "pin",
  "token",
  "accesstoken",
  "reset_token",
  "secret",
  "authorization",
  "cookie",
  "email",
  "dek",
  "kek",
  "wrapped_dek",
  "recovery_wrapped_dek",
  "salt",
  "iv",
  "ciphertext",
  "signedurl",
]);

function isSensitiveKey(key: string): boolean {
  return keyTokens(key).some((token) => SENSITIVE_TOKENS.has(token));
}

const BEARER_TOKEN_RE = /Bearer\s+[A-Za-z0-9._~+/=-]+/g;
const EMAIL_IN_STRING_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export interface ErrorLogEntry {
  scope: string;
  referenceId: string;
  timestamp: string;
  error: Record<string, unknown>;
  meta?: Record<string, unknown>;
}

function newReferenceId(): string {
  const g = globalThis as {
    crypto?: {
      randomUUID?: () => string;
      getRandomValues?: (arr: Uint8Array) => Uint8Array;
    };
  };
  try {
    const uuid = g.crypto?.randomUUID?.();
    if (uuid) return uuid.replace(/-/g, "").slice(0, 12);
  } catch {
    /* fall through to getRandomValues */
  }
  try {
    const bytes = new Uint8Array(6);
    if (!g.crypto?.getRandomValues) throw new Error("no getRandomValues");
    g.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    /* last resort — non-crypto fallback */
  }
  let out = "";
  for (let i = 0; i < 12; i++) out += Math.floor(Math.random() * 16).toString(16);
  return out;
}

/**
 * Mask secrets embedded inside string values: presigned-URL query strings
 * (R2 URLs carry X-Amz-* signature params), Bearer tokens, and email
 * addresses inside error messages.
 */
function redactString(value: string): string {
  let out = value;
  if (out.includes("X-Amz-")) {
    out = out.replace(/\?.*$/, "?[redacted]");
  }
  out = out.replace(BEARER_TOKEN_RE, "Bearer [redacted]");
  out = out.replace(EMAIL_IN_STRING_RE, "[redacted email]");
  return out;
}

/**
 * Recursively sanitize a value for logging: redact sensitive keys and
 * strings, and survive circular references without throwing.
 */
function sanitize(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactString(value);
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "function" || typeof value === "symbol") return undefined;
  if (seen.has(value as object)) return "[Circular]";
  seen.add(value as object);
  if (Array.isArray(value)) {
    return value.map((item) => sanitize(item, seen));
  }
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    // Replace the secret VALUE with the marker and keep the key label —
    // `{ password: "hunter2" }` must log as `{ password: "[redacted]" }`,
    // never as `{ "[redacted]": "hunter2" }`.
    out[key] = isSensitiveKey(key) ? "[redacted]" : sanitize(item, seen);
  }
  return out;
}

/** Summarize a plain-object error that carries no usable `message`. */
function summarizeObject(obj: Record<string, unknown>): string {
  try {
    const json = JSON.stringify(sanitize(obj, new WeakSet()));
    return json.length > 400 ? `${json.slice(0, 400)}…` : json;
  } catch {
    return "[unserializable error]";
  }
}

/**
 * Extract only the safe diagnostic fields from an error.
 *
 * Supabase errors are plain objects shaped `{ code, message, details,
 * hint }`; `Error` instances contribute `name` + `message` (+ `stack`, on
 * the server only — stacks never ship to a browser context). Anything
 * else is coerced to a string message. Raw SDK / request objects are
 * never dumped verbatim.
 */
function extractError(error: unknown): Record<string, unknown> {
  const includeStack = typeof window === "undefined";

  if (error instanceof Error) {
    const extra = error as Error & Record<string, unknown>;
    return {
      name: extra.name ?? "Error",
      code: extra.code,
      message: error.message,
      details: extra.details,
      hint: extra.hint,
      stack: includeStack ? error.stack : undefined,
    };
  }

  if (typeof error === "string") {
    return { name: "Error", message: error };
  }

  if (error && typeof error === "object") {
    const obj = error as Record<string, unknown>;
    return {
      name: typeof obj.name === "string" ? obj.name : "Error",
      code: obj.code,
      message:
        typeof obj.message === "string" ? obj.message : summarizeObject(obj),
      details: obj.details,
      hint: obj.hint,
    };
  }

  return { name: "Error", message: String(error) };
}

/**
 * Log a structured, redacted error entry.
 *
 * @param scope Dot-separated call-site identifier (e.g. "api.storage.upload").
 * @param error The error (Error, Supabase error object, string, or unknown).
 * @param meta  Extra safe context (user ids, file names, statuses). Pass
 *              `referenceId` here to reuse an existing correlation id.
 * @returns The opaque 12-char `referenceId` for this failure.
 *
 * Never pass secrets or PII in `meta` — keys matching the sensitive list
 * are redacted, but caller discipline keeps whole values out entirely.
 */
export function logError(
  scope: string,
  error: unknown,
  meta?: Record<string, unknown>
): string {
  const referenceId =
    typeof meta?.referenceId === "string" && meta.referenceId
      ? meta.referenceId
      : newReferenceId();

  // Browser production is completely silent — return the correlation id
  // without touching the console. (Server bundles keep logging: the
  // `exclude: ["error"]` entry in next.config.ts preserves this call.)
  if (typeof window !== "undefined" && process.env.NODE_ENV === "production") {
    return referenceId;
  }

  const entry: ErrorLogEntry = {
    scope,
    referenceId,
    timestamp: new Date().toISOString(),
    error: sanitize(extractError(error), new WeakSet()) as Record<
      string,
      unknown
    >,
    ...(meta
      ? { meta: sanitize(meta, new WeakSet()) as Record<string, unknown> }
      : {}),
  };

  if (typeof window === "undefined") {
    // Server: single-line JSON in every environment.
    console.error(JSON.stringify(entry));
  } else {
    // Browser dev/test only (prod returned early above). Passing the
    // structured entry keeps console.error spies in component tests
    // (e.g. ProfileForm.test.tsx) working.
    console.error(entry);
  }

  return referenceId;
}
