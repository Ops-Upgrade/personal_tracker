import { NextRequest, NextResponse } from "next/server";
import { createServerClient as createClient } from "@ops-upgrade/auth-core";
import { DEFAULT_AUTHENTICATED_ROUTE, AUTH_ROUTE } from "@/routes/config";
import { logError } from "@/lib/logger";

/**
 * Auth callback route handler.
 * Supabase redirects here after OAuth or magic link flows.
 * Exchanges the code for a session and redirects to dashboard.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") ?? DEFAULT_AUTHENTICATED_ROUTE;

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error) {
      const redirectResponse = NextResponse.redirect(`${origin}${next}`);
      redirectResponse.headers.set("Cache-Control", "no-store");
      return redirectResponse;
    }

    // Logged server-side; the redirect target stays identical. Never log
    // the code — it is a live session-granting secret.
    logError("api.auth.callback", error);
  }

  // If code exchange fails, redirect to login with error
  const redirectResponse = NextResponse.redirect(
    `${origin}${AUTH_ROUTE}?error=auth_callback_failed`
  );
  redirectResponse.headers.set("Cache-Control", "no-store");
  return redirectResponse;
}
