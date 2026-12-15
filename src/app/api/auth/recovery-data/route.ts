import { apiNoStoreJson } from "@/app/api/_helpers/apiNoStore";
import { createAdminClient } from "@/lib/supabase-admin";
import { logError } from "@/lib/logger";
import {
  emailLimiter,
  generateResetToken,
  ipLimiter,
} from "@ops-upgrade/auth-core/defense";
import crypto from "crypto";

const GENERIC_ERROR =
  "If this account exists and has a recovery key, you may reset your password.";

const recoveryDataLimiter = emailLimiter("recovery-data");

// Simple email format check: must contain @ with something on either side and a dot in the domain.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getSecret(): string {
  const s = process.env.SUPABASE_SECRET_KEY;
  if (!s) throw new Error("SUPABASE_SECRET_KEY is not set.");
  return s;
}

/**
 * Generate deterministic dummy recovery data for a non-existent user.
 * Uses HKDF with SUPABASE_SECRET_KEY + email so the output is consistent
 * across repeated requests for the same email but indistinguishable
 * from real encrypted data.
 */
function makeDummyRecoveryData(normalizedEmail: string): {
  recovery_salt: string;
  recovery_iv: string;
  recovery_wrapped_dek: string;
  reset_token: string;
} {
  const secret = getSecret();
  const infoPrefix = normalizedEmail;

  const saltBytes = Buffer.from(
    crypto.hkdfSync("sha256", secret, infoPrefix, "recovery-salt", 16)
  );
  const ivBytes = Buffer.from(
    crypto.hkdfSync("sha256", secret, infoPrefix, "recovery-iv", 12)
  );
  const dekBytes = Buffer.from(
    crypto.hkdfSync("sha256", secret, infoPrefix, "recovery-dek", 48)
  );
  const uuidBytes = Buffer.from(
    crypto.hkdfSync("sha256", secret, infoPrefix, "recovery-uuid", 16)
  );

  // Manipulate to form a valid UUID v4
  uuidBytes[6] = (uuidBytes[6] & 0x0f) | 0x40;
  uuidBytes[8] = (uuidBytes[8] & 0x3f) | 0x80;

  // Format as standard UUID string
  const hex = Array.from(uuidBytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const dummyUuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(
    12,
    16
  )}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;

  const dummyToken = generateResetToken(dummyUuid);

  return {
    recovery_salt: saltBytes.toString("base64"),
    recovery_iv: ivBytes.toString("base64"),
    recovery_wrapped_dek: dekBytes.toString("base64"),
    reset_token: dummyToken,
  };
}

export async function POST(request: Request) {
  // --- Parse body ---
  let email: string;
  try {
    const body = await request.json();
    email = typeof body.email === "string" ? body.email.trim() : "";
  } catch {
    return apiNoStoreJson({ error: GENERIC_ERROR }, { status: 400 });
  }

  if (!email) {
    return apiNoStoreJson({ error: GENERIC_ERROR }, { status: 400 });
  }

  // --- Fail fast for malformed emails (no DB touch) ---
  if (!EMAIL_RE.test(email)) {
    return apiNoStoreJson({ error: GENERIC_ERROR }, { status: 400 });
  }

  const normalizedEmail = email.toLowerCase();

  // --- Rate limiting ---
  let ipResult: Awaited<ReturnType<ReturnType<typeof ipLimiter>["limit"]>>;
  let emailResult: Awaited<
    ReturnType<ReturnType<typeof emailLimiter>["limit"]>
  >;
  try {
    [ipResult, emailResult] = await Promise.all([
      ipLimiter().limit(request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for") ?? "anonymous"),
      recoveryDataLimiter.limit(normalizedEmail),
    ]);
  } catch (err) {
    // Limiter outage: uniform generic body — never log the email.
    logError("api.auth.recovery-data", err);
    return apiNoStoreJson({ error: GENERIC_ERROR }, { status: 500 });
  }

  if (!ipResult.success || !emailResult.success) {
    return apiNoStoreJson(
      { error: "Too many requests. Please try again later." },
      { status: 429 }
    );
  }

  const admin = createAdminClient();

  try {
    // --- Indexed lookup on user_keys by email ---
    const { data: keyRow, error: keyError } = await admin
      .from("user_keys")
      .select("user_id, recovery_salt, recovery_iv, recovery_wrapped_dek")
      .eq("email", normalizedEmail)
      .maybeSingle();

    // A lookup failure is logged but the response still falls through to the
    // deterministic dummy data — enumeration parity holds. Never log the
    // email or real/dummy recovery material.
    if (keyError) {
      logError("api.auth.recovery-data.lookup", keyError);
    }

    // If query succeeded and row has recovery data, return real payload.
    if (!keyError && keyRow?.recovery_wrapped_dek) {
      const resetToken = generateResetToken(keyRow.user_id);
      return apiNoStoreJson({
        recovery_salt: keyRow.recovery_salt,
        recovery_iv: keyRow.recovery_iv,
        recovery_wrapped_dek: keyRow.recovery_wrapped_dek,
        reset_token: resetToken,
      });
    }

    // --- Return deterministic dummy data for non-existent users (or users
    //     without recovery keys) to prevent email enumeration. ---
    const dummy = makeDummyRecoveryData(normalizedEmail);
    return apiNoStoreJson(dummy);
  } catch (err) {
    // HKDF / token generation failure: uniform generic body.
    logError("api.auth.recovery-data", err);
    return apiNoStoreJson({ error: GENERIC_ERROR }, { status: 500 });
  }
}
