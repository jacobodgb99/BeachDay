# Auth architecture: Supabase Auth for the Agent Console

> **Status: Accepted (2026-12-14).** This is the design of [D-007](../decisions.md#d-007-supabase-auth-replaces-the-console-password-gate) ("Supabase Auth replaces the console password gate"), which the project lead accepted on 2026-12-14. It supersedes the password gate in [doc 04 §5.2](../04-agent-console.md). Accepting D-007 did **not** decide the lead's open items in §15 (MFA L2, console origin L3, sign-up L4, password length L5, and the rest): each stays open until the lead answers it. Nothing here is built yet: the build phase starts when the security expert's conditions in [`security/reviews/2026-12-11-supabase-auth-design.md`](../security/reviews/2026-12-11-supabase-auth-design.md) §4.1 hold, and commits stay off until the release gate in [console rules §11](../security/console-rules.md) passes.
>
> Owner: software-architect (Ellis). Drafted 2026-12-11; fix round for Ward's review (D1, D2, D5–D9) applied 2026-12-15. Reviewers: security-expert (Ward, release veto), netlify-engineer (Penny, §9–§11), supabase-auth-engineer (author of `_lib/supabase-auth.ts`, `src/auth/**`, `supabase/**`).

Facts below are quoted from official docs (links in Sources at the end). Things not yet checked against the live service are marked **to verify**.

## 1. Summary

| Concern | Runs in | Decision |
|---|---|---|
| Sign up, log in, log out, forgot password, Continue with Google | Browser → Supabase Auth (`https://<project-ref>.supabase.co/auth/v1`) | `@supabase/supabase-js` with the **publishable key** and `flowType: 'pkce'` (§7) |
| Who is signed in, for every `/api/*` call | Netlify Function (`_lib/supabase-auth.ts`, then `_lib/auth.ts` `requireSuperAdmin`) | Verify the access token locally against the JWKS (ES256 only), then read the role from `public.profiles` **with the caller's own token** (§3, §4) |
| The role (`user` / `super_admin`) | Supabase Postgres, one table `public.profiles` under RLS | Never from the token, `user_metadata` or the browser (§4) |
| Approve | Netlify Function | Everything above **plus** an Auth-server check (`GET /auth/v1/user`) and a recent sign-in (§6) |
| Background agent jobs | Netlify background Function | No token at all; trusts a job record MACed with `JOB_HMAC_KEY` at enqueue (§8) |
| Console data (transcripts, jobs, proposals, counters, audit) | Netlify Blobs | Unchanged. Blobs stays the console's only data store. The `sessions` store goes away |
| Forecast app | Browser → Open-Meteo | **Unchanged and independent of Supabase.** It must keep working when Supabase is down or paused (§12) |

What goes away: `POST/DELETE /api/session`, the scrypt `CONSOLE_PASSWORD_HASH`, the `SESSION_SECRET` cookie, the Blobs `sessions` store and the failed-login lockout. Supabase Auth does sign-in, password storage, email confirmation, password reset and its own rate limits.

No new server: Supabase is a hosted service like Open-Meteo, GitHub and the Claude API. That is why D-007 amends D-001 ("no third-party backends") rather than breaking it silently.

## 2. Contract (types first)

Shared types, build-phase home `src/types/auth.ts` (architect-owned). Functions import them with `import type` only. Type-checked on 2026-12-11 with TypeScript 7.0.2 and the strict baseline from `knowledge/software-architect/docs/typescript-strictness.md`. A must-fail file (status `418`, role `"admin"`, reading `caller` from a failure) gave exactly three errors. Re-checked on 2026-12-14 after adding `mfa_required` (Ward's new code): the contract compiles, the same three errors, and `"mfa_required"` is accepted as an `AuthFailureCode`. Re-checked on 2026-12-15 after adding `GateFailureCode`, `ApproveGuardOptions` and the two guard signatures (D6): the block compiles with a caller file, and a must-fail file gave exactly six errors (the three above, `requireSuperAdmin(req, "approve")` without `{ deployContext }`, `"standard"` with it, and `"forbidden"` as a gate code).

**Built 2026-12-15 as `src/types/auth.ts`.** The two `declare function` lines below are written there as the function types `VerifyAccessToken` and `RequireSuperAdmin` (an overloaded call signature), because Functions import only types from `src/**`: a declared value would type-check and then be missing at runtime. Implement as `export const verifyAccessToken: VerifyAccessToken = …` and `export const requireSuperAdmin: RequireSuperAdmin = …`. Everything else is unchanged. A must-fail file still fails on a missing `{ deployContext }`, status `418` and reading `caller` from a failure. The `/api` codes outside the auth contract are in `src/types/console.ts`.

```ts
/** The only two roles. Stored in public.profiles.role, never in a token or user_metadata. */
export type Role = "user" | "super_admin";

/** What the guard knows after a request passed every check. */
export interface VerifiedCaller {
  readonly userId: string;        // JWT `sub` (uuid) = auth.users.id = profiles.id
  readonly sessionId: string;     // JWT `session_id`
  readonly role: Role;            // read from public.profiles with the caller's own token
  readonly aal: "aal1" | "aal2";  // JWT `aal`
  readonly lastSignInAt: number;  // latest amr[].timestamp among REAUTH_METHODS (console rules §1.1), epoch seconds
  readonly expiresAt: number;     // JWT `exp`, epoch seconds
}

export type AuthFailureCode =
  | "no_token"          // 401: no `Authorization: Bearer …`
  | "invalid_token"     // 401: bad signature/alg/iss/aud/role/exp, or Auth server rejects it
  | "reauth_required"   // 401: Approve needs a sign-in within REAUTH_WINDOW_S (console rules §1.1)
  | "mfa_required"      // 401: Approve needs aal2, only if the lead turns MFA on (console rules §1.2)
  | "not_super_admin"   // 403: valid user, but not exactly one profile row with role super_admin (zero or two rows: same code)
  | "auth_unavailable"  // 503: JWKS, Auth or Data API unreachable (e.g. paused project)
  | "misconfigured";    // 500: every env-guard failure: a forbidden secret is set, or the public pair is missing/wrong

export type AuthResult =
  | { readonly ok: true; readonly caller: VerifiedCaller }
  | { readonly ok: false; readonly status: 401 | 403 | 500 | 503; readonly code: AuthFailureCode };

/** How strict a route is. `approve` adds the Auth-server check and the re-auth window. */
export type GuardLevel = "standard" | "approve";

/** Refusals requireSuperAdmin makes itself, from the request, env and deploy context, before verifyAccessToken (console rules §1 #1–#3). */
export type GateFailureCode =
  | "job_mac_not_accepted" // 403: an `x-job-mac` header on any browser route (#1; Approve repeats it)
  | "not_production"       // 403: Approve outside context.deploy.context === "production" (#2, D-003)
  | "commits_disabled";    // 403: Approve while CONSOLE_COMMITS_ENABLED !== "true" (#3)

/** Required third argument at the `approve` level: the Function passes `context.deploy.context`. */
export interface ApproveGuardOptions {
  readonly deployContext: string;
}

/** _lib/supabase-auth.ts (Juno): token checks, profile read and, at `approve`, #4–#7. Builds no Response. */
export declare function verifyAccessToken(token: string, level: GuardLevel): Promise<AuthResult>;

/** _lib/auth.ts (Otto): every Function except agent-run. A refusal comes back as a ready JSON Response. */
export declare function requireSuperAdmin(req: Request, level: "standard"): Promise<VerifiedCaller | Response>;
export declare function requireSuperAdmin(req: Request, level: "approve", opts: ApproveGuardOptions): Promise<VerifiedCaller | Response>;

/** Identity stored with a queued job (Blobs `jobs/{id}`), MACed with JOB_HMAC_KEY. */
export interface JobIdentity {
  readonly jobId: string;
  readonly userId: string;
  readonly role: "super_admin";   // only super_admin can enqueue
  readonly verifiedAt: number;    // epoch seconds, when /api/jobs verified token + role
  readonly mac: string;           // base64url HMAC-SHA256 over the four fields above
}
```

Response bodies (Ward's D1, D2): a refusal is `{"error": "<code>"}` with `Cache-Control: no-store`, and `<code>` is always an `AuthFailureCode`, a `GateFailureCode` or another code in doc 04 §5.2's failure list. Never prose, upstream detail or an internal sub-code. A wrong role, a missing profile row and two rows all give **`403 not_super_admin`** (no `no_profile`, no `forbidden`). **Every** env-guard failure, including a missing or wrong public pair, gives **`500 misconfigured`** (no `publishable_key_invalid`, no per-secret code); the finer reason goes only to the log, as variable **names**.

Module boundaries:
- `netlify/functions/_lib/supabase-auth.ts` (supabase-auth-engineer, reviewed by Ward): `verifyAccessToken(token, level): Promise<AuthResult>`. It does the local token checks, the profile read and, at `approve`, #4 real `session_id`, #5 re-auth window, #6 `aal2` (only if MFA is on) and #7 the Auth-server check (`getUser`), in that order. It does no HTTP response building.
- `netlify/functions/_lib/auth.ts` (Otto, reviewed by Ward): `requireSuperAdmin(req, "standard")` or `requireSuperAdmin(req, "approve", { deployContext })`. It runs the env guard (§10) and the request guard (doc 04 §5.2), reads the bearer header, calls `verifyAccessToken`, maps failures to JSON responses, and checks `role === "super_admin"`. **Every** Function calls it first, except the background runner (§8).
- **Approve order (Ward's D6; the order wins and the contract adapts):** at `approve`, `requireSuperAdmin` runs console rules §1 #1–#3 (no `x-job-mac`, production deploy context, `CONSOLE_COMMITS_ENABLED === "true"`) from the request, env and `deployContext` alone, **before** it reads the bearer header or calls `verifyAccessToken(token, "approve")`. So a refusal for a Deploy Preview or a closed kill switch makes **zero** Data API, Auth-server and GitHub calls (AUTH-APR-05/06), and a Deploy Preview request with no token gets `403 not_production`, not `401 no_token`. The env guard (`500 misconfigured`) still answers before everything.
- `src/auth/**` (supabase-auth-engineer): the browser client and the sign-in, sign-up, OAuth, reset and sign-out calls. No rendering.
- Screens: `src/ui/**` (Remy) and `console/**` (Otto), from Wren's flows (`docs/design/ux/auth-flows.md`).

## 3. Request flow

```text
Browser (app or /console/)
  │ 1. sign in (password or Google) ──HTTPS──▶ https://<ref>.supabase.co/auth/v1   (publishable key)
  │    ◀── access token (JWT, ES256) + refresh token, kept by supabase-js
  │
  │ 2. fetch('/api/…', { headers: { Authorization: 'Bearer <access token>' } })   (same origin)
  ▼
Netlify Function ── requireSuperAdmin(req, "standard") | requireSuperAdmin(req, "approve", { deployContext })
  ├─ env guard: forbidden secrets absent, public pair present (§10)        else 500 misconfigured
  ├─ request guard (doc 04 §5.2), incl. no x-job-mac header                 else 4xx (403 job_mac_not_accepted)
  ├─ approve only, before any token work: production context, kill switch   else 403 not_production / commits_disabled
  ├─ token: alg ES256 + kid, signature via JWKS, exp, iss, aud, role (§5)   else 401
  ├─ profile: GET /rest/v1/profiles?select=role&id=eq.<sub>                 else 403 not_super_admin / 503
  │           apikey: <publishable key>, Authorization: Bearer <same token>  (RLS: own row only)
  ├─ approve only: real session_id, recent sign-in, aal2 if MFA is on, then GET /auth/v1/user with the same token   else 401 (503 if Auth is unreachable)
  └─ route logic (Claude, GitHub, Blobs) as in doc 04
```

The browser never sends a cookie to `/api/*`, and Functions never hold a Supabase key that bypasses RLS.

## 4. Where the role comes from

**Decision (confirms plan §3.2–3.4):** every request reads `public.profiles.role` through the Supabase Data API **with the caller's own access token**. RLS lets the caller read only their own row. There is no secret key anywhere.

- Supabase: "Users can edit their own user metadata, so a role or tenant ID stored there lets a user grant themselves access … Don't use user metadata, including the `user_metadata` claim in the JWT, in RLS policies or authorization logic." So the role is never read from `user_metadata`, `raw_user_meta_data` or any token claim.
- **Never use Supabase's official "update own profile" policy or grant on `profiles`.** The User Management page pairs `create policy "Users can update their own profile" … for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id)` with `GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated`. Both conditions compare only the id, so on a table with a `role` column every user could run `update public.profiles set role = 'super_admin' where id = auth.uid()`. Kit's PGlite example loads exactly that policy as `broken-policy.sql` and the suite fails with it (`knowledge/supabase-auth-engineer/docs/profiles-rls-and-roles.md`). If users ever edit a display name, it goes in a separate table, never in the one holding the role.
- **Grants first, then RLS, in the same migration.** Supabase: "On existing projects, a new table in `public` starts with every privilege already granted to all three roles", including `truncate`, and "Adding policies doesn't take those grants back". PostgreSQL: "Operations that apply to the whole table, such as TRUNCATE and REFERENCES, are not subject to row security." So the migration runs `revoke all on table public.profiles from anon, authenticated;` first, then `grant select on table public.profiles to authenticated;` and nothing else, then enables RLS with one `select` policy `to authenticated using ((select auth.uid()) = id)`. No insert, update or delete grant or policy exists for any client role. Sources: <https://supabase.com/docs/guides/database/postgres/row-level-security> (the grant quotes), <https://supabase.com/docs/guides/api/securing-your-api>, <https://www.postgresql.org/docs/current/ddl-rowsecurity.html>.
- Table shape and trigger as in plan §3.4. The trigger is `security definer set search_path = ''` and always inserts `'user'`. Supabase: "If the trigger fails, it could block signups, so test your code thoroughly". The PGlite example in `knowledge/supabase-auth-engineer/examples/01-*` is that test (T2).
- How Functions query as the caller: either a plain `fetch` with `apikey: <publishable>` and `Authorization: Bearer <JWT>` (the shape in Supabase's JWT guide cURL example), or `createClient(url, publishableKey, { accessToken: async () => jwt })`. Supabase says setting a custom `Authorization` header on the client "is no longer recommended". The supabase-auth-engineer picks one. **My recommendation is the plain `fetch`**: one request, no client state, and `supabase-js` stays a browser-only dependency.
- Zero rows, more than one row, or a role outside the two values → `403 not_super_admin` (fail closed). A non-2xx from the Data API → `401` if it is 401, else `503 auth_unavailable`.
- A bonus: "Supabase products (Auth, Data API, Storage, Realtime) do not rely on this cache and revocation is instantaneous." So the profile read also re-checks the token's signature at Supabase on every request, even if our JWKS cache is stale.

**No custom access-token hook (confirms plan §3.3).** A hook could put the role in the JWT and save the profile read. But the role in a token stays as it was when the token was issued: a demoted `super_admin` would keep access until the token expires or is refreshed ("To force a refresh, for example to pick up changed custom claims, call `refreshSession()`"). One indexed primary-key read per request is cheap, and it makes demotion take effect on the **next request**. One fewer moving part in the database, too.

## 5. Token verification per route

### Options

| Option | How | Network per request | Checks `iss`/`aud`? | Notes |
|---|---|---|---|---|
| A. `supabase.auth.getClaims(jwt)` | supabase-js | none after the JWKS is cached | **No** (see below) | Falls back to `getUser()` for `HS*` tokens or a missing `kid` |
| B. `jose` `jwtVerify` with `createRemoteJWKSet` | small, zero-dependency library, shown in Supabase's JWT guide | none after the JWKS is cached | Yes, with `issuer`, `audience`, `algorithms: ['ES256']` | Same verification as A, explicit claims |
| C. `getUser(jwt)` / `GET /auth/v1/user` | Auth server round trip | one Auth request | n/a (the server decides) | Catches signed-out sessions; rate-limited per IP (below) |

What I checked in `@supabase/auth-js` 2.120.0 (the installed package, `dist/main/GoTrueClient.js`, `getClaims`): it checks `exp` and the signature. It does **not** check `iss`, `aud` or `role`. For `alg` `HS*`, a missing `kid`, or no WebCrypto, it calls `getUser(token)` instead. That fallback matters. Supabase's rate-limit table lists `/auth/v1/user` under "Sign-ups and sign-ins … IP Address … 30 requests per 5 minutes". In the Auth server's source only `PUT /user` has a limiter, not `GET` (Ward, `knowledge/security-expert/docs/supabase-auth-server-facts.md` §3); whether the hosted service limits `GET` anyway is **to verify on a live project** (SEC-01). If it does, our Functions call from Netlify's IPs, so a stream of forged `HS256` tokens could make us use up that bucket and lock the lead out of Approve. IP forwarding would fix the bucket, but it "must use a secret API key", which we never have.

### Decision

- **Every route (`standard`):** reject before any crypto unless the header has `alg === "ES256"` and a `kid`. Then verify with **B** (or A plus explicit claim checks, if the supabase-auth-engineer prefers supabase-js; the result must be the same): signature against `https://<ref>.supabase.co/auth/v1/.well-known/jwks.json`, `exp`, `iss === "https://<ref>.supabase.co/auth/v1"`, `aud` includes `"authenticated"`, `role === "authenticated"`, `is_anonymous !== true`, and `sub` and `session_id` are UUIDs. Then read the profile (§4). This confirms plan §3.1, with the explicit `alg` pin added.
- `aud`: Supabase's claims reference lists `aud` values `"authenticated"` or `"anon"` (<https://supabase.com/docs/guides/auth/jwt-fields>). The JWT guide itself doesn't mention `aud`. Whether a real access token's `aud` is a string or an array is **to verify**, so the check accepts both forms.
- **Approve (`approve`):** all of the above, **plus** the re-auth window and, if MFA is on, `aal2` (§6), **plus C**. Supabase says `getUser` "performs a network request to the Supabase Auth server, so the returned value is authentic". The Auth error code `session_not_found` means "the user has signed out, or the session entry in the database was deleted".
  - **Read from the Auth server's source** (Ward, server facts §2): `GET /user` answers 403 `session_not_found` when the token's session no longer exists, and Supabase removes signed-out sessions "from the database entirely". So a token from a signed-out session is refused at Approve right away.
  - **But the server checks the session only when the token has a `session_id` that isn't the nil UUID.** So the Approve gate refuses a token without a real `session_id` before calling the Auth server (the `standard` UUID check above already requires one).
  - The hosted service may run a different version: still **to verify on a live project** (AUTH-APR-01, live check 1). If it differs, the re-auth rule (§6) still limits the window.
  - Approve's order and status codes are Ward's ([`docs/security/console-rules.md`](../security/console-rules.md) §1): an Auth 4xx gives `401 invalid_token`; a 429, 5xx or no answer gives `503 auth_unavailable`. Approve is rare, so C's rate limit doesn't matter there.
- JWKS caching: no longer than Supabase's own cache window ("cached by the Supabase Edge for 10 minutes … do not cache this data for longer in your application"). jose's in-memory cache per warm Function instance fits exactly. Checked in the installed `jose` 6.3.1 (`dist/webapi/jwks/remote.js`, 2026-12-14): `createRemoteJWKSet` defaults to `cacheMaxAge` 600000 ms (10 min), `cooldownDuration` 30000 ms and a 5000 ms fetch timeout. An unknown `kid` triggers a refetch only when the cached set is older than the cooldown, so forged `kid` values cause at most one JWKS refetch per 30 s per warm instance. Keep both defaults; don't pass larger values.
- Signing keys: the lead turns on an **asymmetric ES256** signing key (Supabase: "We recommend using the P-256 elliptic curve"). Until then the JWKS is empty ("this endpoint does not return any keys if you are not using asymmetric JWT signing keys"), and our guard rejects every token. That is fail closed, by design.

Route table (doc 04 owns the route details; Otto writes them in T7):

| Route | Guard | Extra |
|---|---|---|
| `GET /api/agents` | `standard`, `super_admin` | The Agents page renders nothing until this succeeds |
| `POST /api/chat` | `standard`, `super_admin` | Checked once at stream start; the stream lasts at most 60 s |
| `POST /api/jobs` | `standard`, `super_admin` | Writes `JobIdentity` (§8) |
| `GET /api/jobs/{id}` | `standard`, `super_admin` | |
| `/api/agent-run` (background) | **job MAC only** (§8) | Never accepts a bearer token as authority; never callable for Approve |
| `GET /api/proposals/{id}`, `POST …/reject` | `standard`, `super_admin` | |
| `POST /api/proposals/{id}/approve` | **`approve`** with `{ deployContext }`, `super_admin` | No `x-job-mac`, production context ([D-003](../decisions.md)) and `CONSOLE_COMMITS_ENABLED` run **first**, before any token work (§2, Ward's D6). After the token and role: diff-hash binding and the ETag claim (Ward, console rules §1), credit budget ([D-004](../decisions.md)) |

## 6. Token lifetime, logout and re-auth

**JWT expiry: propose 900 s (15 min) instead of the default 3600 s.** Supabase: "Most applications should use the default expiration time of 1 hour", but also "There is no way to revoke a user's access token jwt until it expires. It is recommended to set a shorter expiry on the jwt for this reason", and "We do not recommend going below 5 minutes". The console holds the power to commit to `main`, so the shorter window is worth the extra refreshes. supabase-js refreshes for us ("its `autoRefreshToken` option defaults to `true`"). The token endpoint allows 150 requests per 5 minutes per IP, far above one refresh every ~15 minutes. Ward confirms the value.

**Sign out (decided; answers Wren's open question 6 in `docs/design/ux/auth-flows.md`):**
- **Sign out** calls `signOut({ scope: 'local' })`: this device only. The reference calls `local` "usually what apps want on a 'Sign out' button". **Sign out everywhere** calls `signOut({ scope: 'global' })`. Always pass the scope, because the default is `global`.
- If **Sign out everywhere** fails (offline or server error), the person stays signed in and sees the error. Don't fall back to `local` there: the reference says "With the default `global` scope, `signOut()` while offline returns an error and keeps the user signed in", and a silent fallback would claim the other devices were signed out when they weren't. (A failed **Sign out** with `local` has nothing to fall back to.)
- `others` ("Sign out of all other sessions, keep the current one") is used only after an **in-app** password change (below). The `/auth/confirm` page uses `local` and `global` instead (below and §7). Source: <https://supabase.com/docs/reference/javascript/auth-signout>.
- After either one, the access token is still cryptographically valid until `exp`. With 15-minute tokens that means: `standard` routes (list agents, chat, enqueue a job, read proposals) still accept a **stolen** copy for at most 15 minutes. **Approve refuses it at once** (`session_not_found`, read from the Auth server's source, §5; live check AUTH-APR-01 still to run). A job that already started finishes (≤ ~10 min, D-004) and can only produce a proposal, which still needs Approve.
- **After a password change, the other sessions end (decided; Wren's §4.5 question).** Supabase says a session terminates "depending on configuration" when "The user changes their password", so we don't rely on it. After `updateUser({ password })` succeeds, `src/auth/` signs out in one of two ways, matching the two Done states in Wren's [`auth-flows.md`](../design/ux/auth-flows.md) §4.5 (Ward's D7):
  - **In the app (reset by emailed code, or the Account sheet; no route):** `signOut({ scope: 'others' })`. This device keeps its session, so the person isn't asked to sign in again (copy key `auth.recovery.done`).
  - **By the reset link (`/auth/confirm?type=recovery`):** `signOut({ scope: 'global' })`, then "Password changed. Sign in with your new password." (copy key `auth.recovery.doneLink`). The link opens in whatever browser the mail app picked, sometimes on a device that isn't the person's, and on Free a session left there never times out (below), so it would be a standing refresh token. A fresh sign-in also gives a `password` `amr` entry for Approve. Residual risk: an abandoned recovery form leaves a `recovery` session in that browser; `recovery` never counts for Approve's re-auth (console rules §1.1).
  - **Confirm-signup link (`/auth/confirm?type=email`):** `signOut({ scope: 'local' })` right after `verifyOtp` succeeds, for the same reason. The page already says "sign in", so the copy is unchanged (Wren's §4.3).

  OWASP: "After successful recovery, invalidate existing sessions" and "Notify the user". So the lead also turns on the **Password changed** and **Sign-in method linked** security notification emails ("Supabase Auth sends a security notification only when that notification is turned on for the project"). Access tokens already issued elsewhere still work until `exp` (≤ 15 min), as with any sign-out. Sources: <https://supabase.com/docs/guides/auth/sessions>, <https://supabase.com/docs/guides/auth/auth-email-templates>, <https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html>.
- **Minimum password length: 15 (my proposal; Wren's open question 1; lead decision L5, §15).** Supabase: "Set a large minimum password length. Anything less than 8 characters is not recommended." OWASP, citing NIST SP 800-63B: "If MFA is not enabled passwords shorter than 15 characters are considered to be weak". Public accounts have no MFA, and the `super_admin` account may not either, so 15. No composition rules; paste and password managers stay allowed (Wren, WCAG 3.3.8). Supabase's leaked-password check "is available on the Pro Plan and above", so not on Free. Sources: <https://supabase.com/docs/guides/auth/password-security>, <https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html>.
- Session time-box, inactivity timeout and single-session are "only available on Pro Plans and up". So on Free, sessions last until sign-out, and the short JWT plus the Approve check are our controls.
- Considered and **not** proposed for now: checking `auth.sessions` on every request through a `security definer` RPC. It would close the 15-minute window for `standard` routes, but it adds a privileged function on the `auth` schema. Supabase also notes that rows can outlive time-boxed sessions. Revisit only if Ward asks for it.

**Re-auth at Approve: decided by Ward** in [`docs/security/console-rules.md`](../security/console-rules.md) §1.1. In short: the latest `amr[].timestamp` among the sign-in methods `password`, `oauth` and the MFA methods must be at most `REAUTH_WINDOW_S = 600` s old (and at most `SKEW_S = 30` s in the future), else `401 reauth_required`. Recovery, OTP, magic-link and refresh entries never count. The rule, the constants and the method list live there, not here; the contract's `reauth_required` and `VerifiedCaller.lastSignInAt` fit it.
- Supabase documents `amr` as `[{"method": "password", "timestamp": 1640991600}]`. **A refresh doesn't change the `amr` timestamps**: in the Auth server's source they come from `mfa_amr_claims.updated_at`, which only a sign-in or an MFA verification writes (Ward, server facts §1). Live check AUTH-APR-04 (live check 3) is still to run.
- **Not `reauthenticate()`** (an overrule of plan §3.6's alternative; Ward agrees). Supabase documents it only as "used together with `updateUser()` when a user's password needs to be updated". It considers a user "recently signed in if the session was created in the last 24 hours", which is far too loose for Approve. It also sends an emailed nonce, so Approve would depend on SMTP.
- Ward also owns the diff-hash binding (console rules §1.3).

**MFA for `super_admin`: a lead decision (§15).** TOTP "is free to use and is enabled on all Supabase projects by default". If the lead turns it on, Approve requires `aal === "aal2"`, else `401 mfa_required` (console rules §1.2). Ward recommends it before `CONSOLE_COMMITS_ENABLED` is first set; without it, TH-03 (lead's mailbox or Google account compromised) is **High** in [`threat-model.md`](../security/threat-model.md).

## 7. Browser client, redirects and email links

- **PKCE is not the default.** The installed `@supabase/auth-js` 2.120.0 has `flowType: 'implicit'` in `DEFAULT_OPTIONS`, and Supabase's Google guide says `createClient` from supabase-js "defaults to the implicit flow and stores the session in `localStorage`". So `src/auth/` sets `flowType: 'pkce'` explicitly. A PKCE code "has a validity of 5 minutes and can only be exchanged for an access token once", and "the code exchange must be initiated on the same browser and device where the flow was started".
- **Loading the client:** `src/auth/` is loaded only by a dynamic `import()` when someone opens sign-in, the Account sheet or the console, and the service worker **never precaches** it. Penny measured (rolldown, minified, gzip): `@supabase/auth-js` alone ≈ 23 kB, full `@supabase/supabase-js` ≈ 56 kB, against the forecast app's 60 kB budget (`knowledge/netlify-engineer/examples/04-headers-and-csp`). Auth-only is the cheaper pick, since Functions read the profile with a plain `fetch` (§4) and the browser needs no Data API client. The supabase-auth-engineer chooses; both passed the CSP test.
- **Forms are handled in JavaScript:** each sign-in, sign-up, code and new-password form calls `preventDefault()` and the Supabase method; none posts to a URL. `form-action 'self'` stays as a backstop.
- Client options: `persistSession: true` (localStorage, the default), `autoRefreshToken: true`, `detectSessionInUrl: false`, `flowType: 'pkce'` (`AUTH_CLIENT_OPTIONS` in `src/auth/client.ts`). **`detectSessionInUrl: false` (decided 2026-12-15, the orchestrator, on Juno's build; stricter than the first draft's `true`):** with `true`, auth-js would exchange a `?code=` on **any** page that loads the client. Now only `/auth/callback` turns a code into a session, with an explicit `exchangeCodeForSession(code)`, so it can tell the "wrong app or browser" case apart and strip the code itself. Tokens in `localStorage` can be read by any script on our origin, so the strict CSP (`script-src 'self'`, no third-party scripts) and `textContent`-only rendering are now **the** defence for the console's keys to the kingdom (Ward, T6).
- **Google:** `signInWithOAuth({ provider: 'google', options: { redirectTo: '<production-origin>/auth/callback' } })`. This is a top-level navigation (origin → Supabase → Google → Supabase → origin), so it is not governed by `connect-src`. The Google client secret lives only in the Supabase dashboard. **Google sign-in inside an iPhone Home Screen app is unconfirmed** until Tess's device pass (Pip's matrix, `knowledge/mobile-pwa-expert/docs/auth-in-installed-pwas.md` §8). Email and password is the guaranteed path there.
- **Why email links can't rely on PKCE:** the code verifier is stored where the flow started. In auth-js 2.120.0 a `?code=` that arrives where no verifier is stored is **silently ignored**: no error, no session, and the code stays in the URL (Pip, tested). An iPhone Home Screen app is a separate context from Safari, and email links open in Safari or the mail app. So a sign-up started in the app can't be finished by tapping a PKCE link.
- **Email design: code first** (Pip's recommendation, adopted). Edit the Confirm signup and Reset password templates in the Supabase dashboard:
  - **Primary path: a one-time code** (`{{ .Token }}`; 6 digits expected, length and format to verify in the dashboard, below). The app the person is using calls `verifyOtp({ email, token, type })`. That is a `POST` that needs no verifier and no particular browser, and it signs them in right there. For a reset, it is followed by `updateUser({ password })`.
  - **Fallback: a link to our own origin**, `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=…` (the token-hash form Supabase documents for PKCE). The static `/auth/confirm` page **only verifies**, behind a button tap, with `verifyOtp({ token_hash, type })`. For `email` it then signs out locally and says "Open Beach Day and sign in". For `recovery` it offers a set-new-password form and then signs out globally (route table below, §6). It never promises that the installed app is signed in, and it never leaves a session behind on purpose.
  - Supabase warns that mail scanners can use up the default `{{ .ConfirmationURL }}` link. It lists an OTP or a button on your own page as the fix (<https://supabase.com/docs/guides/auth/auth-email-templates>). Real scanner behaviour is **to verify**.
  - The "wrong app or browser" state (a `?code=` with no session) is Wren's screen. The app strips `code` from the URL with `history.replaceState`.
  - **`/auth/confirm` strips `token_hash` (and `type`) from the URL with `history.replaceState` right after it reads them**, whether `verifyOtp` succeeds or fails, so the hash isn't left in history or the address bar (Wren's §4.3, AC-A10; Ward's TH-20).
  - **To verify in the dashboard (Wren's verify list):** the email code's length and format (digits only? decides `inputmode="numeric"`), and how long the code and the link stay valid. The lead records both during setup (§14 step 6).
  - **To verify on a live project:** whether `PASSWORD_RECOVERY` fires after `verifyOtp({ type: 'recovery' })` (the design doesn't rely on it: `/auth/confirm` shows the form after `verifyOtp` succeeds), and whether verifying a recovery `token_hash` signs the person in on the device that opened the link. The set-new-password form needs a session there, because `updateUser` acts on the signed-in user.
- **Canonical auth routes (decided 2026-12-14; every team doc and example uses these two and no others):**

  | Route | Serves | Reached from | What the page does |
  |---|---|---|---|
  | `/auth/callback` | **OAuth/PKCE return only** (Continue with Google) | `signInWithOAuth({ options: { redirectTo: '<origin>/auth/callback' } })` → Supabase → `?code=…` | the page calls `exchangeCodeForSession(code)` itself (no `detectSessionInUrl`, above), strips `code` with `history.replaceState` and returns to a same-origin `next`. A `?code=` with no stored verifier shows Wren's "wrong app or browser" state |
  | `/auth/confirm` | **Every email link:** sign-up confirmation (`type=email`) and the password-recovery landing (`type=recovery`) | The fallback link in the two email templates: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email` or `&type=recovery` (the form in Supabase's password guide) | Verify-only, behind a button tap: `verifyOtp({ token_hash, type })`, and it strips `token_hash` with `history.replaceState` whether that succeeds or fails. **`type=email`:** right after `verifyOtp` succeeds, `signOut({ scope: 'local' })`, then "Open Beach Day and sign in". **`type=recovery`:** the session is kept only for the set-new-password form; after `updateUser({ password })` succeeds, `signOut({ scope: 'global' })`, then "Password changed. Sign in with your new password." (Ward's D7, §6) |

  The **primary** path for both emails is the emailed code typed into the screen the person is already on (no route at all). That in-app path is unchanged: after a reset by code it calls `signOut({ scope: 'others' })` and the device stays signed in (§6). `emailRedirectTo` and `resetPasswordForEmail(…, { redirectTo })` are set to `<origin>/auth/confirm`, so Supabase's allow-list check sees an allowed URL even though our templates build the link from `{{ .SiteURL }}`. There is no `/auth/reset` and no `/auth/new-password`.
- **Where the two pages come from (Ward's D5):** one Vite entry, **`auth/index.html`** at the repo root (like `console/index.html`), built to `dist/auth/index.html`. Its logic lives in `src/auth/**`. Both routes are served by the one `/auth/*` → `/auth/index.html` 200 rewrite (doc 03 §5), which keeps the query. **No file lives in `public/auth/`**: anything there would be served under `/auth/` and receive `?code=` or `token_hash`. The console allow-list keeps `public/auth/**` denied and adds root `auth/**` to DENY explicitly (Ward, console rules §3), so a later ALLOW change can't open the landing page.
- **Entry-reachable code is deny-listed (Ward's review F-01, High, decided 2026-12-15):** every JS/TS module that the `/auth/` or `/console/` entry can reach through its imports is on the console allow-list's DENY list (`src/auth/**`, `src/ui/auth/**`, `src/console/**`, `console/**`, `auth/**`, and anything they import). Those pages hold the lead's tokens and handle `?code=`/`token_hash`, so agent-editable code must never run there. JSON copy and CSS they load stay editable. For `/auth/` this covers `src/auth/**` and `src/ui/auth/**` (the landing logic in `src/ui/auth/landing.ts`). A new import from these entries into an allowed module is a security change: move the module under a denied path or copy it there, and update `_lib/allowlist.ts` with Ward ([console rules](../security/console-rules.md) §3).
- **Redirect allow-list (Supabase → Authentication → URL Configuration); rules are Ward's, [console rules §9](../security/console-rules.md):**
  - Site URL = `<production-origin>`.
  - Redirect URLs = **exactly** `<production-origin>/auth/callback` and `<production-origin>/auth/confirm`. Nothing else in the production project.
  - **No wildcard of any kind and no Deploy Preview entry** (confirms plan §3.8). Supabase's own advice is "we recommend setting the exact redirect URL path for your site URL in production". Previews can't Approve anyway (D-003). Juno's `lint-allowlist.ts` checks the exported list (AUTH-RED-04).
  - Localhost entries only in a **separate development project**, or removed before launch (Ward).
  - **Verified: a `**` host pattern is an open redirect to any host.** Supabase matches each entry as a glob against the whole redirect URL, and `**` crosses `.` and `/`. Ward reproduced the server's check with the real matching library (`gobwas/glob` v0.2.3): with `https://**--beach-day.netlify.app/**` allowed, `https://evil.example/x--beach-day.netlify.app/` is accepted, so the `?code=` (or, in the implicit flow, the tokens) would go to `evil.example`. A single `*` stays inside one host label but still admits every branch-deploy host. Source: server facts §4 (`internal/utilities/request.go`, `IsRedirectURLValid`); live check SEC-02.
  - **Supabase also accepts any path on the Site URL's own host**, whatever the exact entries say (same source). So the exact entries only constrain other hosts, and every page on our origin must be safe to land on with a `?code=`: no page redirects to a URL taken from input, `next` is same-origin only (below), and `/auth/*` sends `no-referrer` (below).
- **`next` / return-to parameters in our own pages:** same-origin paths only (`/console/…`, `/`). Parse them with `new URL(next, location.origin)` and require `url.origin === location.origin`. Example 03 in T2 covers this.
- **Service worker:** never cache `*.supabase.co`, `/api/*` or `/auth/callback?code=…` / `/auth/confirm?token_hash=…`. Pip owns `public/sw.js`.
- **Headers for `/auth/*`:** `Cache-Control: no-store` and `Referrer-Policy: no-referrer`, so a `code` or `token_hash` in the URL is never cached or sent on as a referrer. Penny implements this (doc 03 §5).

## 8. Background job identity

A background Function can outlive the access token, and Netlify retries it "after 1 min, then after 2 min more" (doc 03 §4). So it never relies on the token.

1. `POST /api/jobs` runs the full `standard` guard and requires `super_admin`. It writes `jobs/{id}` (strong consistency, `onlyIfNew`) with a `JobIdentity`: `{ jobId, userId, role: "super_admin", verifiedAt }` and `mac = HMAC-SHA256(JOB_HMAC_KEY, canonical JSON of those four fields)`. It then invokes `/api/agent-run` with the job id and the same MAC in a header.
2. `/api/agent-run` recomputes the MAC from the stored record with `timingSafeEqual`, checks the header MAC too, and refuses if `now − verifiedAt > 300 s`. That window covers the two retries. It then claims the job with an ETag-conditional write (doc 04 §3.2).
3. The run is capped at about 10 minutes (D-004). So the identity behind a running job can be **up to about 15 minutes stale**: a `super_admin` who is demoted or signs out mid-job doesn't stop that job. That is acceptable because a job can only produce a proposal, and Approve re-checks everything (§5, §6).
4. A job MAC is **never** accepted as authority anywhere else, and especially not at Approve.

`JOB_HMAC_KEY`: at least 32 random bytes, secret, rotated like the other secrets (secrets-management skill). Rotating it fails jobs queued in the last 5 minutes. That is harmless.

## 9. Rate limits

- **Netlify (2 code-based rules on Free, [D-004](../decisions.md)):** `/api/session` no longer exists, so its rule is free.
  - Rule 1 on `chat.mts` (`/api/chat`): a Claude stream starts before any exact cap can stop it.
  - Rule 2 on `proposals.mts` (`/api/proposals/*`, including Approve: Auth-server calls, GitHub writes and 15-credit deploys).
  - `jobs.mts` has **none**: it serves the 2–3 s poll (`GET /api/jobs/{id}`), and enqueue is capped by Blobs counters (≤ 2 running, ≤ 10 a day). A rule lives in one Function's config, so it can't span `chat.mts` and `jobs.mts`.
  - `agents.mts` has none either (a third rule isn't allowed). Every other limit is an app-level Blobs counter.
  - Agreed in doc 04 §5.5 (option B); Penny confirms.
- **Supabase Auth limits replace our login lockout:**
  - Sign-ups and sign-ins: 30 per 5 minutes per IP.
  - Token endpoint (password, refresh and PKCE grants): 150 per 5 minutes per IP.
  - Verify: 30 per 5 minutes per IP.
  - MFA challenge/verify: 15 per minute.
  - Emails: "2 emails per hour with the built-in email provider", configurable only with custom SMTP.
- Signing up itself never touches a Function, so it costs no Netlify credits. **But a signed-up stranger holds a validly signed token** and can call `/api/*`: each call costs an invocation and a Data API read before the 403 (Ward's TH-19, Medium). Controls: the two per-IP rules above, Blobs counters per `sub`, and a deny-only role cache of at most 60 s per warm instance ([console rules §2](../security/console-rules.md)). Whether to turn sign-up off is lead decision L4 (§13, §15).

## 10. Environment variables and secret rules

All set in the Netlify UI, not `netlify.toml` (Netlify: "Environment variables declared in a Netlify configuration file (`netlify.toml`) are not available to serverless functions"). On Free every variable reaches builds **and** Functions ([D-004](../decisions.md)). That is exactly what lets the public pair serve both.

| Name | Public? | Used by | Rule |
|---|---|---|---|
| `VITE_SUPABASE_URL` | **public by design** | browser bundle and Functions | `https://<project-ref>.supabase.co`. One source of truth. After a plan upgrade, scope it to Builds **and** Functions |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | **public by design** | browser bundle and Functions | Must start with `sb_publishable_` ("Safe to expose online … it only reaches what Row Level Security allows"). Functions fail closed (`500 misconfigured`) if it is missing or doesn't, which catches a pasted legacy `anon`/`service_role` JWT or a secret key |
| `JOB_HMAC_KEY` | secret | `/api/jobs`, `/api/agent-run` | New. §8 |
| `GITHUB_READ_TOKEN` | secret | agent-run read tools | New. A fine-grained PAT with Contents **Read** only, so a prompt-injected job can't write. Rules in `docs/security/console-rules.md` (Ward, T6) |
| `CONSOLE_COMMITS_ENABLED` | not secret | approve | New in doc 03 (already in Penny's notes). Approve commits only when it is `"true"`: a kill switch |
| `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET` | — | — | **Removed** |
| `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET` | — | — | **Forbidden names.** Every Function fails closed (500 `misconfigured`) if any is set, the same pattern as the `ANTHROPIC_BASE_URL` guard ([D-006](../decisions.md)). `SUPABASE_JWT_SECRET` is the legacy shared signing secret: anyone holding it can mint tokens |
| *any* variable | — | — | **Forbidden values**, whatever the name: a value containing `sb_secret_` anywhere, or a JWT whose payload has `"role":"service_role"` (the legacy key). The guard checks values as well as names, because a secret pasted under an innocent name bypasses RLS just the same (Penny's `knowledge/netlify-engineer/examples/02-function-guards`) |

Supabase: secret keys "bypass Row Level Security" and "A project doesn't need any secret keys if nothing uses them". So the lead deletes them, and disables the legacy `anon` and `service_role` keys (§14).

The `dist/` scan (Ward and Penny) must **fail** on `sb_secret_`, on any JWT whose payload has `"role":"service_role"`, and on the `JOB_HMAC_KEY` and `GITHUB_READ_TOKEN` values. It must **pass** `sb_publishable_…` and the project URL, which are meant to be in the bundle.

## 11. CSP

`connect-src` adds exactly `https://<project-ref>.supabase.co` (Auth, the Data API if the browser ever reads its own profile, and the JWKS). Nothing for Google: OAuth is a top-level navigation, and the Google button is our own HTML with a self-hosted logo, following Google's branding guidelines (Wren). No CAPTCHA script (§13). Penny's browser test confirmed this is the only addition (doc 03 §5).
- **No Google avatar.** `img-src 'self' data:` would block a Google profile picture (`user_metadata.avatar_url`; that it is a `googleusercontent.com` host is **to verify**). The UI shows the email only, so the CSP doesn't widen and no third-party image request leaks who is signed in.

## 12. Availability: paused or unavailable Supabase

- Supabase: "We may pause applications on the Free Plan that exhibit low activity in a 7-day period"; "You can restore paused projects from the Supabase dashboard"; and "users have a 1-year window to restore the project". What exactly counts as activity is **to verify**.
- **Console fails closed.** If the JWKS, the Data API or the Auth server can't be reached, the guard returns `503 auth_unavailable`. There is no fallback password and no "allow if Supabase is down". The console shows "Sign-in unavailable".
- **The public app is unaffected.** The forecast path never awaits Supabase. `src/auth/` is loaded with a dynamic `import()` only when the user opens account or console UI. A failing Supabase call shows the signed-out state, never a broken forecast.
- **Fallback for the lead:** restore the project in the Supabase dashboard (one click), then sign in. No keep-alive cron: it would spend Netlify compute, and it hides the problem instead of fixing it. If pauses become a nuisance, the fix is a paid Supabase plan ("Upgrade to Pro to guarantee that we won't pause your project for inactivity"). That would be a new decision.
- Free-plan quotas that bound sign-up abuse: Database Size "500 MB per project", Monthly Active Users "50,000 MAU".

## 13. Account linking and sign-up abuse

- **Linking:** "Supabase Auth automatically links identities with the same email address to a single user." To prevent pre-account takeover, "when Auth can link a new identity to an existing user, it removes any other unconfirmed identities linked to that user". So Google and password sign-in with the same email become one `auth.users` row, with one `profiles` row and one role.
  - Keep **"Confirm email" on**. Without it, someone could register the lead's email with a password before the lead does.
  - Consequence: the lead's Google account is now part of the `super_admin` perimeter. Use 2-Step Verification there too.
- **Sign-up abuse:** Supabase's per-IP limits, email confirmation and the custom SMTP send limit apply. A new user gets role `user`, which can do nothing in the console. But every signed-up account can send validly signed tokens to `/api/*`, and each refused request still costs Netlify compute against the D-004 cap that pauses every site (TH-19, §9).
- **Open sign-up: lead decision L4 (§15).** If no user-facing feature needs accounts yet, Ward recommends turning off **"Allow new users to sign up"** (Supabase: "If this config is disabled, only existing users can sign in", <https://supabase.com/docs/guides/auth/general-configuration>). The lead's own account must exist first. While it is off, the app shouldn't offer Create account (Wren designs that state).
- **The "sign-up closed" flag (Ward's D9):**
  - **The real control is the Supabase dashboard setting** "Allow new users to sign up". It is enforced by the Auth server.
  - The app's flag is **UX only**: it decides whether the app shows Create account. It is a committed constant in `src/auth/` owned by the supabase-auth-engineer (Juno), for example `src/auth/config.ts` `SIGN_UP_OPEN`, and it changes only through git. `src/auth/**` is deny-listed, so no agent can flip it through the console.
  - It is **not** a `VITE_*` variable: the build and the `dist/` scan allow only the public Supabase pair (doc 03 §7, console rules §6), and widening that list would need Ward's review. Penny owns nothing here.
  - The flag and the dashboard setting must match. The lead checks both in the setup record (§14 step 6) and Ward's SEC-18 checklist checks them before commits are enabled.
- **CAPTCHA:** Supabase supports hCaptcha and Cloudflare Turnstile. Both add a third-party script and CSP entries, against our "no third-party scripts" rule (supply-chain-security). **Proposal:** off at launch, and a separate decision if abuse shows up.

## 14. Setup the lead does outside the code

Each step is in a dashboard, not in git. Nothing here needs an agent to see a secret.

1. **Create the Supabase project** (Free). Pick the region nearest the Netlify Functions region (to verify both).
2. **JWT signing keys** (Project Settings → JWT signing keys): make an **ES256** key the current key. Then confirm that `https://<ref>.supabase.co/auth/v1/.well-known/jwks.json` lists it.
3. **Sessions:** set JWT expiry to 900 s (§6; Ward confirmed it in console rules §1.4).
4. **URL configuration:**
   - Site URL = the production origin.
   - Redirect URLs = exactly `<production-origin>/auth/callback` and `<production-origin>/auth/confirm`, full URLs, nothing else.
   - **Never** a wildcard (`*` or `**`) and never a Deploy Preview or branch URL: a `**` host pattern lets Supabase send sign-ins to any website (§7, verified by Ward).
   - Localhost only in a separate development project.
   - Export the list and run Juno's `lint-allowlist.ts` on it (AUTH-RED-04).
5. **Google:**
   - In Google Cloud → Google Auth Platform → Clients, create a Web client.
   - Authorized JavaScript origins = production origin (localhost only on a separate development client, matching step 4).
   - Authorized redirect URI = `https://<ref>.supabase.co/auth/v1/callback`, copied from the Supabase Google provider page.
   - Scopes: `openid`, `userinfo.email` and `userinfo.profile` only.
   - Consent screen: app name, privacy policy link, and optionally brand verification ("may take a few business days").
   - Paste the client ID and secret into Supabase → Authentication → Providers → Google.
6. **Email:**
   - Keep "Confirm email" on.
   - Configure **custom SMTP** (a provider the lead picks; plan §5 Q5), then raise the email rate limit above 2 per hour.
   - **Paste the two templates** (Authentication → Email Templates). They are code-first (§7): the `{{ .Token }}` code comes first, and the link goes to our verify-only `/auth/confirm` page, not `{{ .ConfirmationURL }}`. Wording is Wren's (`docs/design/ux/auth-flows.md` §6), adapted to the code; plain text, no images of text, no safety wording. Variables: <https://supabase.com/docs/guides/auth/auth-email-templates>.
     - *Confirm signup.* Subject: `Confirm your email for Beach Day`. Body: `Your Beach Day code for {{ .Email }} is {{ .Token }}. Type it on the screen where you created your account.` / `Or open this link to confirm, then sign in: {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email` / `If you didn't ask, you can ignore this email.`
     - *Reset password.* Subject: `Reset your Beach Day password`. Body: `Your code to reset your Beach Day password is {{ .Token }}. Type it on the screen where you asked for it.` / `Or open this link to set a new password: {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery` / `The code and link work once. If you didn't ask, you can ignore this email; your password hasn't changed.`
   - **Check and write down** (in the setup record for Tess and Wren): the email code's length and format (digits only?), and how long the code and the link stay valid (§7). Wren's code field depends on it.
   - **Check on a test account:** after a reset link's `verifyOtp`, whether `PASSWORD_RECOVERY` fires and whether that device is now signed in (§7). Then check the two sign-outs (§6, Ward's D7): after a confirm-signup link, `/auth/confirm` leaves no session in that browser; after a reset by link, every other device is signed out (`global`), while a reset by code in the app keeps that device signed in (`others`).
   - Turn on the **Password changed** and **Sign-in method linked** security notifications (§6).
   - **Passwords** (Authentication → Providers → Email, or the password settings page; exact place **to verify**): minimum length as the lead decides (**15** proposed, §15), no character-type requirements (§6).
   - **"Allow new users to sign up":** on or off as the lead decides (L4, §13, §15). This setting is the control. Write down its value and check that Juno's `SIGN_UP_OPEN` constant in `src/auth/` matches it (§13, Ward's D9 and SEC-18).
7. **API keys:**
   - Copy the **publishable** key into Netlify as `VITE_SUPABASE_PUBLISHABLE_KEY`, and the URL as `VITE_SUPABASE_URL`.
   - Delete every secret key, then **disable the legacy `anon` and `service_role` keys** ("They stay valid until you disable them").
8. **Netlify env:**
   - Add `JOB_HMAC_KEY` (32+ random bytes), `GITHUB_READ_TOKEN` and `CONSOLE_COMMITS_ENABLED`.
   - Delete `CONSOLE_PASSWORD_HASH` and `SESSION_SECRET`.
   - Never add a Supabase secret.
9. **Run the migration** (build phase, `supabase/` by the supabase-auth-engineer): `profiles`, the trigger, RLS and the revokes.
10. **Promote your own account, once:** sign up and confirm. Then, in the Supabase SQL editor: `update public.profiles set role = 'super_admin' where id = '<your auth.users uuid>';`. Only the lead does this. No agent or Function can.
11. **MFA (if the lead decides yes, §15):** enrol a TOTP factor for your account before `CONSOLE_COMMITS_ENABLED` is first set, and tell the team to require `aal2` at Approve (§6). Also turn on 2-Step Verification on the Google account (§13).

## 15. Lead decisions, open items and "to verify"

### Decisions only the lead makes (L1 is decided; the rest stay open)

| # | Decision | Options | Why it matters (Ward's threat ids, [`threat-model.md`](../security/threat-model.md)) | Proposal / recommendation |
|---|---|---|---|---|
| L1 | Accept, reject or change D-007 | — | — | **Decided: accepted by the lead on 2026-12-14.** It did not decide L2–L9 |
| L2 | **MFA (`aal2`) for `super_admin`** | TOTP required at Approve, or accepted risk recorded with D-007 | **TH-03 is High without it:** whoever controls the lead's mailbox (password reset) or Google account controls `main` | Ward: enrol TOTP and require `aal2` before `CONSOLE_COMMITS_ENABLED` is first set ([console rules §1.2](../security/console-rules.md)) |
| L3 | **A separate origin for the console** | Console on its own origin (e.g. a second Netlify project or subdomain publishing only console, auth and types), or one origin with the risk recorded with D-007 | **TH-11 is High:** approved `src/**`, `index.html` and `public/**` code runs on the same origin as `/console/`, so it can read the lead's access **and refresh** tokens from `localStorage` and call `/api/*` as the lead | Ward recommends its own origin ([console rules §10](../security/console-rules.md)). Costs: another project's production deploys (15 credits each, git-only changes), one more Redirect URL, the console leaves the installed PWA. It changes D-001's single-site shape and D-004's credit sums, so it would need its own decision record; I can draft it if the lead wants that option |
| L4 | **Turn off "Allow new users to sign up"?** | Off until a user feature needs accounts, or open sign-up | **TH-19 (Medium):** any signed-up stranger can send validly signed tokens, and each refused `/api/*` call still spends Netlify credits against the cap that pauses every site | Ward: off if no user feature needs accounts yet (§13). Either way the dashboard setting is the control; Juno's `SIGN_UP_OPEN` constant in `src/auth/` only hides Create account and must match it (§13, Ward's D9) |
| L5 | **Minimum password length 15** | 15, or lower (Supabase: not under 8) | Without MFA, OWASP calls passwords under 15 weak | My proposal: 15 (§6) |
| L6 | CAPTCHA | off at launch, or hCaptcha/Turnstile (third-party script) | Sign-up abuse | Off; separate decision if abuse shows up (§13) |
| L7 | JWT expiry | 900 s or the default 3600 s | Replay window after sign-out (TH-09) | 900 s (§6; Ward confirmed) |
| L8 | SMTP provider | lead's pick | Required for public email (§9) | — |
| L9 | Supabase custom domain, so Google's consent screen shows our name | pay or not | UX only (Pip) | plan availability to verify |

Ward's release gate ([console rules §11](../security/console-rules.md)) needs L2 and L3 recorded, each done or accepted as a risk, before `CONSOLE_COMMITS_ENABLED` is first set to `"true"`.

This table is the **canonical numbering** (Ward's D8): sign-up is **L4**, the console origin is L3. The plan's Q-numbers map as Q2 → L2, Q3 → L4/L6, Q5 → L8; Q4 (Deploy Previews in Redirect URLs) is closed by console rules §9 (no).

### Settled since the first draft
- Approve order (Ward's D6): `requireSuperAdmin(req, "approve", { deployContext })` runs #1–#3 before `verifyAccessToken(token, "approve")` (§2).
- `/auth/confirm` sign-outs (Ward's D7): `type=email` → `local` right after `verifyOtp`; `type=recovery` → `global` after `updateUser`; the in-app code path keeps `others` (§6, §7).
- Failure codes (Ward's D1, D2): `403 not_super_admin`, `500 misconfigured`, and only contract or doc 04 codes in bodies (§2).
- The auth landing is the Vite entry `auth/index.html`; nothing in `public/auth/` (Ward's D5, §7). The sign-up flag is Juno's UX-only constant (Ward's D9, §13).
- Re-auth at Approve: decided by Ward, `REAUTH_WINDOW_S = 600` s from `amr`, password/OAuth/MFA methods only ([console rules §1.1](../security/console-rules.md); §6 above).
- `**` in a Redirect URL host: **verified** open redirect (§7). Any path on the Site URL host is accepted (§7).
- `amr` timestamps don't change on refresh, and `GET /auth/v1/user` returns `session_not_found` for a signed-out session when the token has a `session_id`: **read from the Auth server's source** (Ward, server facts §1–2). Live checks below still apply.
- jose's JWKS cache defaults: checked (§5).

### To verify
- **On a live project** (Ward's and Tess's live checks): `session_not_found` after sign-out (AUTH-APR-01); `amr` stable across refresh (AUTH-APR-04); whether the hosted service rate-limits `GET /auth/v1/user` (SEC-01; the source has no limiter on it); the redirect matching (SEC-02); the form of `aud` in a real token (§5); the hosted Auth version.
- **In the dashboard or on a test account** (Wren): the email code's length and format and the code and link lifetime; whether `PASSWORD_RECOVERY` fires after `verifyOtp`; whether a recovery `token_hash` signs the person in on that device (§7, §14).
- That the Data API rejects a token from a signed-out session (expected: **no**, it checks only the signature and `exp`, which is why Approve uses the Auth server).
- Mail-scanner prefetch of token-hash links (§7). What counts as "activity" for Free-plan pausing (§12). The Supabase and Netlify Functions regions (§14).
- Google sign-in inside an iPhone Home Screen app (§7), and Pip's device matrix.
- The Google avatar host (§11). Where the minimum-password-length setting lives in the dashboard (§14). Whether a password change ends other sessions without our `signOut({ scope: 'others' })` ("depending on configuration", §6).

## Sources

Supabase:
- JWTs (claims, JWKS, "does not return any keys if you are not using asymmetric JWT signing keys", Edge cache 10 min, `accessToken` option, the custom `Authorization` header "no longer recommended"): <https://supabase.com/docs/guides/auth/jwts>
- JWT claims reference (`aud`, `aal`, `amr`, `session_id`, `is_anonymous`): <https://supabase.com/docs/guides/auth/jwt-fields>
- JWT signing keys (ES256 recommended, "revocation is instantaneous" for Supabase products, multi-level cache): <https://supabase.com/docs/guides/auth/signing-keys>
- Sessions (refresh, 1 h default, "not … below 5 minutes", Pro-only session limits, signed-out sessions deleted): <https://supabase.com/docs/guides/auth/sessions>
- PKCE flow (5-minute single-use code, same browser and device): <https://supabase.com/docs/guides/auth/sessions/pkce-flow>
- supabase-js reference (`getClaims`, `getUser`, `getSession`, `signOut` scopes, `reauthenticate`, `verifyOtp`, `exchangeCodeForSession`): <https://supabase.com/docs/reference/javascript/auth-getclaims> · Markdown bundle: <https://supabase.com/llms/js.txt>
- `@supabase/auth-js` 2.120.0 package (`DEFAULT_OPTIONS.flowType = 'implicit'`, `getClaims` source): <https://www.npmjs.com/package/@supabase/auth-js>
- Auth error codes (`session_not_found`): <https://supabase.com/docs/guides/auth/debugging/error-codes>
- Login with Google (scopes, JS origins, callback URL, consent screen, implicit default of `createClient`): <https://supabase.com/docs/guides/auth/social-login/auth-google>
- Redirect URLs (allow-list, globs, "exact redirect URL path … in production"): <https://supabase.com/docs/guides/auth/redirect-urls>
- Password-based auth (token-hash email templates for PKCE; "The implicit flow is the default in JavaScript"): <https://supabase.com/docs/guides/auth/passwords>
- Email templates (`{{ .Token }}`, `{{ .TokenHash }}`, scanners using up links): <https://supabase.com/docs/guides/auth/auth-email-templates>
- Installed-PWA behaviour (contexts, silent `?code=` ignore, device matrix): `knowledge/mobile-pwa-expert/docs/auth-in-installed-pwas.md` (Pip, T5)
- Identities and automatic linking (unconfirmed identities removed): <https://supabase.com/docs/guides/auth/identities> · <https://supabase.com/docs/guides/auth/auth-identity-linking>
- Managing user data (profiles, trigger, `search_path = ''`, user metadata is user-editable): <https://supabase.com/docs/guides/auth/managing-user-data>
- Row Level Security (`(select auth.uid())`): <https://supabase.com/docs/guides/database/postgres/row-level-security>
- Custom access token hook: <https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook>
- Auth rate limits: <https://supabase.com/docs/guides/auth/rate-limits>
- Custom SMTP (default sender: team only, 2 per hour): <https://supabase.com/docs/guides/auth/auth-smtp>
- Password security ("Anything less than 8 characters is not recommended"; leaked-password check Pro+): <https://supabase.com/docs/guides/auth/password-security>
- `signOut` scopes `global` / `local` / `others`: <https://supabase.com/docs/reference/javascript/auth-signout>
- Securing your API (default grants, revoke then grant): <https://supabase.com/docs/guides/api/securing-your-api>
- API keys (publishable vs secret, legacy deprecation "early 2027", disable legacy keys): <https://supabase.com/docs/guides/api/api-keys>
- MFA (`aal2`): <https://supabase.com/docs/guides/auth/auth-mfa> · TOTP is free and on by default: <https://supabase.com/docs/guides/auth/auth-mfa/totp>
- CAPTCHA: <https://supabase.com/docs/guides/auth/auth-captcha>
- General configuration ("Allow new users to sign up … If this config is disabled, only existing users can sign in"; checked 2026-12-14): <https://supabase.com/docs/guides/auth/general-configuration>
- Supabase Auth server source (`GET /user` session check, `amr` from `mfa_amr_claims`, redirect glob matching), read by Ward: <https://github.com/supabase/auth> · write-up with the Go reproduction: `knowledge/security-expert/docs/supabase-auth-server-facts.md`
- Console rules (re-auth, MFA, redirects, same-origin risk, release gate) and threat model (TH-03, TH-11, TH-19): [`docs/security/console-rules.md`](../security/console-rules.md) · [`docs/security/threat-model.md`](../security/threat-model.md)
- Production checklist (Free-plan pause after low activity in 7 days): <https://supabase.com/docs/guides/deployment/going-into-prod> · Restore window: <https://supabase.com/docs/guides/platform/upgrading> · Free-plan quotas: <https://supabase.com/docs/guides/platform/billing-on-supabase>

Netlify:
- Functions env vars (`netlify.toml` variables not available to Functions): <https://docs.netlify.com/build/functions/environment-variables/>
- Env var scopes (Pro+): <https://docs.netlify.com/build/environment-variables/overview/>
- Background Functions (retries): <https://docs.netlify.com/build/functions/background-functions/>
- Rate limiting (2 rules on Free): <https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/>

Other:
- jose (`jwtVerify`, `createRemoteJWKSet`; defaults read from the installed 6.3.1 package): <https://github.com/panva/jose>
- PostgreSQL row security (TRUNCATE not subject to RLS): <https://www.postgresql.org/docs/current/ddl-rowsecurity.html>
- OWASP Authentication (15 characters without MFA, citing NIST SP 800-63B): <https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html> · Forgot Password (invalidate sessions, notify): <https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html>
- W3C Referrer Policy (last token wins): <https://www.w3.org/TR/referrer-policy/>
- Google OAuth 2.0 for web server apps (redirect URIs, consent): <https://developers.google.com/identity/protocols/oauth2/web-server>
- Google sign-in branding guidelines: <https://developers.google.com/identity/branding-guidelines>
