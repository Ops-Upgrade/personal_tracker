import { apiNoStoreJson } from "@/app/api/_helpers/apiNoStore";
import { logError } from "@/lib/logger";
import {
  createLoginGuard,
  createUpstashLoginGuardStore,
  ipLimiter,
  mintLoginTicket,
} from "@ops-upgrade/auth-core/defense";

/**
 * Login pre-flight guard (public route).
 *
 * Issues a short-lived single-use ticket when the account is not
 * throttled, and a uniform 429 with Retry-After when it is. All throttle
 * logic and thresholds live in auth-core — this file carries none.
 * No account-existence checks are made anywhere; responses and timing
 * stay uniform.
 */

const TOO_MANY = "Too many requests. Please try again later.";
const INVALID_REQUEST = "Invalid request.";
const SERVER_ERROR = "Something went wrong. Please try again.";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const loginGuard = createLoginGuard(createUpstashLoginGuardStore());

function clientIp(request: Request): string {
  return (
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for") ??
    "anonymous"
  );
}

export async function POST(request: Request) {
  let email = "";
  try {
    const body = await request.json();
    email = typeof body.email === "string" ? body.email : "";
  } catch {
    return apiNoStoreJson({ error: INVALID_REQUEST }, { status: 400 });
  }

  email = email.trim().toLowerCase();
  if (!email || !EMAIL_RE.test(email)) {
    return apiNoStoreJson({ error: INVALID_REQUEST }, { status: 400 });
  }

  let ipResult: Awaited<ReturnType<ReturnType<typeof ipLimiter>["limit"]>>;
  try {
    ipResult = await ipLimiter().limit(clientIp(request));
  } catch (err) {
    // Never log the email — this is a public route.
    logError("api.auth.login-guard", err);
    return apiNoStoreJson({ error: SERVER_ERROR }, { status: 500 });
  }
  if (!ipResult.success) {
    return apiNoStoreJson(
      { error: TOO_MANY },
      {
        status: 429,
        headers: {
          "Retry-After": String(
            Math.max(1, Math.ceil((ipResult.reset - Date.now()) / 1000))
          ),
        },
      }
    );
  }

  let retryAfterMs: number;
  try {
    retryAfterMs = await loginGuard.retryAfterMs(email);
  } catch (err) {
    logError("api.auth.login-guard", err);
    return apiNoStoreJson({ error: SERVER_ERROR }, { status: 500 });
  }
  if (retryAfterMs > 0) {
    return apiNoStoreJson(
      { error: TOO_MANY },
      {
        status: 429,
        headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) },
      }
    );
  }

  try {
    const ticket = mintLoginTicket(email);
    return apiNoStoreJson({ ticket });
  } catch (err) {
    logError("api.auth.login-guard", err);
    return apiNoStoreJson({ error: SERVER_ERROR }, { status: 500 });
  }
}
