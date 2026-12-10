---
name: web-app-security
description: "Secure Beach Day's web surface: console password gate with scrypt, HttpOnly SameSite=Strict session cookies, lockout, CSRF via Origin checks, CSP and security headers, safe rendering without innerHTML, and rate limiting. Use when building or reviewing login, cookies, API routes, headers or any code that renders text."
---

# Web application security (S2)

Owner: security-expert. Shared by: agent-console-engineer, netlify-engineer, frontend-engineer, qa-engineer.

## Console login (doc 04 §5.2)
- Compare against `CONSOLE_PASSWORD_HASH` with **scrypt** and `timingSafeEqual`.
- Session cookie: `__Host-session`, `HttpOnly; Secure; SameSite=Strict; Path=/`, value = id + expiry signed with HMAC (`SESSION_SECRET`), ≤ 12 h.
- Throttle: Netlify rate-limit rule on `/api/session` (5/min/IP) plus a Blobs lockout after repeated failures.
- Allow paste and password managers (WCAG 3.3.8).

## Every `/api/*` route
- Valid session or **401**. For state-changing methods, `Origin` must equal the site origin or **403** (CSRF).
- Validate input with a schema; cap body size; `Cache-Control: no-store`.
- Free plan: only 2 platform rate-limit rules; other limits are Blobs counters.

## Headers (CSP)
`default-src 'self'; connect-src 'self' https://api.open-meteo.com https://marine-api.open-meteo.com; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'` plus `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (no camera/mic/geolocation unless needed).

## Rendering
Use `textContent`/`createElement`. Never `innerHTML` with API, user or model text. Render diffs and markdown as escaped text (or a sanitiser with an allow-list). External links: `rel="noopener noreferrer"`.
