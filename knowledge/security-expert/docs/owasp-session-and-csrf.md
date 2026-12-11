# Sessions and CSRF (OWASP)

Sources:
- OWASP Session Management Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html>
- OWASP CSRF Prevention Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html>
- MDN, Using HTTP cookies: <https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Cookies>

## Session cookie (quotes)
- `HttpOnly`: "instructs web browsers not to allow scripts… an ability to access the cookies via the DOM document.cookie object. This session ID protection is mandatory."
- `SameSite=Strict` "excludes cross-site requests".
- `__Host-` prefix: "the cookie must be set with Secure, must not have a Domain attribute, and must use Path=/. Prevents subdomain forgery and HTTPS downgrade attacks. Recommended for session IDs."
- OWASP example: `Set-Cookie: __Host-SessionID=<value>; Secure; HttpOnly; SameSite=Strict; Path=/`
- "Do not store authentication tokens, session IDs, JWTs… in localStorage or sessionStorage."
- "The session ID must be renewed or regenerated… after any privilege level change", e.g. issue a new session at login.

Beach Day: `__Host-bd_session=<id>.<expiry>.<hmac>`, HMAC-SHA-256 with `SESSION_SECRET`, at most 12 h, and a server-side session record in Blobs so logout and rotation can revoke it.

## CSRF (quotes)
- "Sec-Fetch-Site is the most useful Fetch Metadata header… should be the primary signal." "By default, reject non-safe methods (POST / PUT / PATCH / DELETE) when Sec-Fetch-Site: cross-site."
- "Because some legacy browsers do not send Sec-Fetch-* headers, a fallback to standard origin verification headers is a mandatory requirement." So check `Origin` too.
- Fetch Metadata is supported in "Safari 16.4+" and all modern browsers.
- SameSite cookies are defence in depth, not the only control.

Beach Day rule for every state-changing `/api/*` request: reject `Sec-Fetch-Site: cross-site` (or `same-site`, since we have no trusted sibling sites). If the header is missing, require `Origin` to equal the site origin. Otherwise return **403**.
