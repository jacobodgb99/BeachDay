// Committed auth constants for the browser (D-007). Owner: supabase-auth-engineer (Juno). Changed through git only:
// src/auth/** is on the console allow-list's DENY list, so no agent can flip these through the console (console rules §3, §6).

/**
 * Whether the app SHOWS "Create account". UX only (Ward's D9, auth.md §13): the real control is the Supabase dashboard setting
 * "Allow new users to sign up", enforced by the Auth server. The two must match (SEC-18, checked in the lead's setup record).
 *
 * Lead decision L4 (sign-up on or off) is OPEN. `true` mirrors Supabase's default for a new project (sign-up allowed). If the lead
 * turns sign-up off in the dashboard, set this to `false` in the same change.
 */
export const SIGN_UP_OPEN: boolean = true;

/**
 * Minimum password length the forms hint at and check before submitting (`auth.hint.passwordLength`, `{min}`). UX only: the
 * Supabase dashboard setting is the control. Lead decision L5 is OPEN; 15 is the architect's proposal (auth.md §6, citing OWASP
 * and NIST SP 800-63B). Must match the dashboard value. No composition rules; paste and password managers stay allowed.
 */
export const PASSWORD_MIN_LENGTH = 15;

/** Canonical auth routes (auth.md §7). Exactly these two are in Supabase's Redirect URLs list, as full production URLs. */
export const AUTH_CALLBACK_PATH = "/auth/callback"; // Continue with Google (PKCE return) only
export const AUTH_CONFIRM_PATH = "/auth/confirm"; //  every email link: ?token_hash=…&type=email|recovery

/** The public pair, read from the build (VITE_*, public by design). Null when either is missing or malformed (a local build). */
export interface PublicSupabaseConfig {
  readonly url: string;
  readonly publishableKey: string;
}

const PROJECT_URL = /^https:\/\/[a-z0-9]+\.supabase\.co$/;
const PUBLISHABLE_KEY = /^sb_publishable_[A-Za-z0-9_-]{10,}$/;

/** Validates the pair with the same shape rules as the build check and the Functions' env guard. Never throws. */
export function publicConfigFrom(url: unknown, publishableKey: unknown): PublicSupabaseConfig | null {
  if (typeof url !== "string" || !PROJECT_URL.test(url)) return null;
  if (typeof publishableKey !== "string" || !PUBLISHABLE_KEY.test(publishableKey)) return null;
  return { url, publishableKey };
}

/** The pair Vite baked into this build, or null. */
export function readPublicConfig(): PublicSupabaseConfig | null {
  return publicConfigFrom(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);
}
