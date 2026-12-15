---
name: web-app-security
description: "Secure Beach Day's web surface: Supabase bearer-token and role checks on every /api route (D-007), CSRF reasoning for bearer tokens, token storage and XSS, CSP with the Supabase origin, security headers, safe rendering without innerHTML, and rate limiting. Use when building or reviewing sign-in, token handling, API routes, headers or any code that renders text."
---

# Web application security (S2)

Owner: security-expert. Shared by: agent-console-engineer, netlify-engineer, frontend-engineer, qa-engineer. Rules in full: `docs/security/console-rules.md`; threats: `docs/security/threat-model.md`.

Status: Supabase Auth is **Accepted in D-007 (2026-12-14)**. It replaced the old console password gate. The retired gate (scrypt hash, `__Host-session` cookie, `/api/session`, lockout) is **superseded**: do not build it again or write tests for it. Console commits stay off until the security expert's release gate passes.

## Sign-in and roles (console-rules §2, doc 04 §5.2)
- Credentials come **only** from `Authorization: Bearer <one JWT>`. Never from a cookie, query string or body; a `token`, `access_token`, `code` or similar query parameter gives 400. `/api/*` sets no cookies and no CORS headers.
- Order on every `/api/*` route: env guard (a secret key present gives 500 `misconfigured`) → request guard → `requireSuperAdmin` → route logic.
- Token: `alg` ES256 only (never `none`, HS256 or RS256) with a `kid`, signature against the project JWKS, `exp`, exact `iss`, `aud` = `authenticated`, `role` = `authenticated`, not anonymous, a UUID `sub`, and a `session_id` that is a UUID and not the nil UUID. `getClaims()` alone is not enough: it skips `iss`, `aud` and `role`.
- Role: `public.profiles.role`, read per request with the caller's own token. Exactly `super_admin` or **403 `not_super_admin`** (also for zero or two rows). Never from `user_metadata`, `app_metadata` or a claim. Supabase unreachable gives **503 `auth_unavailable`**; there is no fallback password.
- Response bodies carry only contract codes (`no_token`, `invalid_token`, `not_super_admin`, `auth_unavailable`, `misconfigured`, plus Approve's `reauth_required`, `mfa_required`), never prose or internal sub-codes. Detail goes to the log as variable names or reasons, never values or tokens. A forbidden secret or a bad public pair is `500 misconfigured` and nothing more.
- Approve adds: production context, `CONSOLE_COMMITS_ENABLED`, a sign-in within 600 s (`amr`), the Auth server's `getUser()`, and the diff hash.
- Only the project URL and the **publishable** key (`sb_publishable_…`, public by design) exist. The secret key and `service_role` are never created or set. Canonical env rule: a variable name matching `/(^|_)SERVICE_(ROLE|KEY)|^(VITE_|NEXT_PUBLIC_)?SUPABASE_.*(SECRET|JWT|SERVICE)/i` fails even when empty; a value that contains `sb_secret_` or is a `service_role` JWT fails.
- Accessible sign-in (WCAG 3.3.8): paste and password managers allowed.

## CSRF and storage
- Bearer tokens in a header are not sent by the browser on its own, and a cross-origin custom header forces a CORS preflight that we never answer. Keep the Origin / `Sec-Fetch-Site` check on POST as defence in depth.
- The session lives in `localStorage` on our origin, so XSS is the main token threat: strict CSP, no HTML sinks, no third-party script. Chat drafts stay in memory.

## Rate limits
Free allows 2 code-based rules: `/api/chat` and `/api/proposals/*`. Sign-in limits are Supabase's own. Other limits are Blobs counters keyed by the verified user id.

## Headers (CSP)
`default-src 'self'; connect-src 'self' https://api.open-meteo.com https://marine-api.open-meteo.com https://geocoding-api.open-meteo.com https://<project-ref>.supabase.co; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'` plus `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` (`no-referrer` and `no-store` on `/auth/*`) and `Permissions-Policy`. Continue with Google is a top-level navigation, so it needs no CSP entry. Template: `knowledge/netlify-engineer/examples/04-headers-and-csp`.

## Rendering
Use `textContent`/`createElement`. Never `innerHTML` with API, user or model text. Render diffs and markdown as escaped text. External links: `rel="noopener noreferrer"`.
