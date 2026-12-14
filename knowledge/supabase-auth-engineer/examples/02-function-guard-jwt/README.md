# Example 2: the Function guard (verify the token, then the role)

What good looks like (sources in `../../docs/sessions-jwts-and-verification.md` and `profiles-rls-and-roles.md`):
- Every request to a console route carries `Authorization: Bearer <access token>`. The Function verifies it **locally** against the project's public keys (JWKS) with an explicit algorithm list (`ES256`, `RS256`), the exact issuer `https://<ref>.supabase.co/auth/v1`, audience `authenticated`, `role` claim `authenticated`, and not anonymous.
- The Beach Day role is **not** taken from the token. The guard reads `public.profiles.role` through the Data API with the caller's own token and the publishable key, so RLS decides what it can see.
- `401` for any bad token, `403` for a valid token whose role is not `super_admin`, `503` when Supabase can't be reached (fail closed, for example a paused project), `500` if a secret key is configured.
- Only the project URL and the publishable key are used. A `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET` (the legacy shared HS256 secret), any `sb_secret_` value or any `service_role` JWT in the environment makes every request fail, and so does a publishable key that does not start with `sb_publishable_` (a pasted secret key or a legacy JWT in the public slot).

## Files
- `guard.ts`: `requireSuperAdmin(req, config)`, `forbiddenSupabaseEnv(env)`, `publishableKeyProblem(key)`, `remoteJwks(url)` and `toResponse(result)`. Uses `jose`.
- `guard.test.ts`: 37 tests. Keys are generated locally (ES256); the Data API is a small in-memory mock that applies "own row only" and records every request.

## Run
From this folder (needs `jose` and `@supabase/supabase-js` in `knowledge/node_modules`):
```bash
node --test guard.test.ts
```
Results when written (2026-12-11, jose 6.3.1, @supabase/supabase-js 2.120.0): `tests 35, pass 35, fail 0`, about 0.25 s, no network. Updated 2026-12-14 (AUTH-ENV-01 and AUTH-ENV-04 from Tess's matrix): `tests 37, pass 37, fail 0`.

## What the tests prove
- **401:** no header, wrong scheme, malformed or non-JSON tokens, expired, wrong issuer (other project, other host, trailing slash), wrong audience (`anon`, `service_role`, other), `role` claim `anon`/`service_role`, `is_anonymous`, non-UUID subject, signed by a different key (same `kid`), unknown `kid`, payload swapped after signing, `alg: none` and an HS256 token keyed with the public key (rejected from the header, with **no** network call).
- **403:** role `user`; no profile row; a valid token carrying `user_metadata.role`, `app_metadata.role`, `user_role` and `roles` set to `super_admin` (a forged claim does nothing); an unexpected response shape (two rows, an object, an array value).
- **200:** a valid token whose profile says `super_admin`.
- **The caller's token is used:** the one request to the Data API carries `Authorization: Bearer <that token>` and `apikey: <publishable>`, nothing containing `sb_secret_`. The same query through supabase-js (`accessToken` option) sends the same two headers.
- **Fail closed:** 503 when fetch throws or Supabase answers 5xx or HTML; 401 when the Data API itself rejects the token.
- **Secret keys:** a valid `super_admin` token still gets 500 if `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_SERVICE_KEY` is set, if any variable holds an `sb_secret_` value, or any variable holds a JWT whose payload says `service_role`. `SUPABASE_JWT_SECRET` is forbidden too (AUTH-ENV-01).
- **Publishable key prefix (AUTH-ENV-04):** an empty key, `sb_secret_...`, a bare `sb_publishable_`, a legacy anon JWT or a key with a leading space gives 500 `publishable_key_invalid`; the public env var `VITE_SUPABASE_PUBLISHABLE_KEY` is checked as well. Mutations: dropping `SUPABASE_JWT_SECRET` from the list, or the prefix check, each fails a test. The legacy `anon` key (public by design) and the public pair are allowed. Reported names never include values.
- Two **facts about `getClaims()`** (supabase-js 2.120.0), so nobody relies on it alone: it accepts a token with a wrong issuer and audience (`error: null`), and for an HS256 token it calls `GET /auth/v1/user` instead of rejecting it locally.
- Mutations tried on a scratch copy of `guard.ts`, each caught: removing the issuer check, the audience check, the `role` check, the `is_anonymous` check, the secret-key check, the `super_admin` comparison, sending the publishable key instead of the caller's token, and treating an unreachable Supabase as success.

## Not covered
- Real JWKS fetching and cache behaviour (`remoteJwks` is only constructed). Supabase caches the key set at the edge for 10 minutes; `jose` caches for 10 minutes by default; "wait at least 20 minutes" after creating or revoking a key.
- Requiring `aal2` (MFA) or a recent sign-in at Approve, and `getUser()` at Approve: decisions for Ellis, Ward and the lead.
- Real PostgREST and a real Auth server.
