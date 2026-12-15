# Example 2: the request guard every `/api/*` route runs before the token check (bearer tokens, no CORS, CSRF in depth)

Design: Supabase Auth, [D-007](../../../../docs/decisions.md) (**Accepted** 2026-12-14). Rules: `docs/security/console-rules.md` §2; order: doc 04 §5.2 step 2. The token and role check that runs next is Juno's (supabase-auth-engineer) `knowledge/supabase-auth-engineer/examples/02-function-guard-jwt`.

**Why CSRF no longer reaches `/api/*`.**
- Browsers attach cookies to cross-site requests by themselves. OWASP: "Browsers auto-send cookies on cross-site requests". They never attach an `Authorization` header: our own script sets it from the supabase-js session.
- A page on another origin can't read our `localStorage` (same-origin policy).
- A cross-origin `fetch` that sets `Authorization` isn't a simple request. MDN: the only headers a page may set without a preflight are the "CORS-safelisted request-headers", and a request "that triggers a preflight due to the presence of the `Authorization` header" can't be worked around without control of the server. We answer no preflight and send no `Access-Control-Allow-*` header, so the real request is never sent.
- OWASP: "requests with custom headers are automatically subject to the same-origin policy".
- Sources: <https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html>, <https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS>.

**What good looks like, in this order** (the first failing step answers):
1. **No CORS:** `OPTIONS` and other methods get **`405 method_not_allowed`** without any `Access-Control-Allow-*` header.
2. **No mixed authority:** an `x-job-mac` header gets **`403 job_mac_not_accepted`**, even next to a valid bearer token (review D3). A job MAC is authority only inside `agent-run`, which never runs this guard.
3. Tokens in the URL (`access_token`, `refresh_token`, `token`, `jwt`, `apikey`, `code`, `token_hash`) get **`400 credentials_in_url`**. URLs end up in logs, history and `Referer`.
4. **Defence in depth** stays: on POST, `Sec-Fetch-Site` must be `same-origin`. When it's missing, `Origin` must equal the site origin. Otherwise **`403 cross_site`** (one code, so the response doesn't say which check failed).
5. Credentials come **only** from `Authorization: Bearer <one JWT>`. A cookie authenticates nothing, and a missing or malformed header gets **`401 no_token`** with `WWW-Authenticate: Bearer`.
   - **Approve only** (`approve: true`, review D6): the guard returns `token: null` instead, and `requireSuperAdmin` answers `401 no_token` after Approve checks #1–#3. So a Deploy Preview gets `403 not_production` first, with zero network calls.
- Every refusal is `no-store` JSON whose body is exactly `{"error": "<code>"}`: never prose (review D2). The five codes are the `RequestGuardCode` type. Doc 04 §5.2 lists the statuses; the code names are proposed there through Otto.

Run: `node --test guard.test.ts`

Output (2026-12-15, Node 22.23.5): `# tests 9 · # pass 9 · # fail 0`

Mutations tried on a scratch copy:
- Each of these failed a test: accepting tokens in the URL, trusting `same-site`, dropping the `Origin` fallback, and a loose `Bearer (\S+)` parse.
- Added in the fix round (2026-12-15), each failing a test: dropping the `x-job-mac` refusal, no Approve hand-on, handing a missing token on for every route, and a wrong code on a refusal.
- Removing the explicit `OPTIONS` branch is an equivalent mutation. The method check still answers 405, which is the behaviour the test asserts.

History: until D-007 this example checked an `__Host-bd_session` cookie (the password gate, superseded by D-007). The `Sec-Fetch-Site` and `Origin` logic is unchanged. The fix round of review T11 (F-10) replaced the prose bodies with codes and added the job-MAC refusal.
