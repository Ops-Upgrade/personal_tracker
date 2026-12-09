// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { proxy } from "@/proxy";

/**
 * Tier 1 — proxy redirects (D1-9) and CSP directives (D1-11).
 *
 * getSessionForRequest() may rotate/delete the session cookies on the
 * response it returns; the proxy's redirects must copy those cookies onto
 * the fresh redirect response (otherwise a logged-in user loses the
 * refreshed token and gets signed out). The suite also pins the CSP
 * object-src/base-uri hardening on the prod + preview policy branches.
 */

const { getSessionForRequestMock } = vi.hoisted(() => ({
  getSessionForRequestMock: vi.fn(),
}));

vi.mock("@ops-upgrade/auth-core", () => ({
  getSessionForRequest: getSessionForRequestMock,
}));

function requestFor(path: string): NextRequest {
  return new NextRequest(`https://app.test${path}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  getSessionForRequestMock.mockResolvedValue({
    user: null,
    response: new NextResponse(),
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("redirect responses carry the refreshed session", () => {
  it("copies the refreshed session cookies onto the login redirect", async () => {
    const sessionResponse = new NextResponse();
    sessionResponse.cookies.set("sb-test-auth-token", "refreshed-token", {
      path: "/",
      maxAge: 3600,
    });
    sessionResponse.headers.set("cache-control", "no-cache");
    sessionResponse.headers.set("expires", "Thu, 01 Jan 1970 00:00:00 GMT");
    getSessionForRequestMock.mockResolvedValue({
      user: null,
      response: sessionResponse,
    });

    const res = await proxy(requestFor("/dashboard"));

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://app.test/login");
    expect(res.headers.get("set-cookie")).toContain(
      "sb-test-auth-token=refreshed-token"
    );
    expect(res.headers.get("cache-control")).toBe("no-cache");
    expect(res.headers.get("expires")).toBe("Thu, 01 Jan 1970 00:00:00 GMT");
    expect(res.headers.get("content-security-policy")).toContain("default-src");
  });

  it("copies cookie deletions onto the dashboard redirect (authed user on /login)", async () => {
    const sessionResponse = new NextResponse();
    sessionResponse.cookies.set("sb-test-auth-token", "", { path: "/", maxAge: 0 });
    getSessionForRequestMock.mockResolvedValue({
      user: { id: "u1" },
      response: sessionResponse,
    });

    const res = await proxy(requestFor("/login"));

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://app.test/dashboard");
    // maxAge: 0 → the browser is told to delete the cookie
    expect(res.headers.get("set-cookie")).toContain("sb-test-auth-token=;");
  });

  it("passes the session response through unchanged for non-redirect requests", async () => {
    const sessionResponse = new NextResponse();
    sessionResponse.cookies.set("sb-test-auth-token", "kept", { path: "/" });
    getSessionForRequestMock.mockResolvedValue({
      user: { id: "u1" },
      response: sessionResponse,
    });

    const res = await proxy(requestFor("/dashboard"));

    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toContain("sb-test-auth-token=kept");
    expect(res.headers.get("content-security-policy")).toBeTruthy();
  });
});

describe("CSP hardening (D1-11)", () => {
  it("includes object-src 'none' and base-uri 'self' in the production policy", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.resetModules();
    const { proxy: prodProxy } = await import("@/proxy");

    const res = await prodProxy(requestFor("/dashboard"));
    const csp = res.headers.get("content-security-policy") ?? "";

    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("'wasm-unsafe-eval'");
  });

  it("includes object-src 'none' and base-uri 'self' in the preview policy", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.resetModules();
    const { proxy: previewProxy } = await import("@/proxy");

    const res = await previewProxy(requestFor("/dashboard"));
    const csp = res.headers.get("content-security-policy") ?? "";

    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("'wasm-unsafe-eval'");
  });
});
