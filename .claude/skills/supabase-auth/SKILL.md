---
description: "Use Supabase Auth the Beach Day way (D-007, Accepted 2026-12-14): email and password, access and refresh tokens, verifying the bearer token in Netlify Functions with getClaims() or getUser(), reading the role from public.profiles, which keys may exist, custom SMTP and rate limits. Use when writing or reviewing sign-in, sign-up, reset, token checks, the requireSuperAdmin guard or any env var that holds a Supabase key."
---

# Supabase Auth (A1)

Owner: supabase-auth-engineer. Shared by: agent-console-engineer, security-expert, software-architect, frontend-engineer, qa-engineer.

Status: **D-007 is Accepted (2026-12-14)** (`docs/decisions.md`), so the build may start. The lead's open questions (MFA for `super_admin`, a separate console origin, sign-up on or off, password length 15) stay open, and console commits stay off until the security expert's release gate passes. Design: `docs/architecture/auth.md` and `docs/plan/supabase-auth-plan.md` §3. Sourced notes and runnable examples: `knowledge/supabase-auth-engineer/`.

## Keys: only the URL and the publishable key
- The browser and the Functions use `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`). It is "Safe to expose online" and "only reaches what Row Level Security allows". Source: <https://supabase.com/docs/guides/api/api-keys>
- A secret key (`sb_secret_…`) or the legacy `service_role` key bypasses RLS (`BYPASSRLS`). **Never create, set, ask for or paste one.** Functions fail closed (500) if `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET` (the legacy shared HS256 secret), any `sb_secret_` value or a `service_role` JWT is present, or if the publishable key doesn't start with `sb_publishable_`. The `dist/` scan fails on the secrets.
- Supabase deprecates `anon` and `service_role` "in early 2027". Disable them once the new keys work. Same source.

## Sessions and tokens
- A session is an access token (JWT) plus a one-time refresh token. The default JWT lifetime is 1 hour and Supabase advises not going below 5 minutes. supabase-js refreshes on its own (`autoRefreshToken` defaults to true). Source: <https://supabase.com/docs/guides/auth/sessions>
- **supabase-js defaults to the implicit flow**, not PKCE ("The implicit flow is the default in JavaScript", <https://supabase.com/docs/guides/auth/passwords>; `flowType: 'implicit'` in `@supabase/auth-js` 2.120.0, checked 2026-12-11). Always pass `createClient(url, key, { auth: { flowType: 'pkce' } })`.
- `signOut()` defaults to scope `global` (every device). Use `{ scope: 'local' }` for "this device". It "does not revoke the JWT": an issued access token stays valid until `exp`. Source: <https://supabase.com/docs/reference/javascript/auth-signout>
- Listen with `onAuthStateChange`. The `PASSWORD_RECOVERY` event fires when a reset link is opened. Then call `updateUser({ password })`. Source: <https://supabase.com/docs/guides/auth/passwords>

## Verifying the bearer token in a Function (every request)
1. Read `Authorization: Bearer <jwt>`. No header, wrong shape, or an empty value: **401**.
2. Verify with a vetted JWT library such as `jose` against the project JWKS, with the algorithm pinned to **ES256** and a `kid` checked from the header before any key lookup (RS256 only behind an explicit config value, if the project ever uses RSA). Never accept `none`, and never accept HS256 when the project uses asymmetric keys. `getClaims()` alone is not enough: it checks the signature and `exp` but accepts a wrong `iss` and `aud` (`knowledge/supabase-auth-engineer/examples/02-function-guard-jwt`). Source: <https://supabase.com/docs/guides/auth/jwts>
3. Check `iss` (`https://<ref>.supabase.co/auth/v1`), `exp`, `aud` (`authenticated`; the JWT guide's example payload doesn't show it, to verify on a real token), `role` = `authenticated`, **`is_anonymous` is not `true`**, `sub` is a UUID, and **`session_id` is a UUID that is not the nil UUID** (the Auth server skips its session check when none is present). Any failure is `401 invalid_token`.
4. `getClaims()` is local only with **asymmetric signing keys**. With the legacy shared secret it calls the Auth server like `getUser()`, and the JWKS endpoint "does not return any keys" without asymmetric keys. Enable asymmetric signing keys first. Sources: <https://supabase.com/docs/guides/auth/jwts>, <https://supabase.com/docs/guides/auth/signing-keys>
5. **Responses carry only contract codes:** `no_token`, `invalid_token` (401), `not_super_admin` (403; also for zero or two profile rows), `auth_unavailable` (503) and `misconfigured` (500, for any forbidden secret or a bad public pair). Never prose or internal sub-codes; detail goes to a log field (names only). Env rule: a variable name matching `/(^|_)SERVICE_(ROLE|KEY)|^(VITE_|NEXT_PUBLIC_)?SUPABASE_.*(SECRET|JWT|SERVICE)/i` fails even when empty, and so does a value that contains `sb_secret_` or is a `service_role` JWT. Worked example: `knowledge/supabase-auth-engineer/examples/02-function-guard-jwt`. Module split (`docs/architecture/auth.md` §2): you write `verifyAccessToken(token, level)` in `_lib/supabase-auth.ts` (no `Response`); Otto's `requireSuperAdmin(req, "standard")` / `requireSuperAdmin(req, "approve", { deployContext })` in `_lib/auth.ts` runs the env and request guards, and at `approve` the `GateFailureCode` checks #1 to #3 (`job_mac_not_accepted`, `not_production`, `commits_disabled`) before it calls you.
6. `getUser(jwt)` is a network call to the Auth server and "can be used to base authorization rules on". Use it where revocation matters, such as Approve. Whether it rejects a token whose session was signed out is **to verify**. `getSession()` only reads storage and is never trusted on a server. Source: <https://supabase.com/docs/reference/javascript/auth-getuser> (also in <https://supabase.com/llms/js.txt>)

## Routes and expiry
Canonical routes: `/auth/callback` is the Google PKCE return only; `/auth/confirm?token_hash=…&type=email|recovery` is every email link (verify-only, behind a button, then `replaceState`). There is no `/auth/reset`. JWT expiry 900 s (`docs/security/console-rules.md` §1.4). Approve additionally needs a sign-in within 600 s and `getUser()`.

## The role is not in the token
- `role` in the JWT is the Postgres role (`authenticated`), not our app role. The app role is `public.profiles.role`, read **per request with the caller's own token** under RLS (`supabase-row-level-security`). Do not use `user_metadata` or `raw_user_meta_data`: "Users can edit their own user metadata". Source: <https://supabase.com/docs/guides/auth/managing-user-data>
- No custom access-token hook: a role in the JWT stays stale until the next refresh (plan §3.3). Only the lead promotes `super_admin`, by SQL in the dashboard. The UI may hide screens, but the server decides.
- A Function that cannot reach Supabase answers 503 and denies. A paused project locks the console, not the public beach app.

## Email, sign-up and rate limits
- The built-in mailer only sends to team members, 2 emails per hour. **Custom SMTP is required** before the public can sign up or reset a password. Sources: <https://supabase.com/docs/guides/auth/auth-smtp>, <https://supabase.com/docs/guides/auth/rate-limits>
- "Confirm email" stays on (hosted default). `resetPasswordForEmail()` doesn't reveal whether an account exists, so copy never does either. Source: <https://supabase.com/docs/guides/auth/passwords>
- `redirectTo` and `emailRedirectTo` must be in the Redirect URLs allow-list, otherwise Supabase uses the Site URL. Use exact production URLs. Source: <https://supabase.com/docs/guides/auth/redirect-urls>
- Auth defaults: sign-up, sign-in and recover endpoints 30 requests per 5 minutes per IP, token endpoint 150 per 5 minutes per IP. They don't use our 2 Netlify rate-limit rules (D-004).
