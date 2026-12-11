// One guard for every /api/* Netlify Function: session (401), then CSRF via Fetch Metadata with Origin fallback (403).
// OWASP CSRF cheat sheet: reject unsafe methods when Sec-Fetch-Site is cross-site; when Sec-Fetch-* is absent,
// "a fallback to standard origin verification headers is a mandatory requirement".
const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

export type GuardResult = { ok: true; sessionId: string } | { ok: false; response: Response };
const deny = (status: 401 | 403, error: string): GuardResult =>
  ({ ok: false, response: Response.json({ error }, { status, headers: { "cache-control": "no-store" } }) });

export function guard(req: Request, opts: { siteOrigin: string; readSession: (cookie: string | null) => string | null }): GuardResult {
  const sessionId = opts.readSession(req.headers.get("cookie"));
  if (!sessionId) return deny(401, "Sign in to use the Agent Console.");
  if (!SAFE.has(req.method)) {
    const site = req.headers.get("sec-fetch-site");
    if (site) {
      if (site !== "same-origin") return deny(403, "Cross-site request blocked.");   // we trust no sibling sites
    } else {
      const origin = req.headers.get("origin");
      if (origin !== opts.siteOrigin) return deny(403, "Origin check failed.");
    }
  }
  return { ok: true, sessionId };
}
