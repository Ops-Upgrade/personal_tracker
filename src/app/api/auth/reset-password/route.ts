import { apiNoStoreJson } from "@/app/api/_helpers/apiNoStore";
import { assertSameOrigin } from "@/app/api/_helpers/sameOrigin";
import { createAdminClient } from "@/lib/supabase-admin";
import {
  consumeResetToken,
  createUpstashConsumedStore,
  emailLimiter,
  ipLimiter,
} from "@ops-upgrade/auth-core/defense";

const GENERIC_ERROR = "Invalid request.";

const resetPasswordLimiter = emailLimiter("reset-password");

// Single-use marking for reset tokens (sha256-at-rest in Upstash).
const consumedStore = createUpstashConsumedStore();

export async function POST(request: Request) {
  const originRejection = assertSameOrigin(request);
  if (originRejection) return originRejection;

  // --- Parse body ---
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return apiNoStoreJson({ error: GENERIC_ERROR }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim() : "";
  const reset_token =
    typeof body.reset_token === "string" ? body.reset_token : "";
  const new_password =
    typeof body.new_password === "string" ? body.new_password : "";
  const new_salt = typeof body.new_salt === "string" ? body.new_salt : "";
  const new_iv = typeof body.new_iv === "string" ? body.new_iv : "";
  const new_wrapped_dek =
    typeof body.new_wrapped_dek === "string" ? body.new_wrapped_dek : "";

  if (
    !email ||
    !reset_token ||
    !new_password ||
    !new_salt ||
    !new_iv ||
    !new_wrapped_dek
  ) {
    return apiNoStoreJson({ error: GENERIC_ERROR }, { status: 400 });
  }

  const normalizedEmail = email.toLowerCase();

  // --- Rate limiting ---
  const [ipResult, emailResult] = await Promise.all([
    ipLimiter().limit(request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for") ?? "anonymous"),
    resetPasswordLimiter.limit(normalizedEmail),
  ]);

  if (!ipResult.success || !emailResult.success) {
    return apiNoStoreJson(
      { error: "Too many requests. Please try again later." },
      { status: 429 }
    );
  }

  // --- Verify proof token (single-use; extracts userId; may be a dummy
  //     UUID from recovery-data so we MUST check user_keys below before
  //     acting) ---
  const tokenPayload = await consumeResetToken(reset_token, consumedStore);
  if (!tokenPayload) {
    return apiNoStoreJson({ error: GENERIC_ERROR }, { status: 400 });
  }

  const admin = createAdminClient();

  // --- Indexed lookup on user_keys by email (widened to include the current
  //     key material so a failed auth update can be rolled back) ---
  const { data: keyRow, error: lookupError } = await admin
    .from("user_keys")
    .select("user_id, salt, iv, wrapped_dek, updated_at")
    .eq("email", normalizedEmail)
    .maybeSingle();

  // If the user doesn't exist in user_keys, reject — even if the token
  // signature was valid (it could be a dummy token from a non-existent
  // email's recovery-data response).
  if (lookupError || !keyRow) {
    return apiNoStoreJson({ error: GENERIC_ERROR }, { status: 400 });
  }

  // Verify the token's userId matches the actual user_id from user_keys.
  if (tokenPayload.userId !== keyRow.user_id) {
    return apiNoStoreJson({ error: GENERIC_ERROR }, { status: 400 });
  }

  // --- Update user_keys with new password-wrapped DEK ---
  const { error: keyError } = await admin
    .from("user_keys")
    .update({
      salt: new_salt,
      iv: new_iv,
      wrapped_dek: new_wrapped_dek,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", keyRow.user_id);

  if (keyError) {
    return apiNoStoreJson({ error: GENERIC_ERROR }, { status: 400 });
  }

  // --- Update Supabase auth password ---
  const { error: authError } = await admin.auth.admin.updateUserById(
    keyRow.user_id,
    { password: new_password }
  );

  if (authError) {
    // ROLLBACK: restore the previous password-wrapped DEK. Without this the
    // account is left with keys wrapped for the NEW password while auth still
    // accepts the OLD one — login succeeds but decryption fails.
    await admin
      .from("user_keys")
      .update({
        salt: keyRow.salt,
        iv: keyRow.iv,
        wrapped_dek: keyRow.wrapped_dek,
        updated_at: keyRow.updated_at,
      })
      .eq("user_id", keyRow.user_id);
    return apiNoStoreJson({ error: GENERIC_ERROR }, { status: 400 });
  }

  return apiNoStoreJson({ success: true });
}
