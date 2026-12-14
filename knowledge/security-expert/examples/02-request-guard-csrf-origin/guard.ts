// The request-level guard every /api/* Function runs BEFORE the token and role check (requireSuperAdmin,
// knowledge/supabase-auth-engineer/examples/02-function-guard-jwt). Supabase Auth, D-007 (Proposed).
//
// Why CSRF no longer reaches /api/*: the console authenticates with `Authorization: Bearer <access token>`, which the
// browser never attaches by itself (cookies are attached automatically; this header is set by our own script). A page on
// another origin can't read our localStorage (same-origin policy), and a cross-origin fetch that sets Authorization is
// not a "simple" request, so the browser sends a CORS preflight first (MDN, CORS). We answer no preflight and never send
// Access-Control-Allow-* headers, so the real request is never sent. OWASP: "requests with custom headers are
// automatically subject to the same-origin policy".
// Defence in depth kept from the cookie design: Fetch Metadata / Origin on unsafe methods (OWASP CSRF cheat sheet).
// New rules: credentials come ONLY from the Authorization header: never from a cookie, a query string or the body.
const SAFE = new Set(["GET", "HEAD"]);
const BEARER = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;
const TOKEN_PARAMS = ["access_token", "refresh_token", "token", "jwt", "apikey", "code", "token_hash"];

export type GuardResult = { ok: true; token: string } | { ok: false; response: Response };
const deny = (status: 400 | 401 | 403 | 405, error: string, extra: Record<string, string> = {}): GuardResult =>
  ({ ok: false, response: Response.json({ error }, { status, headers: { "cache-control": "no-store", ...extra } }) });

export function requestGuard(req: Request, opts: { siteOrigin: string }): GuardResult {
  // No CORS: preflights and any other method we don't serve get 405 with no Access-Control-Allow-* headers.
  if (req.method === "OPTIONS") return deny(405, "Method not allowed.", { allow: "GET, HEAD, POST" });
  if (!SAFE.has(req.method) && req.method !== "POST") return deny(405, "Method not allowed.", { allow: "GET, HEAD, POST" });

  // Tokens in URLs leak into logs, history and Referer. Refuse them outright, before reading anything else.
  const url = new URL(req.url);
  if (TOKEN_PARAMS.some((p) => url.searchParams.has(p))) return deny(400, "Credentials are not accepted in the URL.");

  // CSRF defence in depth for unsafe methods: Sec-Fetch-Site first, Origin when it's missing.
  if (!SAFE.has(req.method)) {
    const site = req.headers.get("sec-fetch-site");
    if (site) {
      if (site !== "same-origin") return deny(403, "Cross-site request blocked.");  // we trust no sibling sites
    } else if (req.headers.get("origin") !== opts.siteOrigin) {
      return deny(403, "Origin check failed.");
    }
  }

  // Exactly one bearer token in the Authorization header. A cookie is ignored: it authenticates nothing here.
  const m = BEARER.exec(req.headers.get("authorization") ?? "");
  if (!m) return deny(401, "Sign in to use the Agent Console.", { "www-authenticate": "Bearer" });
  return { ok: true, token: m[1]! };   // next: requireSuperAdmin(token) verifies it and reads the role
}
