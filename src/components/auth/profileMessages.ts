/**
 * Fixed user-facing error strings for the profile page (D1-5).
 *
 * Raw Supabase error detail must never reach the UI. The real error is
 * logged to the console by the caller; the user only ever sees these
 * opaque strings.
 */
export const PROFILE_ERROR_MESSAGES = {
  avatar: "Avatar upload failed. Please try again.",
  name: "Failed to update name. Please try again.",
} as const;

export type ProfileErrorKind = keyof typeof PROFILE_ERROR_MESSAGES;

/** Map a failing profile operation to its fixed, opaque user-facing string. */
export function profileErrorMessage(kind: ProfileErrorKind): string {
  return PROFILE_ERROR_MESSAGES[kind];
}
