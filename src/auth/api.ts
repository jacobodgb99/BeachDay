// The sign-in flows as plain async functions (no rendering). Built by createAuthApi from a client and the page's location and
// history, so tests can run them in Node with a fake Supabase. src/auth/index.ts exports the browser instance.
//
// Rules this file keeps (auth.md §6–§7, console rules §7 and §9, Wren's auth-flows.md §4):
//   - No role anywhere: the server decides (every /api/* call reads public.profiles.role). The UI may only react to 403.
//   - No Supabase message text and no URL `error_description` leaves this file: failures are an AuthErrorKind.
//   - /auth/callback is the only place a PKCE code becomes a session; /auth/confirm only verifies a token_hash, behind a tap.
//   - token_hash, type, code and error params are stripped from the address bar with history.replaceState as soon as they are read.
//   - Sign-outs always pass a scope (the supabase-js default is global): local = this device, global = everywhere,
//     others = every other session (after an in-app password change).
//   - Nothing is written to web storage here; supabase-js keeps its own session key (sb-<ref>-auth-token).
import type { AuthChangeEvent, EmailOtpType, Session, SupabaseClient } from "@supabase/supabase-js";
import { SIGN_UP_OPEN } from "./config.ts";
import { oauthReturnErrorKind, toAuthErrorKind, type AuthErrorKind } from "./errors.ts";
import { emailRedirectTo, oauthRedirectTo, safeNext } from "./redirects.ts";

export type AuthOutcome<T extends object = Record<never, never>> = ({ readonly ok: true } & T) | { readonly ok: false; readonly error: AuthErrorKind };

/** What a screen needs to know about the session. Deliberately no role. */
export interface SessionSummary {
  readonly signedIn: boolean;
  /** For "Signed in as {email}" only. Never used for a decision. */
  readonly email: string | null;
}

export type AuthEventName = "initial" | "signed_in" | "signed_out" | "token_refreshed" | "user_updated" | "password_recovery" | "mfa_verified";
export interface AuthEvent extends SessionSummary {
  readonly event: AuthEventName;
}

/** A /auth/confirm link, read once (and already stripped from the URL). */
export interface ConfirmLink {
  readonly type: "email" | "recovery";
  readonly tokenHash: string;
}

/** How a new password was reached: decides which sessions end afterwards (auth.md §6, Ward's D7). */
export type PasswordChangeVia = "code" | "account" | "link";

export interface AuthApiDeps {
  /** null when this build has no Supabase public pair: every call answers `not_configured` and touches nothing. */
  readonly client: SupabaseClient | null;
  readonly location: { readonly origin: string; readonly href: string; readonly pathname: string };
  readonly history: { readonly state: unknown; replaceState(data: unknown, unused: string, url?: string | URL | null): void };
  readonly isOnline: () => boolean;
  /** Defaults to the committed SIGN_UP_OPEN constant. */
  readonly signUpOpen?: boolean;
}

export interface AuthApi {
  isConfigured(): boolean;
  /** The current access token for `Authorization: Bearer …` on /api/* calls, refreshed by supabase-js if needed; null if signed out. */
  getAccessToken(): Promise<string | null>;
  getSessionSummary(): Promise<SessionSummary>;
  /** Session changes, also from other tabs. Returns an unsubscribe function. Keep the callback quick and synchronous. */
  onAuthChange(listener: (e: AuthEvent) => void): () => void;

  signUp(email: string, password: string): Promise<AuthOutcome<{ readonly signedIn: boolean }>>;
  resendSignUpEmail(email: string): Promise<AuthOutcome>;
  signInWithPassword(email: string, password: string): Promise<AuthOutcome>;
  /** Leaves the page for Google (top-level navigation). Resolves only if it could not start. `next` is a same-origin path. */
  continueWithGoogle(next?: string): Promise<AuthOutcome<{ readonly url: string }>>;
  requestPasswordReset(email: string): Promise<AuthOutcome>;
  /** The emailed code, typed in the app. signup: confirms and signs in. recovery: signs in for the new-password form. */
  verifyEmailCode(email: string, code: string, purpose: "signup" | "recovery"): Promise<AuthOutcome>;
  /** updateUser({ password }), then ends sessions: code/account → others (stay signed in); link → global (signed out). */
  setNewPassword(password: string, via: PasswordChangeVia): Promise<AuthOutcome<{ readonly otherSessionsEnded: boolean; readonly signedOut: boolean }>>;
  signOut(scope: "local" | "global"): Promise<AuthOutcome>;

  /** /auth/callback: reads code / error / next, strips them, exchanges the code. Success gives a same-origin `next`. */
  completeOAuthCallback(): Promise<AuthOutcome<{ readonly next: string }>>;
  /** /auth/confirm on load: reads token_hash and type, strips them from the URL at once. null if the link is unusable. */
  readConfirmLink(): ConfirmLink | null;
  /** /auth/confirm, type=email, after the tap: verifyOtp({ token_hash, type: 'email' }), then signOut({ scope: 'local' }). */
  confirmSignUpLink(link: ConfirmLink): Promise<AuthOutcome>;
  /** /auth/confirm, type=recovery, after the tap: verifyOtp({ token_hash, type: 'recovery' }). The session is for the form only. */
  verifyRecoveryLink(link: ConfirmLink): Promise<AuthOutcome>;
}

const EVENT_NAMES: Readonly<Record<AuthChangeEvent, AuthEventName>> = {
  INITIAL_SESSION: "initial",
  SIGNED_IN: "signed_in",
  SIGNED_OUT: "signed_out",
  TOKEN_REFRESHED: "token_refreshed",
  USER_UPDATED: "user_updated",
  PASSWORD_RECOVERY: "password_recovery",
  MFA_CHALLENGE_VERIFIED: "mfa_verified",
};

const TOKEN_HASH = /^[A-Za-z0-9_-]{8,512}$/;
const summary = (s: Session | null): SessionSummary => ({ signedIn: s !== null, email: s?.user.email ?? null });
const normaliseEmail = (email: string): string => email.trim();
const normaliseCode = (code: string): string => code.replace(/\s+/g, "");

export function createAuthApi(deps: AuthApiDeps): AuthApi {
  const { client, location, history } = deps;
  const signUpOpen = deps.signUpOpen ?? SIGN_UP_OPEN;
  const failed = (error: AuthErrorKind): { readonly ok: false; readonly error: AuthErrorKind } => ({ ok: false, error });
  const fromError = (error: unknown) => failed(toAuthErrorKind(error, deps.isOnline()));
  /** Runs a call; a throw (network, storage) is an error like any other. */
  const attempt = async <T>(fn: (c: SupabaseClient) => Promise<T>): Promise<{ value: T } | { thrown: unknown }> => {
    try {
      return { value: await fn(client as SupabaseClient) };
    } catch (thrown) {
      return { thrown };
    }
  };
  /** Replaces the current URL with its bare path: no query, no fragment. */
  const stripUrl = (): void => {
    history.replaceState(history.state, "", location.pathname);
  };

  const hasSession = async (c: SupabaseClient): Promise<boolean> => {
    try {
      const { data } = await c.auth.getSession();
      return data.session !== null;
    } catch {
      return true; // unknown: assume a session may remain
    }
  };

  const signOutScope = async (scope: "local" | "global" | "others"): Promise<boolean> => {
    if (!client) return false;
    const r = await attempt((c) => c.auth.signOut({ scope }));
    return "value" in r && r.value.error === null;
  };

  return {
    isConfigured: () => client !== null,

    async getAccessToken() {
      if (!client) return null;
      const r = await attempt((c) => c.auth.getSession());
      if (!("value" in r) || r.value.error) return null;
      return r.value.data.session?.access_token ?? null;
    },

    async getSessionSummary() {
      if (!client) return { signedIn: false, email: null };
      const r = await attempt((c) => c.auth.getSession());
      if (!("value" in r) || r.value.error) return { signedIn: false, email: null };
      return summary(r.value.data.session);
    },

    onAuthChange(listener) {
      if (!client) return () => undefined;
      const { data } = client.auth.onAuthStateChange((event, session) => {
        listener({ event: EVENT_NAMES[event] ?? "user_updated", ...summary(session) });
      });
      return () => data.subscription.unsubscribe();
    },

    async signUp(email, password) {
      if (!client) return failed("not_configured");
      if (!signUpOpen) return failed("signup_disabled");
      const r = await attempt((c) =>
        c.auth.signUp({ email: normaliseEmail(email), password, options: { emailRedirectTo: emailRedirectTo(location.origin) } }),
      );
      if (!("value" in r)) return fromError(r.thrown);
      if (r.value.error) return fromError(r.value.error);
      // With "Confirm email" on, session is null and the person types the emailed code next. The screen is the same whether or
      // not the address already had an account (Supabase returns an obfuscated user then).
      return { ok: true, signedIn: r.value.data.session !== null };
    },

    async resendSignUpEmail(email) {
      if (!client) return failed("not_configured");
      const r = await attempt((c) =>
        c.auth.resend({ type: "signup", email: normaliseEmail(email), options: { emailRedirectTo: emailRedirectTo(location.origin) } }),
      );
      if (!("value" in r)) return fromError(r.thrown);
      return r.value.error ? fromError(r.value.error) : { ok: true };
    },

    async signInWithPassword(email, password) {
      if (!client) return failed("not_configured");
      const r = await attempt((c) => c.auth.signInWithPassword({ email: normaliseEmail(email), password }));
      if (!("value" in r)) return fromError(r.thrown);
      return r.value.error ? fromError(r.value.error) : { ok: true };
    },

    async continueWithGoogle(next) {
      if (!client) return failed("not_configured");
      const redirectTo = oauthRedirectTo(location.origin, next);
      const r = await attempt((c) => c.auth.signInWithOAuth({ provider: "google", options: { redirectTo } }));
      if (!("value" in r)) return fromError(r.thrown);
      if (r.value.error || !r.value.data.url) return fromError(r.value.error);
      return { ok: true, url: r.value.data.url };
    },

    async requestPasswordReset(email) {
      if (!client) return failed("not_configured");
      const r = await attempt((c) => c.auth.resetPasswordForEmail(normaliseEmail(email), { redirectTo: emailRedirectTo(location.origin) }));
      if (!("value" in r)) return fromError(r.thrown);
      // Supabase answers the same whether or not the address has an account; so does the screen.
      // Supabase's email-send limit is per address, so showing it would reveal that this address already got an email: answer as a
      // success. The per-IP request limit says nothing about the account and stays an error.
      if (r.value.error && (r.value.error as { code?: string }).code === "over_email_send_rate_limit") return { ok: true };
      return r.value.error ? fromError(r.value.error) : { ok: true };
    },

    async verifyEmailCode(email, code, purpose) {
      if (!client) return failed("not_configured");
      const token = normaliseCode(code);
      if (token.length === 0) return failed("expired_or_invalid");
      const type: EmailOtpType = purpose === "signup" ? "email" : "recovery";
      const r = await attempt((c) => c.auth.verifyOtp({ email: normaliseEmail(email), token, type }));
      if (!("value" in r)) return fromError(r.thrown);
      return r.value.error ? fromError(r.value.error) : { ok: true };
    },

    async setNewPassword(password, via) {
      if (!client) return failed("not_configured");
      const r = await attempt((c) => c.auth.updateUser({ password }));
      if (!("value" in r)) return fromError(r.thrown);
      if (r.value.error) return fromError(r.value.error);
      if (via === "link") {
        // Reset by link: end every session, this one too (Ward's D7). If the server can't be reached, still leave no session
        // in this browser, and say the other devices may still be signed in.
        const everywhere = await signOutScope("global");
        if (!everywhere) await signOutScope("local");
        return { ok: true, otherSessionsEnded: everywhere, signedOut: everywhere || !(await hasSession(client)) };
      }
      // Reset by code in the app, or a change from the Account sheet: this device stays signed in.
      const others = await signOutScope("others");
      return { ok: true, otherSessionsEnded: others, signedOut: false };
    },

    async signOut(scope) {
      if (!client) return failed("not_configured");
      const r = await attempt((c) => c.auth.signOut({ scope }));
      if (scope === "local") {
        // local removes the session before it calls the server; success means "no session left here".
        if ("value" in r && r.value.error === null) return { ok: true };
        return (await hasSession(client)) ? fromError("value" in r ? r.value.error : r.thrown) : { ok: true };
      }
      // global: supabase-js keeps the session when the server can't confirm. Report it; never fall back to local silently.
      if (!("value" in r)) return fromError(r.thrown);
      return r.value.error ? fromError(r.value.error) : { ok: true };
    },

    async completeOAuthCallback() {
      const url = new URL(location.href);
      const hash = new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : url.hash);
      const read = (k: string): string | null => url.searchParams.get(k) ?? hash.get(k);
      const code = url.searchParams.get("code");
      const error = read("error");
      const errorCode = read("error_code");
      const next = safeNext(url.searchParams.get("next"), location.origin);
      stripUrl(); // the code, error and next never stay in the address bar or history
      if (!client) return failed("not_configured");
      if (error !== null || errorCode !== null) return failed(oauthReturnErrorKind(error, errorCode));
      if (code === null || code.length === 0 || code.length > 1024) return failed("invalid_link");
      const r = await attempt((c) => c.auth.exchangeCodeForSession(code));
      if (!("value" in r)) return fromError(r.thrown);
      if (r.value.error) return fromError(r.value.error); // no stored verifier → other_browser
      return { ok: true, next };
    },

    readConfirmLink() {
      const url = new URL(location.href);
      const tokenHash = url.searchParams.get("token_hash");
      const type = url.searchParams.get("type");
      stripUrl(); // strip whether or not the link is usable, and before any verification (AC-A10, TH-20)
      if (tokenHash === null || !TOKEN_HASH.test(tokenHash)) return null;
      if (type !== "email" && type !== "recovery") return null;
      return { type, tokenHash };
    },

    async confirmSignUpLink(link) {
      if (!client) return failed("not_configured");
      if (link.type !== "email") return failed("invalid_link");
      const r = await attempt((c) => c.auth.verifyOtp({ token_hash: link.tokenHash, type: "email" }));
      if (!("value" in r)) return fromError(r.thrown);
      if (r.value.error) return fromError(r.value.error);
      // Leave no session in whatever browser the mail app opened (Ward's D7): the page says "Open Beach Day and sign in".
      await signOutScope("local");
      return { ok: true };
    },

    async verifyRecoveryLink(link) {
      if (!client) return failed("not_configured");
      if (link.type !== "recovery") return failed("invalid_link");
      const r = await attempt((c) => c.auth.verifyOtp({ token_hash: link.tokenHash, type: "recovery" }));
      if (!("value" in r)) return fromError(r.thrown);
      return r.value.error ? fromError(r.value.error) : { ok: true };
    },
  };
}
