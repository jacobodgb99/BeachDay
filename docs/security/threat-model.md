# Threat model: Supabase Auth for the Agent Console

> **Status:** threat model for [D-007](../decisions.md#d-007-supabase-auth-replaces-the-console-password-gate), which the lead **accepted on 2026-12-14**. Accepting it did not decide L2 (MFA) or L3 (console origin), so TH-03 and TH-11 stay **High** until the lead records them (auth.md §15). Owner: security-expert (Ward). Written 2026-12-14, fix round of review T11 applied 2026-12-15. The rules that follow from it: [`console-rules.md`](console-rules.md). Design: [`architecture/auth.md`](../architecture/auth.md). Routes: [doc 04 §5.2](../04-agent-console.md). Tests: [doc 05 §1.3–1.8](../05-testing-and-accessibility.md) (`AUTH-*` ids, Tess) plus the `SEC-*` ids defined in §4 below.
>
> Facts about the Auth server's behaviour were read from its source and reproduced where possible: `knowledge/security-expert/docs/supabase-auth-server-facts.md`. Anything not yet seen on a live project is marked **to verify** and has a live check.

## 1. Scope, assets and trust boundaries

**Assets (most valuable first):**
1. The power to commit to `main`: the `super_admin` session, `GITHUB_TOKEN`, and the Approve route. A commit becomes a production deploy of the public app, and the service worker on users' phones.
2. The Netlify credit budget: 300 a month, and at 0 **every site pauses**, the public beach app included (D-004).
3. `ANTHROPIC_API_KEY` and the Claude spend; `GITHUB_READ_TOKEN`; `JOB_HMAC_KEY`.
4. The role table `public.profiles` (who is `super_admin`).
5. Ordinary users' accounts (email address, password at Supabase, Google identity).
6. Users' trust in the safety advice (never "safe to swim", D-002). Unchanged by D-007.

**Trust boundaries:**
- Browser ↔ our origin. Every input is hostile, including our own page's JavaScript if an approved change was malicious.
- Browser ↔ Supabase Auth and Google: top-level navigations.
- Function ↔ Supabase: JWKS, the Data API with the caller's token, and `GET /auth/v1/user` at Approve.
- Function ↔ GitHub and Claude.
- Agent output ↔ everything. Model text, tool output and repo files are data, never instructions.

**Out of our hands (the perimeter):**
- The lead's Supabase dashboard account (SQL editor = can promote anyone).
- The lead's Netlify account (env vars).
- The lead's Google account and mailbox (account linking and password reset).
- The SMTP provider.
- These need 2FA and are listed for the lead in auth.md §14.

## 2. Threats

Severity is for the **design as written plus the rules in `console-rules.md`** (residual), with the raw risk in brackets where it differs. Test ids: `AUTH-*` are Tess's (doc 05). `SEC-*` are defined in §4. "Live" means doc 05 §1.7 or a `SEC-*` live check on a throwaway project.

| Id | Threat (attack → impact) | Mitigation | Residual | Tests |
|---|---|---|---|---|
| TH-01 | **Credential stuffing or guessing** on the lead's password → console takeover | Supabase per-IP limits (sign-in 30/5 min, token 150/5 min). Generic errors, never revealing whether an account exists. Strong password set in the dashboard. Re-auth and Auth-server check at Approve. **MFA (`aal2`) recommended** (console rules §1.2) | Medium without MFA (per-IP limits don't stop a distributed attack, and leaked-password protection is Pro only); Low with MFA | AC-A3, AC-A4 (no enumeration); SEC-10 (MFA); SEC-18 (settings) |
| TH-02 | **Pre-account takeover via linking:** an attacker signs up with the lead's email and a password before the lead uses Google → their password reaches the lead's account | "Confirm email" stays on. Supabase "removes any other unconfirmed identities" when it links. Our profile row is keyed by `auth.users.id`, never by email | Low | SEC-17 (live), SEC-18 |
| TH-03 | **Lead's Google account or mailbox compromised** → sign-in by Google, or a password reset, then Approve | Re-auth doesn't count `recovery`. MFA (`aal2`) at Approve means mailbox or Google alone isn't enough. 2-Step Verification on the Google account (lead) | **High without MFA**, Low with it | SEC-09, SEC-10 |
| TH-04 | **OAuth redirect abuse / open redirect:** a wildcard Redirect URL or an attacker-chosen `redirectTo` sends the `?code=` or tokens to another host | Exact Redirect URLs only, no wildcard and no Deploy Preview entry. **Verified:** `https://**--<site>.netlify.app/**` matches `https://evil.example/x--<site>.netlify.app/` (server facts §4). PKCE (a stolen code is useless without the verifier). `redirectTo` comes from constants. `next` goes through `safeNext`. Supabase accepts **any path on the Site URL host**, so no page of ours may redirect to input, and `/auth/*` sends `no-referrer` | Low | AUTH-RED-01..04, AC-A10, SEC-02 (live), SEC-05 |
| TH-05 | **Role escalation in the database:** a role in `raw_user_meta_data`; a client INSERT or UPDATE of `profiles.role` (the official "update own profile" policy and grant); default grants (incl. `truncate`, which RLS doesn't cover); a `security definer` trigger without `search_path` | Trigger inserts the constant `'user'` and reads no metadata. `revoke all` then `grant select` only. One SELECT policy `(select auth.uid()) = id`. Execute revoked on the trigger function. `search_path = ''`. Only the lead promotes, in the SQL editor | Low | AUTH-RLS-01..16 (AUTH-RLS-15 must fail with the broken policy) |
| TH-06 | **Role escalation through the token:** a forged `user_metadata.role` / `app_metadata.role` claim, or trusting the JWT `role` claim (`authenticated`) | The role is read per request from `profiles` with the caller's token. Claims are never used for authorization. No custom access-token hook | Low | AUTH-API-11..15 |
| TH-07 | **Forged or confused tokens:** `alg: none`, HS256 with the public key, another project's token, `anon`/`service_role`/anonymous users; relying on `getClaims()` alone (it skips `iss`, `aud` and `role`, and calls the Auth server for HS256) | Header pinned to ES256 with a `kid` before any lookup; JWKS signature; `exp`, `iss`, `aud`, `role`, `is_anonymous`; UUID `sub` and `session_id` | Low | AUTH-API-01..10, AUTH-API-90 (canary) |
| TH-08 | **Token theft by XSS:** script on our origin reads `localStorage` (access **and refresh** token) | CSP `script-src 'self'` with no third-party script and no inline script; `connect-src` adds only the project URL; `textContent`-only rendering (model output, callback `error_description`, names); no HTML sinks | Medium (a deliberate deviation from OWASP's "don't store tokens in localStorage"; no `HttpOnly` without a server, D-001) | §1.2 "model output renders as text", CSP header test (Penny), AUTH-SCAN-*, SEC-15 |
| TH-09 | **Token replay after sign-out:** a copied access token keeps working until `exp` | 900 s JWT expiry (console rules §1.4). Approve calls the Auth server, which answers `session_not_found` (read from source). The `standard` routes accept it for ≤ 900 s: **accepted risk**, because they can only read, chat or queue a job | Low | AUTH-APR-01 (+ live check 1), AUTH-API-15, SEC-14 |
| TH-10 | **Stolen refresh token** (Free plan: sessions never time out) → fresh access tokens indefinitely | Re-auth at Approve reads `amr`, which a refresh doesn't change (read from source). "Log out everywhere" (`global`). Refresh-token reuse detection ends the session. `/auth/confirm` signs out after `verifyOtp` (`email`) or after the new password (`recovery`, `global`), so an email link opened on someone else's device leaves no session (console rules §9) | Medium for `standard` routes until sign-out (chat spend, job queue, reading proposals); Low for Approve | AUTH-APR-03, AUTH-APR-04 (+ live check 3), SEC-09 |
| TH-11 | **Approved agent code on the same origin** (`src/**`, `index.html`, `public/**`) reads the lead's session or calls `/api/*` as the lead, including Approve right after a re-auth | Narrowed allow-list (console, auth, PWA and auth pages denied). Session-key access outside `src/auth/**` rejected. Red-flag badge for storage, navigation and new hosts. Human diff review. **Recommendation: the console on its own origin** (console rules §10) | **High** until the lead decides L3: own origin, or an accepted risk recorded under L3. The old cookie design had the call half of this, but not token theft | SEC-12, SEC-13, AUTH-APR-11 |
| TH-12 | **CSRF** against `/api/*` | Credentials only from `Authorization: Bearer` (never a cookie, query or body). A cross-origin `Authorization` header forces a preflight, which we never answer (no CORS). `Sec-Fetch-Site`/`Origin` kept as defence in depth | Low | AUTH-API-19..21, SEC-06 |
| TH-13 | **Supabase paused or unreachable** → a confused guard lets requests through, or the public app breaks | Fail closed: 503 `auth_unavailable`, no fallback password. The forecast never awaits Supabase. The lead restores the project in the dashboard | Low (availability of the console only) | AUTH-API-16..18, AC-A7 |
| TH-14 | **A secret key leaks or is configured** (`sb_secret_`, legacy `service_role`, JWT secret) → RLS bypass, anyone can write `profiles` | It must never exist: the lead deletes secret keys and disables legacy keys. Every Function fails closed if one is in the env. The `dist/` scan fails on `sb_secret_` and service_role JWTs and on any unexpected `VITE_*`. The proposal content scan rejects them | Low | AUTH-ENV-01..08, AUTH-SCAN-01..09, SEC-11 |
| TH-15 | **Background jobs outliving the token / a forged job identity** | MACed `JobIdentity` (≤ 300 s, ETag claim). `agent-run` takes no bearer token. Approve refuses the job MAC. Constant-time compare (AUTH-JOB-11, reviewed in console rules §4). A stale job can only make a proposal | Low | AUTH-JOB-01..12, AUTH-APR-09 |
| TH-16 | **Approve misuse:** a Deploy Preview, a double approve, the diff swapped after review (TOCTOU), the budget run down | Production context and `CONSOLE_COMMITS_ENABLED === "true"`. ETag claim. **Diff-hash binding**. Credit check (unknown counts as low). Re-validation | Low | AUTH-APR-05..12, SEC-08, SEC-20 |
| TH-17 | **Prompt injection** makes an agent propose malicious code | Propose-only tools; read-only `GITHUB_READ_TOKEN` in jobs; allow-list at proposal and Approve; content scans; red flags; the human reviews. Unchanged in principle by D-007 | Medium (human review is the last line, see TH-11) | doc 05 §1.2, SEC-04, SEC-12, SEC-13 |
| TH-18 | **Agent-editable code runs server-side:** a Function imports runtime code from `src/**`, or the build runs `tests/**` with every env var visible | Functions import only types from `src/**` (CI check). `tests/**` moves to DENY if the build ever runs tests | Low | SEC-03 |
| TH-19 | **Abuse by ordinary signed-up users (cost):** any stranger can sign up and send validly signed tokens. Each request costs a Function invocation and a Data API read before the 403, against the D-004 credit cap that pauses every site | Negative role cache (deny-only, ≤ 60 s). Per-IP platform rules on chat and proposals. Blobs counters per `sub`. **If no user feature needs accounts yet, the lead turns off "Allow new users to sign up"** ("If this config is disabled, only existing users can sign in", <https://supabase.com/docs/guides/auth/general-configuration>). Sign-up spam is bounded by Supabase limits and custom SMTP | Medium (raw: flood cost exists even without accounts; by our arithmetic from D-004 prices, ~200 ms at 1 GB ≈ 0.0008 credits a request, so ~100 000 requests ≈ 76 credits; the duration is an assumption to measure) | SEC-07, SEC-19 |
| TH-20 | **Codes in URLs leak:** `?code=` or `token_hash` in history, caches, `Referer` or service-worker caches; mail scanners use up links | PKCE (single-use, 5 min). Code-first emails (`verifyOtp`). `/auth/*` is `no-store` and `no-referrer`. The service worker never caches auth URLs. The callback strips `code` with `history.replaceState` | Low | AUTH-SW-01..02, AC-A10 |
| TH-21 | **Dashboard or account compromise** (Supabase SQL editor, Netlify env) | MFA on the lead's Supabase, Netlify, GitHub and Google accounts. Single owner. The Netlify account is part of every secret's perimeter (D-005) | Medium, outside our code | SEC-18 (checklist) |
| TH-22 | **Tokens or codes in logs or error bodies** | Logs redact `authorization`, `apikey`, cookies and JWT-shaped strings. Error bodies carry a code only. Audit entries never hold tokens | Low | AUTH-ENV-07, AUTH-APR-13, SEC-16 |

**No blocker in the design.** The release preconditions are in [`console-rules.md` §11](console-rules.md). TH-03 and TH-11 are **High** until the lead decides on MFA and on the console's origin.

## 3. Cross-reference with doc 05 §1.8 (threat → test ids)

Tess's §1.8 table maps the brief's eight threat groups to `AUTH-*` ids. This is the same map by TH id, with the gaps closed:

| Doc 05 §1.8 group | TH ids here | Doc 05 ids | Added here (§4) |
|---|---|---|---|
| Account takeover | TH-01, TH-02, TH-03, TH-21 | AUTH-API-20, AC-A3, AC-A4, live check 4 | SEC-09, SEC-10, SEC-17, SEC-18 |
| OAuth redirect abuse, open redirect | TH-04, TH-20 | AUTH-RED-01..04, AC-A10, AUTH-SW-01..02 | SEC-02, SEC-05 |
| Role escalation | TH-05, TH-06 | AUTH-RLS-01..16, AUTH-API-11..15 | — |
| Token theft by XSS | TH-08, TH-11 | AUTH-SCAN-*, §1.2 text rendering, CSP test | SEC-12, SEC-13, SEC-15 |
| Token replay after sign-out | TH-09, TH-10 | AUTH-APR-01..04, AUTH-API-15 | SEC-09, SEC-14 |
| Supabase paused or down | TH-13 | AUTH-API-16..18, AC-A7 | — |
| Leaked or configured secret key | TH-14 | AUTH-ENV-01..08, AUTH-SCAN-01..09 | SEC-11 |
| Jobs outliving the token | TH-15 | AUTH-JOB-01..12, AUTH-APR-09 | — |
| (not in §1.8) Forged tokens, CSRF | TH-07, TH-12 | AUTH-API-01..10, 19..21, 90 | SEC-06 |
| (not in §1.8) Approve misuse | TH-16 | AUTH-APR-05..12 | SEC-08, SEC-20 |
| (not in §1.8) Prompt injection, server-side code | TH-17, TH-18 | doc 05 §1.2 | SEC-03, SEC-04, SEC-12, SEC-13 |
| (not in §1.8) Cost abuse | TH-19 | — | SEC-07, SEC-19 |
| (not in §1.8) Logs | TH-22 | AUTH-ENV-07, AUTH-APR-13 | SEC-16 |

Decisions on Tess's open items:
- **AUTH-APR-03:** the method and window are the named constants `REAUTH_WINDOW_S = 600`, `REAUTH_METHODS` and `SKEW_S = 30` (console rules §1.1). The boundary test uses `REAUTH_WINDOW_S` and `REAUTH_WINDOW_S + 1`.
- **AUTH-SCAN-06:** a legacy `anon` JWT **passes** the `dist/` scan. It isn't a secret (it is the legacy publishable key) and failing on it would be a false alarm. The risk that it is *used* is caught elsewhere: the env guard refuses a publishable key that doesn't start with `sb_publishable_` (AUTH-ENV-04), and the lead disables legacy keys (SEC-18). Example 03's test asserts the pass.
- **AUTH-JOB-11:** the requirement is in console rules §4, with a reference in `knowledge/security-expert/examples/01-approve-gate/job-mac.ts`: strict decode to 32 bytes, an equal-length check, then `timingSafeEqual`, with both MACs checked before branching and no string comparison. Ward reviews the real code in the build phase.

## 4. New test ids (`SEC-*`), for Tess to adopt into doc 05

| Id | Case | Expected | Model today |
|---|---|---|---|
| SEC-01 | **Live:** 35 `GET /auth/v1/user` calls from one IP within 5 min on a throwaway project | Record whether hosted Supabase answers 429. The source has no limiter on GET (server facts §3) | — |
| SEC-02 | **Live:** (a) production-style list, `redirect_to=https://evil.example/…` → Site URL fallback; (b) scratch list with `https://**--x.netlify.app/**` → `https://evil.example/x--x.netlify.app/` accepted (proves the rule); (c) any path on the Site URL host accepted | As stated | Go reproduction, server facts §4 |
| SEC-03 | `netlify/functions/**` imports only types from `src/**` (CI); a fixture with a runtime import fails | Pass on the repo; the fixture fails | security example 03 `check-imports.ts` |
| SEC-04 | `GITHUB_TOKEN` is referenced only in `proposals.mts`, `GITHUB_READ_TOKEN` only in `agent-run.mts`, `JOB_HMAC_KEY` only in `jobs.mts` and `agent-run.mts` (grep test) | As stated | — |
| SEC-05 | The `src/auth` client is created with `flowType: 'pkce'` (and explicit `persistSession`, `autoRefreshToken`, `detectSessionInUrl`) | Unit test reads the options | — |
| SEC-06 | On every route: `?access_token=` / `refresh_token` / `token` / `jwt` / `apikey` / `code` / `token_hash` → `400 credentials_in_url`; `OPTIONS` → `405 method_not_allowed` with no `Access-Control-Allow-*`; an `x-job-mac` header on every route except `agent-run` → `403 job_mac_not_accepted`, even with a valid bearer token. Every body is exactly `{"error": "<code>"}` | As stated | security example 02 |
| SEC-07 | Negative role cache: a `user` hammering a route makes ≤ 1 Data API read per 60 s per instance; a promotion takes effect within 60 s; AUTH-API-15 (demotion on the next request) still passes with the cache on | As stated | — |
| SEC-08 | Approve with `session_id` missing, malformed or the nil UUID | 401, zero Auth-server and GitHub calls | security example 01 |
| SEC-09 | Re-auth ignores `token_refresh`, `recovery`, `otp`, `magiclink`, `email/signup` and the legacy string form; a timestamp more than 30 s in the future → `reauth_required`; a fresh TOTP step-up passes | As stated | security example 01 |
| SEC-10 | With MFA required (if the lead decides): `aal1` at Approve → 401 `mfa_required` | As stated | security example 01 |
| SEC-11 | `dist/` scan: any `VITE_*` other than the public pair fails; an `anon` JWT passes (AUTH-SCAN-06). The canonical forbidden rule (console rules §6.1): `SUPABASE_SERVICE_KEY`, `SERVICE_ROLE_KEY` or `SUPABASE_JWT_SECRET` set to `""` fails; a value that contains `sb_secret_` or a service_role JWT fails; `VITE_SUPABASE_PUBLISHABLE_KEY` and `VITE_SUPABASE_URL` pass | As stated | security example 03 (`forbiddenEnv`) |
| SEC-12 | Proposal content naming `sb-<ref>-auth-token` or `…-code-verifier` outside `src/auth/**` is rejected. Red-flag labels show in the review UI and are named in the Approve confirmation | As stated | security example 03 (`redFlags`) |
| SEC-13 | The narrowed deny list, at proposal **and** approve: `console/**`, `src/console/**`, `src/pwa/**`, `src/auth/**`, `auth/**`, `public/auth/**`, `supabase/**`, `src/types/auth.ts`, `docs/decisions.md`, `docs/security/**`, `tests/security/**` | Rejected | security example 03 |
| SEC-14 | Approve: `getUser` returns another user's `id`, or 429 | 401 / 503, zero GitHub calls | security example 01 |
| SEC-15 | After a chat, a job and an Approve, the console has written nothing to `localStorage`, `sessionStorage` or IndexedDB except Supabase's own key | E2E | — |
| SEC-16 | The logger redacts `authorization`, `apikey`, `cookie` and any JWT-shaped string | Unit test | — |
| SEC-17 | **Live:** an unconfirmed password sign-up for address X, then a Google sign-in with X | The password identity is removed; that password can't sign in | — |
| SEC-18 | **Release checklist:** Confirm email on, legacy `anon`/`service_role` keys disabled, no secret keys, JWT expiry 900 s, an ES256 current key, the sign-up setting as the lead decided (L4) **and equal to the `SIGN_UP_OPEN` constant in `src/auth/` (Juno; UX only, the Supabase setting is the control)**, MFA on the lead's accounts | Recorded before `CONSOLE_COMMITS_ENABLED` is set | — |
| SEC-19 | The deploy log shows exactly the 2 rate-limit rules (chat 10/60 s, proposals 20/60 s) as valid | Penny's Deploy Preview check | — |
| SEC-20 | The diff hash shown in the review screen equals the one sent with Approve, and equals the server's recomputation | E2E | security example 01 |

## 5. Answers to the questions routed to Ward

| From | Question | Answer |
|---|---|---|
| Ellis | Confirm the 900 s JWT expiry | **Confirmed.** Console rules §1.4 |
| Ellis | Is a `**` host pattern in Redirect URLs an open redirect? | **Yes**, verified with the real matcher. Server facts §4; console rules §9 |
| Ellis | Require a test that `getUser()` rejects a signed-out session | AUTH-APR-01 plus live check 1 (doc 05). The source returns 403 `session_not_found` |
| Ellis / Kit | Re-auth method | `amr` timestamps, 600 s, method list. Not `reauthenticate()`, not `iat`. Console rules §1.1 |
| Otto, Penny | Rate-limit rules | Option B confirmed: chat 10/60 s, proposals 20/60 s. Console rules §8 |
| Otto (a) | `src/types/auth.ts`, `tests/**` | Deny `src/types/auth.ts` and `tests/security/**`. `tests/**` moves to DENY if the build runs tests. Console rules §3 |
| Otto (b) | Own origin for the console? | Recommended (High, TH-11). The narrowed list plus CSP is enough for the design phase, not for enabling commits without a recorded decision. Console rules §10 |
| Otto (c) | Do ordinary users cause too many profile reads? | Yes, with a credit cost (TH-19). Negative role cache; consider turning sign-up off. Console rules §2 |
| Otto (d) | Filename | `docs/security/console-rules.md`, kept |
| Tess | AUTH-APR-03 constant, AUTH-SCAN-06, AUTH-JOB-11 | §3 above |
| Wren | Chat drafts in storage? | No. Memory only. Console rules §7 |

## 6. To verify (each has a live check)

- `session_not_found` after sign-out on hosted Supabase (live check 1).
- `amr` stable across refresh (live check 3).
- The `aud` form (live check 2).
- `GET /user` limit (SEC-01).
- Hosted redirect matching (SEC-02).
- Linking behaviour (SEC-17).
- The hosted Auth version versus the `master` source read on 2026-12-11.
- The dashboard location of the JWT expiry setting.

## Sources
- Supabase: sessions <https://supabase.com/docs/guides/auth/sessions> · JWTs <https://supabase.com/docs/guides/auth/jwts> · redirect URLs <https://supabase.com/docs/guides/auth/redirect-urls> · rate limits <https://supabase.com/docs/guides/auth/rate-limits> · identity linking <https://supabase.com/docs/guides/auth/auth-identity-linking> · general configuration <https://supabase.com/docs/guides/auth/general-configuration> · managing user data <https://supabase.com/docs/guides/auth/managing-user-data> · API keys <https://supabase.com/docs/guides/api/api-keys> · MFA <https://supabase.com/docs/guides/auth/auth-mfa>
- Supabase Auth server source (`master` after v2.199.0): <https://github.com/supabase/auth> (`internal/api/auth.go`, `internal/api/api.go`, `internal/models/amr.go`, `internal/models/sessions.go`, `internal/models/factor.go`, `internal/tokens/service.go`, `internal/utilities/request.go`, `internal/conf/configuration.go`); `github.com/gobwas/glob` v0.2.3
- OWASP: Authentication <https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html> · Session Management <https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html> · CSRF Prevention <https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html> · HTML5 Security <https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html> · LLM Prompt Injection Prevention <https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html>
- MDN, CORS: <https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS>
- Netlify: rate limiting <https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/> · credits <https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/>
