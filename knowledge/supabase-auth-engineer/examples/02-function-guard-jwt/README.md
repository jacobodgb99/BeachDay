# Example 2: the Function guard (verify the token, then the role)

What good looks like (sources in `../../docs/sessions-jwts-and-verification.md` and `profiles-rls-and-roles.md`):
- Every request to a console route carries `Authorization: Bearer <access token>`. The Function verifies it **locally** against the project's public keys (JWKS) with an explicit algorithm list (**`ES256` only**, auth.md §5), the exact issuer `https://<ref>.supabase.co/auth/v1`, audience `authenticated`, `role` claim `authenticated`, not anonymous, a UUID `sub`, and a **real `session_id`** (a UUID that is not the nil UUID).
- The Beach Day role is **not** taken from the token. The guard reads `public.profiles.role` through the Data API with the caller's own token and the publishable key, so RLS decides what it can see.
- **Response codes are the contract's, and only those** (security review 2026-12-14, D1 and D2; `AuthFailureCode` in `docs/architecture/auth.md` §2). The body is `{"error": <code>}` and nothing else:
  - `401 no_token` (no header) or `401 invalid_token` (anything wrong with the token, including a failed `session_id` check, or the Data API rejecting it);
  - `403 not_super_admin` for a valid token whose role is not `super_admin`, and also for zero or two profile rows (no separate `no_profile`);
  - `503 auth_unavailable` when Supabase can't be reached or answers badly (fail closed, for example a paused project);
  - `500 misconfigured` for **every** env-guard failure: a forbidden secret, or a bad public pair. The body never says which. The reason goes to `detail`, a log-only field (variable **names**, never values).
  - `reauth_required` and `mfa_required` are Approve-only codes and belong to the Approve guard, not this example.
- Only the project URL and the publishable key are used. The **canonical env rule** (security review F-03, console rules §6; Penny's example 02 uses the same regex) makes every request fail with `500 misconfigured` when:
  - a variable **name** matches `/(^|_)SERVICE_(ROLE|KEY)|^(VITE_|NEXT_PUBLIC_)?SUPABASE_.*(SECRET|JWT|SERVICE)/i`, **even when its value is empty** (`SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_KEY`, `SUPABASE_JWT_SECRET` the legacy shared HS256 secret, ...);
  - a value **contains** `sb_secret_` (any name, any position);
  - a value is a JWT whose payload says `service_role` (any name);
  - the public pair is wrong: the URL is not exactly `https://<ref>.supabase.co`, or the key is not an `sb_publishable_` key (a pasted secret key or a legacy JWT in the public slot). The `VITE_SUPABASE_*` env vars are checked as well as the values passed in.

## Files
- `guard.ts`: `requireSuperAdmin(req, config)`, `forbiddenSupabaseEnv(env)`, `publicPairProblem(url, key)`, `supabaseProjectOrigin(url)`, `remoteJwks(url)` and `toResponse(result)`. Uses `jose`.
- `guard.test.ts`: 42 tests. Keys are generated locally (ES256); the Data API is a small in-memory mock that applies "own row only" and records every request.

## Run
From this folder (needs `jose` and `@supabase/supabase-js` in `knowledge/node_modules`):
```bash
node --test guard.test.ts
```
Results when written (2026-12-11, jose 6.3.1, @supabase/supabase-js 2.120.0): `tests 35, pass 35, fail 0`, about 0.25 s, no network. Updated 2026-12-14 (AUTH-ENV-01 and AUTH-ENV-04 from Tess's matrix): `tests 37, pass 37, fail 0`. Fix round for review findings F-01 to F-04 (2026-12-15): `tests 42, pass 42, fail 0`.

## What the tests prove
- **401:** (`no_token` for no header, `invalid_token` for the rest) no header, wrong scheme, malformed or non-JSON tokens, expired, wrong issuer (other project, other host, trailing slash), wrong audience (`anon`, `service_role`, other), `role` claim `anon`/`service_role`, `is_anonymous`, non-UUID subject, `session_id` missing, malformed or the nil UUID (also in upper case; no network call, F-02), an RS256 token (ES256 only, F-04; no network call), signed by a different key (same `kid`), unknown `kid`, payload swapped after signing, `alg: none` and an HS256 token keyed with the public key (rejected from the header, with **no** network call).
- **403 `not_super_admin`:** role `user`; no profile row; a valid token carrying `user_metadata.role`, `app_metadata.role`, `user_role` and `roles` set to `super_admin` (a forged claim does nothing); an unexpected response shape (two rows, an object, an array value).
- **200:** a valid token whose profile says `super_admin` (the result also returns the `sessionId` for the audit entry).
- **The caller's token is used:** the one request to the Data API carries `Authorization: Bearer <that token>` and `apikey: <publishable>`, nothing containing `sb_secret_`. The same query through supabase-js (`accessToken` option) sends the same two headers.
- **Fail closed:** `503 auth_unavailable` when fetch throws or Supabase answers 5xx or HTML; `401 invalid_token` when the Data API itself rejects the token.
- **Secret keys (F-03):** a valid `super_admin` token still gets `500 misconfigured` for each forbidden name (also with an empty or unset value, lower case, with a `VITE_` or `NEXT_PUBLIC_` prefix), for any variable whose value contains `sb_secret_` (not only starts with it), and for any variable holding a JWT whose payload says `service_role`. `SUPABASE_JWT_SECRET` is forbidden too (AUTH-ENV-01).
- **Public pair (AUTH-ENV-04):** an empty key, `sb_secret_...`, a bare `sb_publishable_`, a too-short key, a legacy anon JWT or a key with a leading space, and a URL that is `http`, has a path or trailing slash, or is not `<ref>.supabase.co`, all give `500 misconfigured`; the public env vars are checked as well. The legacy `anon` key (public by design) and the public pair are allowed. Reported names never include values.
- **Only contract codes leave the guard:** every response body is exactly `{"error": <code>}` with `<code>` one of the five above, and a mixed set of failing requests proves it. `detail` (names and reasons) never reaches the body.
- Two **facts about `getClaims()`** (supabase-js 2.120.0), so nobody relies on it alone: it accepts a token with a wrong issuer and audience (`error: null`), and for an HS256 token it calls `GET /auth/v1/user` instead of rejecting it locally.
- Mutations tried on a scratch copy of `guard.ts`, each caught: removing the issuer check, the audience check, the `role` check, the `is_anonymous` check, the secret-key check, the `super_admin` comparison, sending the publishable key instead of the caller's token, and treating an unreachable Supabase as success. Added in the fix round and also caught: dropping the `session_id` check, accepting the nil UUID, accepting RS256, ignoring forbidden names with empty values, `startsWith` instead of `includes` for `sb_secret_`, an internal code such as `no_profile` in a response, and `detail` in the body.

## How this maps to the contract (`docs/architecture/auth.md` §2)
This example is one file so it can be tested in one place. The build splits it:
- `verifyAccessToken(token, level)` in `_lib/supabase-auth.ts` (Juno): header and signature checks, `iss`, `aud`, `role`, `is_anonymous`, `sub`, `session_id` and the profile read. At the `approve` level it also runs the re-auth window, `aal2` (if MFA is on) and `getUser()`. It builds no `Response`.
- `requireSuperAdmin(req, "standard")` and `requireSuperAdmin(req, "approve", { deployContext })` in `_lib/auth.ts` (Otto): the env guard, the request guard and the bearer header, then `verifyAccessToken`, then a ready JSON `Response`. At `approve` it first runs console rules §1 #1 to #3 (`GateFailureCode`: `job_mac_not_accepted`, `not_production`, `commits_disabled`) from the request, env and `deployContext` alone, so a refusal makes no Auth-server or Data API call.
- `requireSuperAdmin(req, cfg)` here is the `standard` path as one function that returns a `GuardResult`; the `GateFailureCode` checks and Approve's `reauth_required` and `mfa_required` are not in it.

## Not covered
- Real JWKS fetching and cache behaviour (`remoteJwks` is only constructed). Supabase caches the key set at the edge for 10 minutes; `jose` caches for 10 minutes by default; "wait at least 20 minutes" after creating or revoking a key.
- Requiring `aal2` (MFA) or a recent sign-in at Approve (`reauth_required`, `mfa_required`), the job-MAC refusal, and `getUser()` at Approve: they belong to the Approve guard in `_lib/auth.ts` (decision D6 of the review: local checks #1 to #3 run before the Auth-server call).
- Real PostgREST and a real Auth server.
