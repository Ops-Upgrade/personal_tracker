import { NextResponse } from "next/server";
import { apiNoStoreJson } from "@/app/api/_helpers/apiNoStore";

/**
 * CSRF defense-in-depth for mutating routes (D1-12).
 *
 * The Supabase session cookie is scoped to the whole registrable domain
 * (`*.ops-upgrade.net`), so SameSite=Lax alone is not the last word: if a
 * browser sends an Origin header, it must be the app's own origin. A
 * missing Origin header means a non-browser client (curl, tests) and is
 * allowed — such clients cannot be tricked into carrying the session
 * cookie cross-site.
 *
 * Returns the 403 response the route should return, or null to proceed.
 */

const PROD_ORIGIN = "https://personal.ops-upgrade.net";
const DEV_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
// Vercel preview deployments are served from *.vercel.app (they cannot
// domain-match the prod cookie), so preview requests carry a preview origin.
const VERCEL_PREVIEW_RE = /^https:\/\/[^/]+\.vercel\.app$/;

export function assertSameOrigin(request: Request): NextResponse | null {
  const origin = request.headers.get("origin");
  if (!origin) return null;
  if (origin === PROD_ORIGIN) return null;
  if (DEV_ORIGIN_RE.test(origin)) return null;
  if (process.env.VERCEL_ENV === "preview" && VERCEL_PREVIEW_RE.test(origin)) {
    return null;
  }
  return apiNoStoreJson({ error: "Forbidden" }, { status: 403 });
}
