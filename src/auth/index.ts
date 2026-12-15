// Beach Day sign-in, browser side (D-007). Owner: supabase-auth-engineer (Juno). No rendering: screens are Remy's (src/ui/auth/**)
// and the console's sign-in states are Otto's (console/**), from Wren's docs/design/ux/auth-flows.md.
//
// LOAD THIS MODULE ONLY WITH A DYNAMIC import() (auth.md §7, §12): when someone opens the Account sheet, the console or an
// /auth/* page. The forecast must never wait for Supabase, and the service worker never precaches this code.
//     const auth = await import("../auth/index.ts");
//
// ─── Exported API ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// Every call resolves (never throws) to `{ ok: true, … }` or `{ ok: false, error: AuthErrorKind }`. Map `error` to a copy key
// with Wren's error map (auth-flows.md §5); never show Supabase's own text. There is no role anywhere in this API: the server
// decides (each /api/* call reads public.profiles.role). The console shows its "not authorised" state on a 403 from /api/*.
//
// Configuration and state
//   isConfigured(): boolean                          false in a local build without the public pair → show auth.unavailable.*
//   SIGN_UP_OPEN: boolean                            show "Create account" only when true (UX only; lead decision L4 open)
//   PASSWORD_MIN_LENGTH: number                      {min} in auth.hint.passwordLength / auth.error.passwordShort (L5 open)
//   getAccessToken(): Promise<string | null>         for `Authorization: Bearer <token>` on every /api/* fetch (Otto)
//   getSessionSummary(): Promise<{ signedIn, email }> email only for "Signed in as {email}"
//   onAuthChange(listener): () => void               listener({ event, signedIn, email }); event is one of
//                                                    initial | signed_in | signed_out | token_refreshed | user_updated |
//                                                    password_recovery | mfa_verified. Returns unsubscribe. Keep it synchronous.
//
// Email and password (auth-flows.md §4.1, §4.2, §4.5)
//   signUp(email, password) → { ok, signedIn }        signedIn false → "Check your email" screen (code first)
//   resendSignUpEmail(email)                          Send again (60 s cooldown is the screen's)
//   verifyEmailCode(email, code, "signup" | "recovery")  the emailed code typed in the app; signup signs in, recovery opens the
//                                                    new-password form
//   signInWithPassword(email, password)
//   requestPasswordReset(email)                       same answer whether or not the account exists
//   setNewPassword(password, via) → { ok, otherSessionsEnded, signedOut }
//       via "code" | "account": then signOut others → this device stays signed in (auth.recovery.done)
//       via "link" (on /auth/confirm): then signOut global → signed out everywhere (auth.recovery.doneLink, offer Sign in)
//   signOut("local")   Sign out (this device)        signOut("global")   Sign out everywhere (stays signed in if it fails)
//
// Continue with Google (auth-flows.md §4.4)
//   continueWithGoogle(next?)                         navigates away to Google; resolves only if it couldn't start.
//                                                    `next` = same-origin path to return to (e.g. "/console/"); anything else → "/"
//   completeOAuthCallback() → { ok, next }            on /auth/callback load: strips ?code/error/next from the URL, exchanges the
//                                                    code. Then location.assign(next). error "other_browser" = the link was opened
//                                                    in another app or browser (auth.link.otherBrowser.*); "provider_cancelled" =
//                                                    the person cancelled at Google
//
// Email links on /auth/confirm (auth-flows.md §4.3, §4.5; verify only after a tap)
//   readConfirmLink() → { type: "email" | "recovery", tokenHash } | null    call on load; strips the URL at once; null → auth.link.expired.*
//   confirmSignUpLink(link)                           after the tap; verifies, then signs this browser out (auth.confirmed.linkBody)
//   verifyRecoveryLink(link)                          after the tap; then show the new-password form → setNewPassword(pw, "link")
//
// Helpers: safeNext(next, origin), AUTH_CALLBACK_PATH, AUTH_CONFIRM_PATH, types AuthErrorKind, AuthOutcome, AuthEvent, ConfirmLink.
// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
import { createAuthApi, type AuthApi, type AuthOutcome, type ConfirmLink, type PasswordChangeVia } from "./api.ts";
import { createAuthClient } from "./client.ts";
import { readPublicConfig } from "./config.ts";

export type { AuthApi, AuthEvent, AuthEventName, AuthOutcome, ConfirmLink, PasswordChangeVia, SessionSummary } from "./api.ts";
export type { AuthErrorKind } from "./errors.ts";
export { AUTH_CALLBACK_PATH, AUTH_CONFIRM_PATH, PASSWORD_MIN_LENGTH, SIGN_UP_OPEN } from "./config.ts";
export { safeNext } from "./redirects.ts";

let instance: AuthApi | undefined;

/** The page's one auth instance, built on first use from the public pair Vite baked into this build. */
export function auth(): AuthApi {
  if (!instance) {
    const config = readPublicConfig();
    instance = createAuthApi({
      client: config ? createAuthClient(config) : null,
      location: window.location,
      history: window.history,
      isOnline: () => navigator.onLine,
    });
  }
  return instance;
}

export const isConfigured = (): boolean => auth().isConfigured();
export const getAccessToken = (): Promise<string | null> => auth().getAccessToken();
export const getSessionSummary: AuthApi["getSessionSummary"] = () => auth().getSessionSummary();
export const onAuthChange: AuthApi["onAuthChange"] = (listener) => auth().onAuthChange(listener);
export const signUp: AuthApi["signUp"] = (email, password) => auth().signUp(email, password);
export const resendSignUpEmail: AuthApi["resendSignUpEmail"] = (email) => auth().resendSignUpEmail(email);
export const signInWithPassword: AuthApi["signInWithPassword"] = (email, password) => auth().signInWithPassword(email, password);
export const continueWithGoogle: AuthApi["continueWithGoogle"] = (next) => auth().continueWithGoogle(next);
export const requestPasswordReset: AuthApi["requestPasswordReset"] = (email) => auth().requestPasswordReset(email);
export const verifyEmailCode: AuthApi["verifyEmailCode"] = (email, code, purpose) => auth().verifyEmailCode(email, code, purpose);
export const setNewPassword = (password: string, via: PasswordChangeVia): ReturnType<AuthApi["setNewPassword"]> => auth().setNewPassword(password, via);
export const signOut = (scope: "local" | "global"): Promise<AuthOutcome> => auth().signOut(scope);
export const completeOAuthCallback: AuthApi["completeOAuthCallback"] = () => auth().completeOAuthCallback();
export const readConfirmLink = (): ConfirmLink | null => auth().readConfirmLink();
export const confirmSignUpLink: AuthApi["confirmSignUpLink"] = (link) => auth().confirmSignUpLink(link);
export const verifyRecoveryLink: AuthApi["verifyRecoveryLink"] = (link) => auth().verifyRecoveryLink(link);
