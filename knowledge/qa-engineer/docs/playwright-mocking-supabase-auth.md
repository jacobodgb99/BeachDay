# Testing Supabase Auth without Supabase: route mocks, seeded sessions, PGlite and a local JWKS

Status: written 2026-12-11 for the Supabase Auth design, **D-007, Accepted 2026-12-14** (the lead's open questions on MFA, a console origin and sign-up stay open). Updated 2026-12-15 after the security review. Runnable proof: `examples/04-e2e-auth-mocked-supabase` (browser) and `knowledge/supabase-auth-engineer/examples/01-profiles-rls-pglite`, `02-function-guard-jwt`, `03-redirect-allowlist` (server side). Evidence tags: **[sourced]** quote with link, **[tested]** run on 2026-12-11 (Playwright 1.63, Chromium; `@supabase/supabase-js` and `auth-js` 2.120.0), **[to verify]** not confirmed.

Sources:
- Playwright, Mock APIs: <https://playwright.dev/docs/mock>
- Playwright, Authentication: <https://playwright.dev/docs/auth>
- Playwright, Accessibility testing: <https://playwright.dev/docs/accessibility-testing>
- Supabase, PKCE flow: <https://supabase.com/docs/guides/auth/sessions/pkce-flow>
- Supabase, JWTs and JWKS: <https://supabase.com/docs/guides/auth/jwts>
- Supabase, Row Level Security: <https://supabase.com/docs/guides/database/postgres/row-level-security>
- IETF, RFC 7636 (PKCE, `S256`): <https://www.rfc-editor.org/rfc/rfc7636#section-4.2>
- W3C, Understanding SC 3.3.8: <https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html>

## 1. The rule: four layers, none of them touches a live project

| Layer | What proves it | How Supabase is replaced |
|---|---|---|
| Browser flows (sheet, callback, Agents page) | Playwright | `context.route('https://<ref>.supabase.co/**')` answers every Auth request; a catch-all route aborts and records any other off-origin request |
| The guard on every Function (401, 403, 200) | Vitest or `node --test` against the handler | A local ES256 key pair, a local JWKS (`createLocalJWKSet`), and an injected `fetch` that stands in for the Data API |
| RLS and the `profiles` trigger | PGlite (Postgres compiled to WASM) | A shim for `auth.users`, the `anon` and `authenticated` roles, and `auth.uid()` read from `request.jwt.claims` |
| Redirect allow-list and `next` handling | Pure functions | none needed |

- **[sourced]** Playwright: "No requests to the API will be made" once the route is fulfilled (<https://playwright.dev/docs/mock>). Beach Day's rule stays: never call the real Claude, GitHub, Open-Meteo **or Supabase** from CI.
- CI holds no Supabase secret of any kind (and the design forbids one). The only Supabase values in a test are fake: `https://abcdefghijklmnop.supabase.co` and `sb_publishable_EXAMPLE…`.
- **Deploy Previews:** a Deploy Preview build uses the real project URL (Free plan has no env scopes, D-004). Route on a **wildcard**, `https://*.supabase.co/**`, so the mock matches whatever ref was baked in. Google sign-in can't work on a preview (the redirect allow-list has no preview wildcard), so the Google round trip is tested only at the network layer (the mock answers `/authorize` with a 302 to `redirect_to`), never by clicking through on a preview. There is **no localhost entry** in the production Redirect URLs list (Ellis, `docs/architecture/auth.md` §7, and `AUTH-RED-04`); a real local Google test would need a separate development Supabase project. A preview that sends an un-allow-listed `redirectTo` makes Supabase fall back to the Site URL, which is production (<https://supabase.com/docs/guides/auth/redirect-urls>), so a stray real click would leave the preview.

## 2. Browser: what the mock has to answer

[tested] with `@supabase/supabase-js` 2.120.0 bundled for the browser (`flowType: 'pkce'`, `detectSessionInUrl: false`):

| App action | Request the library makes | Mock answers |
|---|---|---|
| `signInWithPassword` | `POST /auth/v1/token?grant_type=password`, body `{email, password}`, header `apikey` | 200 with `{access_token, token_type, expires_in, expires_at, refresh_token, user}`; 400 `{code, error_code: 'invalid_credentials', msg}` |
| `signUp` | `POST /auth/v1/signup` | 200 with a user (no session while "Confirm email" is on) |
| `resetPasswordForEmail` | `POST /auth/v1/recover` | 200 `{}`; 429 with `error_code` `over_email_send_rate_limit` or `over_request_rate_limit` |
| `signOut({scope})` | `POST /auth/v1/logout?scope=local`, `global` or `others` | 204 |
| `verifyOtp` (typed code) | `POST /auth/v1/verify`, body `{email, token, type: 'email' \| 'recovery'}` | session, or 403 `otp_expired` (the status is a guess) |
| `verifyOtp` (email link) | `POST /auth/v1/verify`, body `{token_hash, type}`, from `/auth/confirm` after a tap | session, or 403 `otp_expired`; a hash works once |
| `updateUser({ password })` | `PUT /auth/v1/user` with a Bearer token | 200 user, or 422 `weak_password` / `same_password` |
| `signInWithOAuth` | top-level navigation to `GET /auth/v1/authorize?provider=google&redirect_to=…&code_challenge=…&code_challenge_method=s256` | 302 to `redirect_to?code=…` |
| `exchangeCodeForSession` | `POST /auth/v1/token?grant_type=pkce`, body `{auth_code, code_verifier}` | session, or 400 `flow_state_expired` |
| every cross-origin call | an `OPTIONS` preflight (headers `apikey`, `authorization`) | 204 echoing `access-control-request-headers` |

Notes:
- Error bodies use the fields auth-js 2.120.0 reads (`code`, `error_code`, `msg`). They are **not recorded from a live project** (**[to verify]**): record one real response of each kind from a throwaway project by hand, as with Open-Meteo fixtures, and keep the file in `tests/fixtures/`.
- **Seed a session** with `context.addInitScript` writing `sb-<ref>-auth-token` to `localStorage`. **[sourced]** Playwright warns that saved browser state "may contain sensitive cookies and headers that could be used to impersonate you or your test account. We strongly discourage checking them into private or public repositories." (<https://playwright.dev/docs/auth>). So no `storageState` file is ever saved from a real sign-in; a seeded session holds a fake token.
- **Pin the clock** (`page.clock.setFixedTime`). With `expires_at = now + 900 s`, the session never needs a refresh in the test, so no refresh call has to be mocked. A test of the expired-session screen (AC-A9) mocks `POST /auth/v1/token?grant_type=refresh_token` with `refresh_token_not_found` instead.
- **Prove PKCE rather than assert a flag.** SHA-256 of the `code_verifier` sent at exchange, base64url-encoded, must equal the `code_challenge` sent at `/authorize` (RFC 7636 `S256`). An implicit-flow client has neither. [tested] a mutation to `flowType: 'implicit'` fails this test.
- **A `?code=` with no stored verifier makes no request and raises no event** [tested, auth-js 2.120.0]; only an explicit `exchangeCodeForSession` throws `AuthPKCECodeVerifierMissingError`. Assert that no `/token` request was made and that `code` is gone from the address bar.
- **Redundant entry (3.3.7) is real.** The email typed earlier is kept between views, so a test that expects an empty field after switching views is wrong.
- **A mutation that survives can mean two guards.** In example 04 the "per-address email limit" mutation survived until both the condition and `classify()` were changed. Check which before declaring a test weak.

- **Canonical routes (2026-12-14):** `/auth/callback` is the Google PKCE return only, and `/auth/confirm?token_hash=…&type=email|recovery` is every email link. Email flows are code-first. The tests assert that `emailRedirectTo` and `redirectTo` for emails are `<origin>/auth/confirm`, that Google's is `<origin>/auth/callback`, that nothing is verified until the Continue tap (a mail scanner opening the link must not use it up), and that a `token_hash` at `/auth/callback` verifies nothing. Source: `docs/architecture/auth.md` §7; Supabase's scanner warning: <https://supabase.com/docs/guides/auth/auth-email-templates>.
- **Sessions after an email link (security review D7, 2026-12-14).** `verifyOtp({ token_hash })` stores a session in the browser that opened the link, which may not be the person's. So `type=email` calls `signOut({ scope: 'local' })` as the very next Auth call after `verifyOtp`, and `type=recovery` keeps the session only for the new-password form, then calls `signOut({ scope: 'global' })` after `updateUser` succeeds (copy `auth.recovery.doneLink`, "Password changed. Sign in with your new password."). The typed-code path in the sheet is different on purpose: `others`, the device stays signed in, copy `auth.recovery.done`. Assert the **order** of the recorded calls (`PUT /auth/v1/user` then `POST /auth/v1/logout?scope=global`), the scope in each path, that a refused password (`weak_password`) signs nobody out, and that `localStorage` is empty afterwards. [tested 2026-12-15] Mutations to `others` and to no sign-out fail the named tests. Whether the real Auth server ends the other sessions is **[to verify]** by hand (doc 05 §1.7 check 11).
- **A code verification signs the browser in.** A test that repeats the flow in one browser must clear the session key between runs, or the second pass lands on the signed-in view.

## 2.1 Stable under load: the example's config

The full runner once failed 8 of 33 cases on the `android` project while the same suite passed 33 of 33 alone (2026-12-14). No test depended on another; the cause was the run environment, so the fix is in the config, not in retries (a retry would hide the next real flake):
- **A free random port per run** (set once in the config through `process.env`, so the workers inherit it). A fixed port that another suite or a second runner also answers on is a silent cross-talk risk: a `BROKEN=1` server (autocomplete off, paste blocked) serving a normal run fails AC-A2, which is what Ward's concurrent full runner saw.
- **`reuseExistingServer: false`.** A server left from an earlier run (for example the `BROKEN=1` one) must never serve a later run; a busy port then fails loudly instead of testing the wrong build.
- **One worker, `timeout` 60 s, `expect` and action timeouts 15 s, no retries.** Chromium plus axe on a loaded 4-core machine can overrun the 5 s `expect` default; about 45 s for the whole file on one worker is cheap.
- Evidence: see the example README for the dates and numbers.

## 3. Server side: the guard matrix

Use the shape of `knowledge/supabase-auth-engineer/examples/02-function-guard-jwt/guard.test.ts` (35 tests, passing 2026-12-11; Juno's fix round for the review's F-01 to F-04 changes its codes and count, so re-read it before copying). **Assert contract codes only** (`no_token`, `invalid_token`, `not_super_admin`, `auth_unavailable`, `misconfigured`, plus `GateFailureCode`: `job_mac_not_accepted`, `not_production`, `commits_disabled`): a wrong role is `403 not_super_admin`, every env-guard failure is `500 misconfigured`, and the body is exactly `{"error": <code>}` (doc 05 `AUTH-API-11`, `AUTH-API-25`):
- Generate an ES256 key pair per run; sign tokens with `jose`; serve the public key from `createLocalJWKSet`. A second key pair with the **same `kid`** is the forgery test.
- Inject `fetch` for the Data API read and **record every call**. That lets a test assert two things at once: the role read used the **caller's** token and the publishable key, and a token rejected locally (`alg: none`, HS256) caused **zero** network calls.
- Build the HS256 confusion token with the public key as the HMAC secret.
- Two "FACT" tests pin what `getClaims()` does in the installed version: it accepts a wrong `iss` and `aud`, and it sends an HS256 token to `GET /auth/v1/user`. Keep them as canaries: when they fail after an upgrade, the reason for the explicit checks needs re-reading.
- `tests/auth/` in the build phase **imports the real guard** from `netlify/functions/_lib/`; the example copy is a model, never the thing under test.

## 4. RLS in PGlite: what it proves and what it can't

- Proves (`01-profiles-rls-pglite/rls.test.ts`, 15 tests): the trigger always writes `'user'` and ignores `raw_user_meta_data` and `raw_app_meta_data`; a user sees only their own row; `UPDATE` of `role` is denied (`42501`, grant revoked and no policy); `INSERT`, `DELETE` and `TRUNCATE` are denied; `anon` can't read; the trigger function isn't callable by clients; `search_path` is empty on the `security definer` function; RLS is on for every table in `public`; the check constraint; the cascade. With `EXTRA_SQL=broken-policy.sql` three of them fail: the suite bites.
- Can't prove: Supabase's **default privileges** on a hosted project (extra grants to `anon` and `authenticated` that the shim doesn't have), or that the Data API exposes only what we expect. **[to verify]** once on the real project after the migration, by hand, with read-only catalog queries (`information_schema.role_table_grants`, `pg_policies`). Supabase documents that "Adding policies doesn't remove" grants, which is why the migration revokes them (<https://supabase.com/docs/guides/database/postgres/row-level-security>).
- The RLS test in the build phase reads the **real migration files** in `supabase/migrations/`, not a copy.

## 5. Accessibility of the sign-in screens (SC 3.3.8)

**[sourced]** Understanding 3.3.8 allows a mechanism that "assists the user in completing the cognitive function test", such as paste and password managers, or an alternative that has none (<https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html>). Automated checks that bite (example 04):
- A **real paste** (`navigator.clipboard.writeText`, focus, `Control+V`) into the password field, in sign-in and in create-account. A script that calls `preventDefault()` on `paste` fails it.
- `autocomplete` values: `username` on the email of a password form, `current-password`, `new-password`, `email` on the reset form, and **zero** `input[autocomplete="off"]`.
- axe (`wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa`) in every auth state, in light and dark.
- axe can't say whether iOS Passwords, Chrome and a third-party manager actually fill the form. That stays a manual check (Wren's verify list).
- Traces contain request and response bodies. Run with `--trace off`; the example's tokens are fake, but the habit matters on any run that has a real session.
