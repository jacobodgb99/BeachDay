// Redirect helpers (auth.md §7, console rules §9). Ported from knowledge/supabase-auth-engineer/examples/03-redirect-allowlist.
// redirectTo values are built from constants and our own origin, never from input. A `next` value (where to go after sign-in)
// is a same-origin path checked by safeNext; anything else falls back to "/".
import { AUTH_CALLBACK_PATH, AUTH_CONFIRM_PATH } from "./config.ts";

/**
 * A same-origin path (with its query) or `fallback`. Rejects absolute and protocol-relative URLs (`//host`, `/\host`,
 * `/%2f%2fhost`, `/<TAB>/host`), `javascript:`, control characters and backslashes. Parses with URL and compares origins.
 */
export function safeNext(next: unknown, origin: string, fallback = "/"): string {
  if (typeof next !== "string" || next.length === 0 || next.length > 512) return fallback;
  if (/[\u0000-\u001f\u007f\\]/.test(next)) return fallback;
  if (!next.startsWith("/") || next.startsWith("//")) return fallback;
  let decoded: string;
  try {
    decoded = decodeURIComponent(next);
  } catch {
    return fallback;
  }
  if (decoded.startsWith("//") || /[\\\u0000-\u001f]/.test(decoded)) return fallback;
  let u: URL;
  try {
    u = new URL(next, origin);
  } catch {
    return fallback;
  }
  if (u.origin !== new URL(origin).origin) return fallback;
  return u.pathname + u.search;
}

/**
 * The redirectTo for Continue with Google: exactly `<origin>/auth/callback`, plus `?next=<path>` only when a safe `next`
 * other than "/" is given. Supabase accepts any path and query on the Site URL's own host (Ward's server facts §4); the Redirect
 * URLs list still holds only the two exact URLs. To verify on a live project (AUTH-RED): the `?next=` form is accepted.
 */
export function oauthRedirectTo(origin: string, next?: string): string {
  const base = `${new URL(origin).origin}${AUTH_CALLBACK_PATH}`;
  const safe = next === undefined ? "/" : safeNext(next, origin);
  return safe === "/" ? base : `${base}?next=${encodeURIComponent(safe)}`;
}

/** The emailRedirectTo / reset redirectTo: exactly `<origin>/auth/confirm` (the templates build the link from {{ .SiteURL }}). */
export function emailRedirectTo(origin: string): string {
  return `${new URL(origin).origin}${AUTH_CONFIRM_PATH}`;
}
