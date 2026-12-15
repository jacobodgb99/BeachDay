// The request-level guard every /api/* Function runs BEFORE the token and role check (requireSuperAdmin,
// knowledge/supabase-auth-engineer/examples/02-function-guard-jwt). Supabase Auth, D-007 (Accepted 2026-12-14).
// Rules: docs/security/console-rules.md §2; order: docs/04-agent-console.md §5.2 step 2.
//
// Why CSRF no longer reaches /api/*: the console authenticates with `Authorization: Bearer <access token>`, which the
// browser never attaches by itself (cookies are attached automatically; this header is set by our own script). A page on
// another origin can't read our localStorage (same-origin policy), and a cross-origin fetch that sets Authorization is
// not a "simple" request, so the browser sends a CORS preflight first (MDN, CORS). We answer no preflight and never send
// Access-Control-Allow-* headers, so the real request is never sent. OWASP: "requests with custom headers are
// automatically subject to the same-origin policy".
// Defence in depth kept from the cookie design: Fetch Metadata / Origin on unsafe methods (OWASP CSRF cheat sheet).
// Credentials come ONLY from the Authorization header: never from a cookie, a query string or the body.
// A job MAC is authority only inside agent-run, which never uses this guard: here it is refused (review D3).
// Bodies carry a code only, never prose (review D2): {"error": "<code>"}.
const SAFE = new Set(["GET", "HEAD"]);
const BEARER = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;
const TOKEN_PARAMS = ["access_token", "refresh_token", "token", "jwt", "apikey", "code", "token_hash"];

/** Every code this guard can send (console rules §2). */
export type RequestGuardCode = "method_not_allowed" | "job_mac_not_accepted" | "credentials_in_url" | "cross_site" | "no_token";

/** token is null only with `approve: true`: requireSuperAdmin answers 401 no_token after Approve checks #1–#3 (D6). */
export type GuardResult = { ok: true; token: string | null } | { ok: false; response: Response };
const deny = (status: 400 | 401 | 403 | 405, error: RequestGuardCode, extra: Record<string, string> = {}): GuardResult =>
  ({ ok: false, response: Response.json({ error }, { status, headers: { "cache-control": "no-store", ...extra } }) });

export function requestGuard(req: Request, opts: { siteOrigin: string; approve?: boolean }): GuardResult {
  // 1. No CORS: preflights and any other method we don't serve get 405 with no Access-Control-Allow-* headers.
  if (req.method === "OPTIONS") return deny(405, "method_not_allowed", { allow: "GET, HEAD, POST" });
  if (!SAFE.has(req.method) && req.method !== "POST") return deny(405, "method_not_allowed", { allow: "GET, HEAD, POST" });

  // 2. No mixed authority: a job MAC on a browser route is a bug or an attack, whatever else the request carries.
  if (req.headers.has("x-job-mac")) return deny(403, "job_mac_not_accepted");

  // 3. Tokens in URLs leak into logs, history and Referer. Refuse them outright.
  const url = new URL(req.url);
  if (TOKEN_PARAMS.some((p) => url.searchParams.has(p))) return deny(400, "credentials_in_url");

  // 4. CSRF defence in depth for unsafe methods: Sec-Fetch-Site first, Origin when it's missing. One code for both,
  //    so the response doesn't say which check failed.
  if (!SAFE.has(req.method)) {
    const site = req.headers.get("sec-fetch-site");
    if (site) {
      if (site !== "same-origin") return deny(403, "cross_site");  // we trust no sibling sites
    } else if (req.headers.get("origin") !== opts.siteOrigin) {
      return deny(403, "cross_site");
    }
  }

  // 5. Exactly one bearer token in the Authorization header. A cookie is ignored: it authenticates nothing here.
  const m = BEARER.exec(req.headers.get("authorization") ?? "");
  if (!m) {
    // Approve only: a Deploy Preview or a closed kill switch must answer 403 before 401, with zero network calls (D6).
    if (opts.approve) return { ok: true, token: null };
    return deny(401, "no_token", { "www-authenticate": "Bearer" });
  }
  return { ok: true, token: m[1]! };   // next: requireSuperAdmin(token) verifies it and reads the role
}
