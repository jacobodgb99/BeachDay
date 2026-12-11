// Two small checks for the auth redirects. Both parse the URL and compare parsed parts; neither uses prefix or suffix matching.
//  - safeRedirectTo: the redirectTo / emailRedirectTo value the app sends to Supabase (also in Supabase's Redirect URLs list)
//  - safeNext:       the "where to go after sign-in" value the app keeps itself (same-origin path only)
// Supabase enforces its own allow-list as well ("If the URL isn't allowed, Supabase Auth ignores it and redirects
// elsewhere, usually to your Site URL"); these checks are defence in depth and cover the part Supabase can't see: `next`.

export interface RedirectPolicy {
  /** Exact origins, for example "https://beach-day.example". */
  allowedOrigins: string[];
  /** Exact callback paths that may receive tokens or codes, for example "/auth/callback". */
  allowedPaths: string[];
  /** Allow http://localhost:<port> and http://127.0.0.1:<port> (development only). */
  allowLocalhost?: boolean;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

export function safeRedirectTo(candidate: unknown, policy: RedirectPolicy): string | null {
  if (typeof candidate !== 'string' || candidate.length === 0 || candidate.length > 2048) return null;
  if (/[\u0000-\u001f\u007f\\]/.test(candidate)) return null; // control characters and backslashes: browsers "fix" them into other URLs
  let u: URL;
  try { u = new URL(candidate); } catch { return null; } // relative URLs are not accepted here: be explicit about the origin
  if (u.username || u.password) return null;              // https://beach-day.example@evil.example/
  if (u.hash) return null;                                 // the fragment is where implicit-flow tokens would travel
  const local = policy.allowLocalhost === true && LOCAL_HOSTS.has(u.hostname) && u.protocol === 'http:';
  if (u.protocol !== 'https:' && !local) return null;
  if (!local && !policy.allowedOrigins.includes(u.origin)) return null;
  if (!policy.allowedPaths.includes(u.pathname)) return null;
  return u.origin + u.pathname + u.search;
}

/**
 * Post-sign-in destination kept by the app (for example ?next=/console/). Returns a same-origin path (with query) or null.
 * "/\t/evil.example" is rejected on purpose: URL parsers strip tabs and newlines, which turns it into "//evil.example".
 */
export function safeNext(next: unknown, origin: string, fallback = '/'): string {
  if (typeof next !== 'string' || next.length === 0 || next.length > 512) return fallback;
  if (/[\u0000-\u001f\u007f\\]/.test(next)) return fallback;
  if (!next.startsWith('/') || next.startsWith('//')) return fallback; // not a path, or protocol-relative
  let decoded: string;
  try { decoded = decodeURIComponent(next); } catch { return fallback; }
  if (decoded.startsWith('//') || /[\\\u0000-\u001f]/.test(decoded)) return fallback; // /%2f%2fevil.example
  let u: URL;
  try { u = new URL(next, origin); } catch { return fallback; }
  if (u.origin !== new URL(origin).origin) return fallback;
  return u.pathname + u.search;
}

// ---- linting the project's Redirect URLs list (the dashboard list the lead edits) ----

export interface Finding { entry: string; problem: string }

/**
 * Checks entries of Supabase's "Redirect URLs" list against what this project wants in production.
 * Wildcard semantics from https://supabase.com/docs/guides/auth/redirect-urls : "*" and "**" and "?" and "[!x]".
 */
export function lintAllowList(entries: string[], opts: { productionOrigin: string }): Finding[] {
  const out: Finding[] = [];
  const prod = new URL(opts.productionOrigin).origin;
  for (const entry of entries) {
    const hasWildcard = /[*?\[]/.test(entry);
    let u: URL | null = null;
    try { u = new URL(entry.replace(/[*?]+/g, 'x')); } catch { /* reported below */ }
    if (!u) { out.push({ entry, problem: 'not a valid URL' }); continue; }
    if (/^https?:\/\/[^/]*[*?\[]/.test(entry)) out.push({ entry, problem: 'wildcard in the host (matches preview or attacker-controlled hosts)' });
    else if (hasWildcard) out.push({ entry, problem: 'wildcard in the path: list the exact callback paths instead' });
    if (LOCAL_HOSTS.has(u.hostname)) out.push({ entry, problem: 'localhost entry in a production list (remove it when going to production)' });
    else if (u.protocol !== 'https:') out.push({ entry, problem: 'not https' });
    else if (!hasWildcard && u.origin !== prod) out.push({ entry, problem: `origin is not the production origin ${prod}` });
    if (!hasWildcard && u.pathname === '/' && !entry.endsWith('/')) out.push({ entry, problem: 'ambiguous root entry: write the exact path' });
  }
  return out;
}
