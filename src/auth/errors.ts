// Maps Supabase Auth errors to one closed set of kinds the screens key on (Wren's error map, docs/design/ux/auth-flows.md §5).
// The screens never show Supabase's own message text: each kind maps to a copy key. Never render `error.message` or a URL's
// `error_description` (console rules §9).

export type AuthErrorKind =
  | "invalid_credentials" //  auth.error.signInFailed
  | "email_not_confirmed" //  auth.error.emailNotConfirmed (or signInFailed, per Wren's note)
  | "weak_password" //        auth.error.passwordShort / passwordWeak
  | "same_password" //        auth.error.passwordSame
  | "rate_limited" //         auth.error.rateLimited
  | "expired_or_invalid" //   typed code: auth.error.codeInvalid; email link or Google return: auth.link.expired.*
  | "signup_disabled" //      auth.signUp.closed.*
  | "session_missing" //      not signed in, or the session ended: silent sign-out, then auth.expired.* where it applies
  | "provider_cancelled" //   Google access_denied: auth.google.cancelled
  | "provider_failed" //      other Google return errors, provider_disabled: auth.google.failed
  | "other_browser" //        /auth/callback with ?code= but no stored verifier: auth.link.otherBrowser.*
  | "invalid_link" //         /auth/confirm or /auth/callback without the parameters it needs: auth.link.expired.*
  | "offline" //              auth.error.offline
  | "unavailable" //          network error, 5xx, request_timeout, unexpected_failure: auth.unavailable.*
  | "not_configured" //       this build has no Supabase public pair (local build): auth.unavailable.*
  | "unknown"; //             auth.error.unknown

const BY_CODE: Readonly<Record<string, AuthErrorKind>> = {
  invalid_credentials: "invalid_credentials",
  email_not_confirmed: "email_not_confirmed",
  weak_password: "weak_password",
  same_password: "same_password",
  over_request_rate_limit: "rate_limited",
  over_email_send_rate_limit: "rate_limited",
  otp_expired: "expired_or_invalid",
  flow_state_expired: "expired_or_invalid",
  flow_state_not_found: "expired_or_invalid",
  bad_code_verifier: "expired_or_invalid",
  signup_disabled: "signup_disabled",
  session_expired: "session_missing",
  session_not_found: "session_missing",
  refresh_token_not_found: "session_missing",
  refresh_token_already_used: "session_missing",
  user_not_found: "session_missing",
  provider_disabled: "provider_failed",
  pkce_code_verifier_not_found: "other_browser",
  request_timeout: "unavailable",
  unexpected_failure: "unavailable",
  hook_timeout: "unavailable",
  hook_timeout_after_retry: "unavailable",
};

const field = (e: unknown, k: string): unknown => (typeof e === "object" && e !== null ? (e as Record<string, unknown>)[k] : undefined);

/**
 * One kind for any error a supabase-js call returned or threw. `online` is navigator.onLine at the time of the failure: a
 * network failure while offline is "offline", otherwise "unavailable".
 */
export function toAuthErrorKind(error: unknown, online: boolean): AuthErrorKind {
  const code = field(error, "code");
  const name = field(error, "name");
  const status = field(error, "status");
  if (typeof code === "string" && code in BY_CODE) return BY_CODE[code] ?? "unknown";
  if (name === "AuthPKCECodeVerifierMissingError") return "other_browser";
  if (name === "AuthSessionMissingError") return "session_missing";
  if (name === "AuthWeakPasswordError") return "weak_password";
  const network = name === "AuthRetryableFetchError" || error instanceof TypeError || status === 0;
  if (network || (typeof status === "number" && status >= 500)) return online ? "unavailable" : "offline";
  if (status === 429) return "rate_limited";
  return "unknown";
}

/** Errors Supabase puts in the Google return URL (`?error=…&error_code=…`). Only the codes are read, never the description. */
export function oauthReturnErrorKind(error: string | null, errorCode: string | null): AuthErrorKind {
  if (errorCode !== null && errorCode in BY_CODE) {
    const kind = BY_CODE[errorCode];
    if (kind === "signup_disabled" || kind === "expired_or_invalid") return kind;
  }
  if (error === "access_denied") return "provider_cancelled";
  return "provider_failed";
}
