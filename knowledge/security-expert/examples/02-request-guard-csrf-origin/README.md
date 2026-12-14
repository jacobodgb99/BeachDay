# Example 2: the request guard every `/api/*` route runs before the token check (bearer tokens, no CORS, CSRF in depth)

Design: Supabase Auth, [D-007](../../../../docs/decisions.md) (**Proposed**, not accepted). Rules: `docs/security/console-rules.md` §2. The token and role check that runs next is Juno's (supabase-auth-engineer) `knowledge/supabase-auth-engineer/examples/02-function-guard-jwt`.

**Why CSRF no longer reaches `/api/*`.**
- Browsers attach cookies to cross-site requests by themselves. OWASP: "Browsers auto-send cookies on cross-site requests". They never attach an `Authorization` header: our own script sets it from the supabase-js session.
- A page on another origin can't read our `localStorage` (same-origin policy).
- A cross-origin `fetch` that sets `Authorization` isn't a simple request. MDN: the only headers a page may set without a preflight are the "CORS-safelisted request-headers", and a request "that triggers a preflight due to the presence of the `Authorization` header" can't be worked around without control of the server. We answer no preflight and send no `Access-Control-Allow-*` header, so the real request is never sent.
- OWASP: "requests with custom headers are automatically subject to the same-origin policy".
- Sources: <https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html>, <https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS>.

**What good looks like:**
- Credentials come **only** from `Authorization: Bearer <one JWT>`. A cookie authenticates nothing, and a missing or malformed header gets **401** with `WWW-Authenticate: Bearer`.
- Tokens in the URL (`access_token`, `refresh_token`, `token`, `jwt`, `apikey`, `code`, `token_hash`) get **400** before anything else is read. URLs end up in logs, history and `Referer`.
- **Defence in depth** stays: on POST, `Sec-Fetch-Site` must be `same-origin`. When it's missing, `Origin` must equal the site origin. Otherwise **403**.
- **No CORS:** `OPTIONS` and other methods get **405** without any `Access-Control-Allow-*` header.
- Every refusal is `no-store` JSON with a plain message.

Run: `node --test guard.test.ts`

Output (2026-12-14, Node 22.23.5): `# tests 7 · # pass 7 · # fail 0`

Mutations tried on a scratch copy:
- Each of these failed a test: accepting tokens in the URL, trusting `same-site`, dropping the `Origin` fallback, and a loose `Bearer (\S+)` parse.
- Removing the explicit `OPTIONS` branch is an equivalent mutation. The method check still answers 405, which is the behaviour the test asserts.

History: until D-007 this example checked an `__Host-bd_session` cookie (the password gate, now superseded). The `Sec-Fetch-Site` and `Origin` logic is unchanged.
