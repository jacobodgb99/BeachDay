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

// ---- The production Redirect URLs list (AUTH-RED-04). Ported from knowledge/supabase-auth-engineer/examples/03 lintAllowList. ----

/** Placeholder used in supabase/redirect-urls.txt; the lead replaces it with the production origin when pasting. */
export const PRODUCTION_ORIGIN_PLACEHOLDER = "{{PRODUCTION_ORIGIN}}";

/** Exactly what Supabase's Redirect URLs list holds for production: the two canonical routes, nothing else. */
export function redirectAllowList(productionOrigin: string): string[] {
  const origin = new URL(productionOrigin).origin;
  return [`${origin}${AUTH_CALLBACK_PATH}`, `${origin}${AUTH_CONFIRM_PATH}`];
}

export interface RedirectListFinding {
  readonly entry: string;
  readonly problem: string;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "0.0.0.0"]);

/**
 * Lints Redirect URLs entries: every wildcard (`*`, `**`, `?`, `[..]`) is refused, so is http, localhost (no exception: a separate
 * development project holds it), any other origin, and any path other than /auth/callback and /auth/confirm. A missing one of
 * the two is reported too. Parses with URL and compares parts; no prefix or suffix matching.
 */
export function lintRedirectAllowList(entries: readonly string[], productionOrigin: string): RedirectListFinding[] {
  const out: RedirectListFinding[] = [];
  const prod = new URL(productionOrigin).origin;
  const wanted = new Set<string>([AUTH_CALLBACK_PATH, AUTH_CONFIRM_PATH]);
  const seen = new Set<string>();
  for (const entry of entries) {
    if (/[*?[\]]/.test(entry)) { out.push({ entry, problem: "wildcard (* ** ? [..]) is not allowed: list the exact callback URL" }); continue; }
    let u: URL | null = null;
    try {
      u = new URL(entry);
    } catch {
      /* reported below */
    }
    if (!u) { out.push({ entry, problem: "not a valid URL" }); continue; }
    if (LOCAL_HOSTS.has(u.hostname)) { out.push({ entry, problem: "localhost is not allowed in the production list" }); continue; }
    if (u.protocol !== "https:") { out.push({ entry, problem: "not https" }); continue; }
    if (u.origin !== prod) { out.push({ entry, problem: `origin is not the production origin ${prod}` }); continue; }
    if (u.username || u.password || u.search || u.hash || entry !== `${u.origin}${u.pathname}`) {
      out.push({ entry, problem: "must be an exact URL without credentials, query, fragment or trailing characters" });
      continue;
    }
    if (!wanted.has(u.pathname)) { out.push({ entry, problem: "path is not /auth/callback or /auth/confirm" }); continue; }
    seen.add(u.pathname);
  }
  for (const path of wanted) if (!seen.has(path)) out.push({ entry: `${prod}${path}`, problem: "missing" });
  return out;
}
