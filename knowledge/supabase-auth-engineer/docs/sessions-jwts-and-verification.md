# Sessions, access tokens, signing keys, and how a Function verifies a token

Sources (fetched 2026-12-11):
- User sessions: <https://supabase.com/docs/guides/auth/sessions>
- JSON Web Token (JWT): <https://supabase.com/docs/guides/auth/jwts>
- JWT claims reference: <https://supabase.com/docs/guides/auth/jwt-fields>
- JWT signing keys: <https://supabase.com/docs/guides/auth/signing-keys>
- Managing user data ("Deleting users"): <https://supabase.com/docs/guides/auth/managing-user-data>
- supabase-js reference, text from <https://supabase.com/llms/js.txt>: <https://supabase.com/docs/reference/javascript/auth-getclaims>, <https://supabase.com/docs/reference/javascript/auth-getuser>, <https://supabase.com/docs/reference/javascript/auth-getsession>, <https://supabase.com/docs/reference/javascript/auth-signout>
- supabase-js source 2.120.0 (`GoTrueClient.getClaims`), behaviour confirmed by `examples/02-function-guard-jwt` tests
- RFC 8725, JWT best current practices: <https://www.rfc-editor.org/rfc/rfc8725>
- jose (JWT library used in the example): <https://github.com/panva/jose>

## Sessions
- "A session is created when a user signs in. By default, it lasts indefinitely and a user can have an unlimited number of active sessions on as many devices."
- "Access tokens are designed to be short lived, usually between 5 minutes and 1 hour while refresh tokens never expire but can only be used once."
- "The `supabase-js` client library refreshes the session for you, because its `autoRefreshToken` option defaults to `true`." "In the browser, auto refresh pauses while the tab is hidden, and resumes with a check of the session when the tab is visible again."
- Defaults for the access token lifetime: "Most applications should use the default expiration time of 1 hour." "Values below 5 minutes, and especially below 2 minutes, should not be used in most situations" (load, clock skew, refresh ahead of time).
- Session limits (time-box, inactivity timeout, single session per user): "This feature is only available on Pro Plans and up." Beach Day is on the Free plan, so a session never ends by policy; it ends at sign-out, password change, or when a refresh fails.
- Refresh token reuse detection: a token may be reused within a 10 second interval; "Should the reuse attempt not fall under these two exceptions, the whole session is regarded as terminated and all refresh tokens belonging to it are marked as revoked." It "does not guard against the case where a user's session is stolen from their device."

## Sign out
- "By default, `signOut()` uses the **global** scope, which signs out the user on every device they are signed in on (not just the current one). Pass `{ scope: 'local' }` to only sign out the current session."
- `local`: "The local session is removed first ... then the client makes a best-effort request to revoke the refresh token on the server." `global`: "All of the user's sessions are first invalidated on the server. Once the server acknowledges the request, the local session is cleared. If server logout fails, the local session is retained". `others`: "All other sessions are invalidated ... the current local session remains unchanged."
- "With the default `global` scope, `signOut()` while offline returns an error and keeps the user signed in. To sign out regardless, fall back to `signOut({ scope: 'local' })`."
- The limit that matters most for Beach Day: "There is no way to revoke a user's access token jwt until it expires." "When the user signs out, Supabase revokes the refresh token and deletes the JWT from the client-side. This does not revoke the JWT and it will still be valid until it expires."
- "How to ensure an access token (JWT) cannot be used after a user signs out: Most applications rarely need such strong guarantees. Consider adjusting the JWT expiry time ... If this is still necessary, you should try to use this validation logic only for the most sensitive actions within your application. When a user signs out, the sessions affected by the sign-out are removed from the database entirely. You can check that the `session_id` claim in the JWT corresponds to a row in the `auth.sessions` table."
- "Deleting a user from the `auth.users` table does not automatically sign out a user." After deleting "a token already in the user's hands stays valid until its `exp` claim passes". Two ways to handle the window: "Bound it: keep the access token (JWT) expiry short" and "Close it for sensitive operations: validate the `session_id` claim against the `auth.sessions` table".

Beach Day (proposal): the Logout button calls `signOut({ scope: 'local' })` for "log out here" and offers "Sign out everywhere" (`global`) as a separate action, because the default `global` surprises people. Whether a signed-out token can still chat with an agent until it expires (up to the access-token lifetime) is a decision for Ellis and Ward; `getUser()` at Approve closes it for the one action that commits code.

## What is in the access token (claims reference)
Required: `iss` ("https://project-ref.supabase.co/auth/v1"), `aud` ("authenticated" or "anon"), `exp`, `iat`, `sub` (user id), `role`, `aal`, `session_id`, `email`, `phone`, `is_anonymous`. Optional: `jti`, `nbf`, `app_metadata`, `user_metadata`, `amr`.
- `role`: "the Postgres role to use when applying Row Level Security policies" (`authenticated` for a signed-in user). It is **not** the Beach Day role. A guard that tests `role === 'super_admin'` on the claim would never match, and one that trusted a custom claim would trust the wrong thing.
- `aal`: "`aal1` Single-factor authentication (password, OAuth, etc.)", "`aal2` Multi-factor authentication (password + TOTP, etc.)".
- `amr`: "[{"method": "password", "timestamp": 1640991600}]". Methods include `oauth`, `password`, `totp`, `recovery`, `token_refresh`. Note `token_refresh` can appear, so "signed in recently" must be read from the timestamp of the sign-in method, not from `iat` (to verify exact behaviour before re-auth at Approve relies on it).
- `is_anonymous`: anonymous sign-ins get `role: authenticated` too. The guard rejects `is_anonymous: true`.
- The legacy `anon` token has `iss: "supabase"`, `aud: "anon"`, `role: "anon"`; a `service_role` token has `role: "service_role"`. The guard's issuer, audience and role checks reject all of them.
- `user_metadata` is in the token and "Users can edit their own user metadata". Never authorize on it.

## Signing keys and the JWKS endpoint
- Two systems: legacy "JWT secret" (a shared secret, "No longer recommended") and "Signing keys" (asymmetric RSA or elliptic curve, or shared secret).
- Asymmetric: "JWT validation is fast and does not involve Auth server." `ES256` uses the NIST P-256 curve ("Elliptic Curves are a faster alternative than RSA, while providing comparable security"); for `RS256` the page says "We recommend using the P-256 elliptic curve instead." `HS256` is "Not recommended for production applications."
- "Supabase Auth exposes a JSON Web Key Set URL for each Supabase project: `GET https://project-id.supabase.co/auth/v1/.well-known/jwks.json`. ... Be aware that this endpoint does not return any keys if you are not using asymmetric JWT signing keys."
- Caching: "This discovery endpoint is cached by Supabase's edge servers for 10 minutes. Furthermore the Supabase client libraries may cache the keys in memory for an additional 10 minutes." "Make sure that you do not cache this data for longer in your application". "We recommend waiting at least 20 minutes when creating a standby signing key, or revoking a previously used key."
- "Urgent key revocation. ... due to the multi-level cache your application components may still trust and authenticate JWTs signed with the revoked key. Supabase products (Auth, Data API, Storage, Realtime) do not rely on this cache and revocation is instantaneous."
- Shared-secret projects: "we recommend always verifying a user access token directly with the Auth server" and "We strongly recommend against" verifying with the shared secret.

Beach Day: the lead enables asymmetric signing keys (migrate from the legacy JWT secret) before launch; with the legacy secret the JWKS endpoint is empty and every Function request would need a round trip to the Auth server. Rotating a key means waiting about 20 minutes before relying on it.

## getClaims() vs getUser() vs getSession()
| Call | What it does (quotes) | Use in Beach Day |
|---|---|---|
| `getSession()` | "This method loads values directly from the storage attached to the client ... the values in it may not be authentic". "`getSession` is insecure on the server." | Browser only, to show UI. Never for a decision on the server. |
| `getClaims(jwt?)` | "Extracts the JWT claims present in the access token by first verifying the JWT against the server's JSON Web Key Set endpoint `/.well-known/jwks.json` which is often cached". "If the project is not using an asymmetric JWT signing key ... it always sends a request to the Auth server (similar to GoTrueClient.getUser)". | Every Function request, **plus** our own checks (below). |
| `getUser(jwt?)` | "performs a network request to the Supabase Auth server, so the returned value is authentic and can be used to base authorization rules on." "Should always be used when checking for user authorization on the server." | Approve (and any action where a signed-out or deleted user must not pass). |

What `getClaims(jwt)` really checks (source, 2.120.0, confirmed by two tests in `examples/02-function-guard-jwt`):
1. It decodes the token, checks `exp` (unless `allowExpired`), and verifies the signature with the key whose `kid` matches the JWKS.
2. It does **not** check `iss`, `aud`, `role` or `is_anonymous`. A token with `iss: https://evil.example/auth/v1` and an unrelated `aud`, signed by a trusted key, comes back with `error: null`. In practice only Supabase's own key signs tokens for our project, but the guard must still check them (RFC 8725 sections 3.8 and 3.9: "the application MUST validate that the cryptographic keys used ... belong to the issuer" and "MUST validate the audience value").
3. If the header `alg` starts with `HS`, or there is no `kid`, or WebCrypto is missing, it falls back to `getUser(token)`: a request to `GET /auth/v1/user`. So a forged `alg: HS256` or `alg: none` token costs a network call to the Auth server per request. Our guard reads the header first and rejects anything but `ES256` and `RS256` with a `kid` before any lookup (RFC 8725 3.1 and 3.2: "MUST NOT use any other algorithms").
4. If called without a `jwt` argument it reads the stored session (and may refresh it). In a Function always pass the bearer token explicitly.
5. `getClaims(jwt, { jwks })` takes a key set, which lets tests run with no network.

The example guard uses `jose` (`jwtVerify` with `algorithms`, `issuer`, `audience`, `requiredClaims`) instead of `getClaims`, because it makes each of those checks explicit and keeps the Function free of the supabase-js client. Supabase's own JWT page shows the same `jose` + `createRemoteJWKSet` pattern ("rely on `supabase.auth.getClaims()`, or other high-quality JWT verification libraries for your language"). Either is acceptable; the checks are not optional.

## Per-route verification plan (for Ellis and Otto to confirm)
| Route type | Check |
|---|---|
| Read-only and chat (`/api/agents`, `/api/chat`, job status) | local verification (jose or `getClaims(jwt)`) + `iss`, `aud`, `role`, not anonymous + role from `profiles` with the caller's token |
| Enqueue background job | same, then sign the job record with `JOB_HMAC_KEY` (the background Function cannot re-verify a token that may have expired) |
| Approve | same, plus `getUser(jwt)` (server-side check; the user and session still exist), plus a recent sign-in, plus production context (D-003) |
| Background Function | trusts only a valid HMAC on the job record; never a token |

Rate-limit caveat for `getUser()`: the Auth rate-limit table lists `/auth/v1/user` among the endpoints "limited by IP address", default "30 requests per 5 minutes, with bursts up to 30 requests". All Netlify Function calls leave from shared egress addresses, so calling `getUser()` on every request could hit that limit. Use it only at Approve (to verify whether `GET /auth/v1/user` counts against that bucket; the table lists the path, which is not proof).

## To verify
- Default access-token lifetime on this project (docs say 1 hour by default) and what lifetime the lead wants.
- `amr` timestamp shape after a refresh, for the "recent sign-in at Approve" rule.
- Whether the Supabase JWKS response stays reachable from Netlify Functions (it should; outbound HTTPS is allowed on Functions, not checked here).
