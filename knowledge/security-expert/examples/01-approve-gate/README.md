# Example 1: the Approve gate (re-auth, MFA option, Auth-server check, diff-hash binding)

Design: Supabase Auth, D-007 (**Proposed**, not accepted). Rules: `docs/security/console-rules.md` §1. The gate runs after the standard guard has done its work: `knowledge/security-expert/examples/02-request-guard-csrf-origin`, then Juno's (supabase-auth-engineer) `knowledge/supabase-auth-engineer/examples/02-function-guard-jwt`, which verifies the token and checks that `profiles.role` is `super_admin`. This example replaces `01-password-and-session` (the scrypt password gate, superseded by D-007).

What good looks like, in order (cheap refusals first, so most attacks cost no network call):
1. **No job MAC as authority.** A request carrying `x-job-mac` gets 403.
2. **Production context only** (D-003): `context.deploy.context === "production"`.
3. **Kill switch:** `CONSOLE_COMMITS_ENABLED` must be exactly `"true"`.
4. **`session_id`** must be a UUID and not the nil UUID. The Auth server checks the session only when one is present (`supabase/auth` `internal/api/auth.go`).
5. **Recent sign-in:** take the latest `amr[].timestamp` among `password`, `oauth`, `totp`, `mfa/phone`, `mfa/webauthn` and `passkey`. It must be ≤ 600 s old and not more than 30 s in the future. Refresh (`token_refresh`), `recovery`, `otp`, `magiclink`, `email/signup` and the legacy string form don't count. Otherwise `401 reauth_required`.
6. **MFA** (the lead's option): with `requireAal2`, `aal` must be `aal2`. A fresh TOTP step-up counts as re-auth.
7. **Auth server:** `GET /auth/v1/user` with the same token (`supabase.auth.getUser(jwt)`). A signed-out session (`session_not_found`), a deleted user (`user_not_found`), a banned user or any other 4xx gives 401. A 429, a 5xx or a network failure gives `503 auth_unavailable` (fail closed). The returned `id` must equal `sub`.
8. **Credit budget** (D-004): at least 30 credits left. An unknown estimate counts as too low.
9. **Status** `pending` only. The ETag claim to `approving` happens next, in the Function (Otto's commit example).
10. **Diff-hash binding:** SHA-256 over `["beachday-proposal-v1", id, baseSha, [[path, action, sha256(content) | null], …]]`, with files sorted by path. The review screen shows the hash and sends it back with Approve. The server **recomputes** it from the stored proposal and compares with `timingSafeEqual`. Any change after review gives `409 proposal_changed`.
11. **Re-validation:** the allow-list and content checks from example 03, again, at commit time.
12. The audit record holds the user id, session id, proposal id, diff hash and sign-in time. **Never a token.**

Run: `node --test approve-gate.test.ts` (it imports `../03-path-allowlist-and-secret-scan/allowlist.ts`, and needs no packages).

Output (2026-12-14, Node 22.23.5): `# tests 10 · # pass 10 · # fail 0`. Strict `tsc` (`--module esnext --moduleResolution bundler`) over all three security examples: exit 0.

Mutations tried on a scratch copy:
- Each of these failed a test: accepting the job MAC, any deploy context, a truthy kill switch, accepting the nil UUID, counting `token_refresh` or `recovery`, accepting future timestamps, skipping MFA, treating a 429 as 401, skipping the `id` match, any status, leaving `baseSha` out of the hash, skipping re-validation, and ignoring the `getUser` result.
- Dropping `creditsLeft === null` is an equivalent mutation (`null >= 30` is false).

**What this does not prove** (live checks for Tess, ids in `docs/security/threat-model.md`):
- That hosted Supabase returns `session_not_found` from `GET /auth/v1/user` after `signOut` (SEC-T05). The 403 is read from the source, not seen on a live project.
- That `amr` timestamps stay the same across a refresh on a live project (SEC-T06). The source reads them from `mfa_amr_claims.updated_at`, which a refresh doesn't touch.
