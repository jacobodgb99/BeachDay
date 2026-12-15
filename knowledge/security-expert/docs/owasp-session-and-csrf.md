# Sessions, token storage and CSRF (OWASP + MDN), adapted to Supabase bearer tokens

> **Status:** rewritten for [D-007](../../../docs/decisions.md) (**Accepted** by the lead on 2026-12-14). The `__Host-bd_session` cookie design is superseded; doc 04 §5.2.1 keeps it as history.

Sources:
- OWASP Session Management Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html>
- OWASP CSRF Prevention Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html>
- OWASP HTML5 Security Cheat Sheet (Local Storage): <https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html>
- MDN, CORS (preflight, safelisted headers): <https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS>
- Supabase sessions: <https://supabase.com/docs/guides/auth/sessions> · sign-out: <https://supabase.com/docs/reference/javascript/auth-signout>

## Where the session lives now, and what that costs
- supabase-js keeps the access token **and the refresh token** in `localStorage` (`sb-<ref>-auth-token`), readable by any script on our origin.
- OWASP: "Do not store authentication tokens, session IDs, JWTs… in localStorage or sessionStorage" (Session cheat sheet).
- The HTML5 cheat sheet: "A single Cross Site Scripting can be used to steal all the data in these objects". Also "Avoid hosting multiple applications on the same origin, all of them would share the same localStorage object, use different subdomains instead."
- **We accept this deviation knowingly**, because a browser-only Supabase client has no `HttpOnly` option without a server of our own (D-001). Compensating controls:
  - Strict CSP: `script-src 'self'`, no third-party scripts, no inline script.
  - `textContent`-only rendering.
  - A 900 s access-token lifetime.
  - Re-auth and `getUser()` at Approve, so a stolen refresh token can't approve.
  - Red-flag labels on proposals that touch storage.
  - The open recommendation to give the console its own origin (threat model TH-11).
- Supabase: "There is no way to revoke a user's access token jwt until it expires." Sign-out revokes the **refresh token** only. So for ≤ 900 s after sign-out, a copied access token still passes the `standard` guard. Approve refuses it, because the Auth server reports `session_not_found`.
- "Renew the session ID after any privilege level change": a new sign-in creates a new Supabase session (new `session_id`). A role change in `profiles` takes effect on the next request, because the role is read per request and never cached in the token.

## CSRF with bearer tokens
- OWASP: "Browsers auto-send cookies on cross-site requests. Attackers can trigger this automatically." The console no longer has a cookie to auto-send.
- Our own script sets `Authorization: Bearer …`. MDN: apart from headers the user agent sets, "the only headers which are allowed to be manually set are the CORS-safelisted request-headers". A request that "triggers a preflight due to the presence of the `Authorization` header" needs the server's cooperation.
- We send no `Access-Control-Allow-*` headers and answer `OPTIONS` with 405, so a cross-origin page can never send it. OWASP: "requests with custom headers are automatically subject to the same-origin policy."
- **Defence in depth, kept:** reject unsafe methods unless `Sec-Fetch-Site: same-origin`. When that header is missing, require `Origin` to equal the site origin. OWASP: "Sec-Fetch-Site … should be the primary signal" and "a fallback to standard origin verification headers is a mandatory requirement".
- **New rule:** credentials are read **only** from the `Authorization` header, never from a cookie, a query string or the body. A future "convenience" cookie or `?access_token=` would bring CSRF (or log leaks) straight back.
- **No mixed authority:** a request to a browser route that carries a job MAC (`x-job-mac`) gets `403 job_mac_not_accepted`, even with a valid bearer token. Refusals carry a code only (`{"error": "<code>"}`), never prose (console rules §2).
- Runnable: `examples/02-request-guard-csrf-origin`.
