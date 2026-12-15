// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logError } from "@/lib/logger";

/**
 * Tier 1 — structured logger (issue #105).
 *
 * Pins the runtime boundary policy: the server always emits single-line
 * redacted JSON (dev AND production); the browser is silent in production
 * and logs the structured entry in dev/test. Also pins redaction of
 * secrets/PII, safe Supabase error-field extraction, circular-reference
 * survival, and referenceId generation/reuse.
 */

function parseLastEntry(): {
  scope: string;
  referenceId: string;
  timestamp: string;
  error: Record<string, unknown>;
  meta?: Record<string, unknown>;
} {
  const calls = vi.mocked(console.error).mock.calls.flat();
  expect(calls.length).toBeGreaterThan(0);
  const last = calls[calls.length - 1];
  expect(typeof last).toBe("string");
  const parsed = JSON.parse(last as string);
  expect(parsed).toBeDefined();
  return parsed;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("logError — referenceId", () => {
  it("returns an opaque 12-char hex referenceId", () => {
    const ref = logError("test.scope", new Error("boom"));
    expect(ref).toMatch(/^[0-9a-f]{12}$/);
  });

  it("returns a fresh referenceId per call", () => {
    expect(logError("test.scope", "a")).not.toBe(logError("test.scope", "b"));
  });

  it("reuses the referenceId supplied via meta", () => {
    const ref = logError("test.scope", "a", { referenceId: "abc123def456" });
    expect(ref).toBe("abc123def456");
  });
});

describe("logError — structured server output", () => {
  it("emits a single-line JSON entry with scope, referenceId, timestamp and error", () => {
    const ref = logError("api.storage.upload", new Error("boom"), {
      fileName: "a.enc",
    });

    const entry = parseLastEntry();
    expect(entry.scope).toBe("api.storage.upload");
    expect(entry.referenceId).toBe(ref);
    expect(entry.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(entry.error.message).toBe("boom");
    expect(entry.meta).toEqual({ fileName: "a.enc" });

    // Single-line: the serialized log carries no newlines.
    const raw = (vi.mocked(console.error).mock.calls.flat()[0] as string);
    expect(raw).not.toContain("\n");
  });

  it("includes the stack only on the server", () => {
    logError("test.scope", new Error("boom"));
    const entry = parseLastEntry();
    expect(typeof entry.error.stack).toBe("string");
    expect(entry.error.stack).toContain("Error: boom");
  });

  it("logs in production as JSON (server bundle)", () => {
    vi.stubEnv("NODE_ENV", "production");
    const ref = logError("test.scope", new Error("boom"));
    expect(ref).toMatch(/^[0-9a-f]{12}$/);
    const entry = parseLastEntry();
    expect(entry.error.message).toBe("boom");
  });
});

describe("logError — browser boundary", () => {
  it("is a silent no-op in browser production and still returns a referenceId", () => {
    vi.stubGlobal("window", {});
    vi.stubEnv("NODE_ENV", "production");

    const ref = logError("test.scope", new Error("boom"));

    expect(vi.mocked(console.error)).not.toHaveBeenCalled();
    expect(ref).toMatch(/^[0-9a-f]{12}$/);
  });

  it("logs the structured entry (not a string) in browser dev/test", () => {
    vi.stubGlobal("window", {});
    vi.stubEnv("NODE_ENV", "development");

    logError("test.scope", new Error("boom"));

    expect(vi.mocked(console.error)).toHaveBeenCalledTimes(1);
    const [arg] = vi.mocked(console.error).mock.calls[0];
    expect(typeof arg).toBe("object");
    expect(arg).toMatchObject({ scope: "test.scope" });
  });
});

describe("logError — extraction & redaction", () => {
  it("extracts the safe Supabase diagnostic fields { name, code, message, details, hint }", () => {
    logError("test.scope", {
      code: "42501",
      message: "permission denied",
      details: "row-level security violated",
      hint: "check policies",
      status: 403, // deliberately NOT part of the safe field set
      statusCode: "403",
    });

    const entry = parseLastEntry();
    expect(entry.error).toEqual({
      name: "Error",
      code: "42501",
      message: "permission denied",
      details: "row-level security violated",
      hint: "check policies",
    });
  });

  it("handles non-Error values (string, null, plain object)", () => {
    logError("test.scope", "plain failure");
    const entry = parseLastEntry();
    expect(entry.error.message).toBe("plain failure");

    logError("test.scope", null);
    const nullEntry = parseLastEntry();
    expect(nullEntry.error.message).toBe("null");

    logError("test.scope", { custom: "shaped" });
    const objEntry = parseLastEntry();
    expect(objEntry.error.message).toBe('{"custom":"shaped"}');
  });

  it("redacts the VALUES under sensitive keys while keeping the key labels", () => {
    logError("test.scope", new Error("boom"), {
      password: "hunter2",
      new_password: "x",
      PIN: "1234",
      accessToken: "jwt.secret",
      reset_token: "tok",
      authorization: "Bearer abc",
      email: "user@example.com",
      nested: { wrapped_dek: "aa", recovery_wrapped_dek: "bb", salt: "s", iv: "i", ciphertext: "c" },
      ok: "keep-me",
    });

    const entry = parseLastEntry();
    expect(entry.meta).toEqual({
      password: "[redacted]",
      new_password: "[redacted]",
      PIN: "[redacted]",
      accessToken: "[redacted]",
      reset_token: "[redacted]",
      authorization: "[redacted]",
      email: "[redacted]",
      nested: {
        wrapped_dek: "[redacted]",
        recovery_wrapped_dek: "[redacted]",
        salt: "[redacted]",
        iv: "[redacted]",
        ciphertext: "[redacted]",
      },
      ok: "keep-me",
    });
    // No secret VALUE survives serialization.
    expect(JSON.stringify(entry)).not.toContain("hunter2");
    expect(JSON.stringify(entry)).not.toContain("1234");
    expect(JSON.stringify(entry)).not.toContain("jwt.secret");
    expect(JSON.stringify(entry)).not.toContain("user@example.com");
    expect(JSON.stringify(entry)).not.toContain("Bearer abc");
    expect(JSON.stringify(entry)).not.toContain('"aa"');
    expect(JSON.stringify(entry)).not.toContain('"bb"');
    expect(JSON.stringify(entry)).not.toContain('"s"');
    expect(JSON.stringify(entry)).not.toContain('"i"');
    expect(JSON.stringify(entry)).not.toContain('"c"');
  });

  it("critical: a single sensitive key's secret value is replaced, never logged", () => {
    logError("test.scope", new Error("boom"), {
      password: "my-secret-password-9f3a",
    });

    const entry = parseLastEntry();
    // The label stays, the secret value is gone.
    expect(entry.meta).toEqual({ password: "[redacted]" });
    expect(JSON.stringify(entry)).not.toContain("my-secret-password-9f3a");
  });

  it("token-boundary matching leaves benign keys like activity/index intact", () => {
    logError("test.scope", new Error("boom"), {
      activity: "running", // contains "iv" — must NOT be redacted
      index: 3, // contains nothing sensitive but pins non-matching tokens
      opinion: "free", // contains "pin" — must NOT be redacted
      vaultPin: "1234", // camelCase token "pin" — MUST be redacted
      new_iv: "iv-value", // snake_case token "iv" — MUST be redacted
      wrapped_dek: "dek-value", // MUST be redacted
    });

    const entry = parseLastEntry();
    expect(entry.meta).toEqual({
      activity: "running",
      index: 3,
      opinion: "free",
      vaultPin: "[redacted]",
      new_iv: "[redacted]",
      wrapped_dek: "[redacted]",
    });
    expect(JSON.stringify(entry)).not.toContain("1234");
    expect(JSON.stringify(entry)).not.toContain("iv-value");
    expect(JSON.stringify(entry)).not.toContain("dek-value");
  });

  it("strips presigned URL query strings and masks tokens/emails in strings", () => {
    logError("test.scope", new Error("boom"), {
      url: "https://r2.example.com/bucket/key.enc?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=deadbeef&X-Amz-Credential=abc%2F2026",
    });
    logError("test.scope", new Error("sent to user@example.com with Authorization: Bearer tok123"));

    const calls = vi.mocked(console.error).mock.calls.flat().map(String);
    const joined = calls.join("\n");
    expect(joined).toContain("https://r2.example.com/bucket/key.enc?[redacted]");
    expect(joined).not.toContain("X-Amz-Signature=deadbeef");
    expect(joined).toContain("[redacted email]");
    expect(joined).toContain("Bearer [redacted]");
    expect(joined).not.toContain("tok123");
  });

  it("survives circular references without throwing", () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;

    expect(() =>
      logError("test.scope", new Error("boom"), { circular })
    ).not.toThrow();

    const entry = parseLastEntry();
    expect((entry.meta as Record<string, unknown>).circular).toEqual({
      self: "[Circular]",
    });
  });

  it("never throws on hostile inputs", () => {
    expect(() =>
      logError("test.scope", { toJSON() { throw new Error("nope"); } })
    ).not.toThrow();
    expect(() =>
      logError("test.scope", BigInt(42))
    ).not.toThrow();
    expect(() =>
      logError("test.scope", undefined)
    ).not.toThrow();
  });
});
