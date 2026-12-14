# Security review: Supabase Auth design phase (T11)

> Reviewer: security-expert (Ward), who holds the release veto. Written 2026-12-14 for the design phase that opened on 2026-12-11. The design is [D-007](../../decisions.md#d-007-supabase-auth-replaces-the-console-password-gate) (**Proposed, not accepted**). Nothing here accepts a decision: only the lead does that.
>
> Reviewed against [plan §3](../../plan/supabase-auth-plan.md), [`threat-model.md`](../threat-model.md) and [`console-rules.md`](../console-rules.md): `.claude/agents/supabase-auth-engineer.md`, the skills `supabase-auth`, `supabase-row-level-security` and `oauth-google-sign-in`, `knowledge/supabase-auth-engineer/**`, [`architecture/auth.md`](../../architecture/auth.md), D-007 and its D-001/D-004 notes, docs 02 §3, 03, 04 and 05, [`design/ux/auth-flows.md`](../../design/ux/auth-flows.md), and the D-007 changes under `knowledge/{mobile-pwa-expert,netlify-engineer,qa-engineer,agent-console-engineer}/`. Kit (T10) was still editing skills, CLAUDE.md and the runner during the review. Those files were reviewed as they stood, and §5 lists what I re-check.

## 1. Verdict

| Gate | Verdict |
|---|---|
| **Design phase** (push the docs, `[skip netlify]`, 0 credits) | **GO, once the fix round in §3 is applied** and my re-check in §5 is clean. No blocker. Every finding is a doc or example edit. |
| **Build phase** (start writing `supabase/`, `_lib/supabase-auth.ts`, `_lib/auth.ts`, `src/auth/**`) | **Conditional.** See §4.1. |
| **Commit path** (`CONSOLE_COMMITS_ENABLED="true"` for the first time) | **NO-GO until** the [console rules §11](../console-rules.md) preconditions hold. TH-03 and TH-11 stay **High** until the lead records L2 and L3. See §4.2. |

What holds up well:
- **Role source.** The role is read from `profiles` with the caller's own token. RLS is SELECT-own-row only, the grants are revoked first and the trigger hard-codes `'user'`. The broken "update own profile" policy is proven to fail the suite (`supabase-auth 01`).
- **Token checks.** Tokens are pinned to ES256 with a `kid` before any key lookup, with explicit `iss`, `aud` and `role`. `getClaims()` alone is rejected, with evidence in the AUTH-API-90 canary.
- **Approve.** Approve uses the `amr` re-auth, `getUser`, a real `session_id`, the diff-hash binding, the production context and the kill switch.
- **Secret keys.** The `sb_secret_` and service_role guard runs both at runtime and in `dist/`.
- **Redirects.** The redirect allow-list is exact.
- **Email.** Emails are code-first.
- **Service worker.** The auth service-worker rules are tested by Pip's example 03.
- **CSP.** The CSP gains exactly one new host, and Penny tested it in Chromium.
- **Credits.** The design commits cost no credits.

Checks run (2026-12-14):
- `bash knowledge/run-all-examples.sh`: **51 passed, 1 failed**. The failure was `qa 04 auth e2e`: 8 cases on the `android` project failed during the full run. Re-run alone it gave 33/33 passed. So it is flaky under load, not wrong (F-09).
- All security examples (01 gate, 01 job MAC, 02 guard, 03 allow-list and scan, `tsc`) passed.
- Juno's examples 01–03 and their `tsc` passed.

## 2. Decisions on the open items

| # | Open item | Decision | Why |
|---|---|---|---|
| D1 | Wrong-role code: `not_super_admin` or `forbidden` | **`403 not_super_admin`**, with body `{"error":"not_super_admin"}` | It is the contract (`AuthFailureCode`, auth.md §2) and doc 04 §5.2, and the console's states key on it. A zero-row or two-row profile gets the same code (no separate `no_profile`). |
| D2 | Forbidden-secret code: `forbidden_supabase_key_configured` or `misconfigured` | **`500 misconfigured`** for every env-guard failure, including a missing or wrong public pair (not `publishable_key_invalid`) | One code says "the operator broke something" without telling an attacker which secret exists. Finer reasons go only to the log, as variable **names** (AUTH-ENV-07). The rule applies everywhere: response bodies carry only contract or doc 04 codes, never prose or internal sub-codes. |
| D3 | Otto: `x-job-mac` refused on every browser route | **Confirmed.** Every route except `agent-run` answers `403 job_mac_not_accepted` in the request guard. Approve keeps check #1 as a second line. | No route may accept mixed authority. A MAC header on a browser route is either a bug or an attack. |
| D4 | Otto: a refusal at #10/#11 after the ETag claim marks the proposal `failed` | **Overruled.** New order: #9 is a strong read and requires `pending` (keep the ETag). Then #10 diff hash, then #11 re-validation. Then the **ETag-conditional claim** to `approving`, using the ETag from the #9 read. A failed claim (412) gives `409 not_pending`. A refusal at #10 or #11 **writes nothing** to the proposal: it stays `pending`, and an audit entry is written. | #10/#11 are pure computations on the record just read, so nothing needs claiming first. Conditioning the claim on that read's ETag closes the gap between the check and the claim. A stale review screen shouldn't kill a valid proposal. This also matches `examples/01-approve-gate`, where the claim follows the whole gate. `failed` stays for errors after the claim (GitHub, staleness). |
| D5 | Meaning of `public/auth/**` | It covers **any static file the build would serve under `/auth/`**. Such a page would run on the origin and receive `?code=` or `token_hash`. Today the design has no file there. The landing's HTML is a Vite entry at **`auth/index.html`** (repo root, like `console/index.html`), and its logic is in `src/auth/**`. Keep `public/auth/**` denied, and add **`auth/**`** to DENY explicitly. Root `auth/` isn't on ALLOW today, so this just keeps a future ALLOW change from opening it. | The `/auth/*` pages handle one-time codes, and Supabase accepts any path on the Site URL host (server facts §4). |
| D6 | auth.md §2 `verifyAccessToken(token,"approve")` calls the Auth server, while console rules run #1–#4 first | **The order wins; the contract adapts.** `requireSuperAdmin(req, "approve", { deployContext })` in `_lib/auth.ts` runs #1–#3 (job MAC, production context, kill switch: local, from the request, env and context) **before** it calls `verifyAccessToken(token, "approve")`. That call then runs local verification, the profile read, #4 `session_id`, #5 re-auth, #6 `aal2` and #7 `getUser`, in that order. | A refusal for a non-production context or a closed kill switch makes **zero** Data API, Auth-server and GitHub calls (AUTH-APR-05/06). This keeps auth.md's module split. Precedence on Approve: a Deploy Preview with no token gets `403 not_production`, before `401`. |
| D7 | After `/auth/confirm` stores a session with `verifyOtp` | **`type=email`:** call `signOut({ scope: 'local' })` right after `verifyOtp` succeeds. The page already says "sign in", and the copy is unchanged. **`type=recovery`:** keep the session only for the form. After `updateUser` succeeds, call `signOut({ scope: 'global' })` and say "Password changed. Sign in with your new password." The in-app **code** path (no route) is unchanged: `others`, and that device stays signed in. | The link opens in whatever browser the mail app picked, sometimes on a device that isn't the person's. On Free, sessions never time out (auth.md §6), so a session left there is a standing refresh token. A fresh sign-in also gives a `password` `amr`. Residual: an abandoned recovery form leaves a `recovery` session in that browser. `recovery` never passes Approve. |
| D8 | Lead-decision numbering | **Confirmed:** auth.md §15 is canonical, and sign-up is **L4** (L3 is the console origin). auth-flows.md already says L4. Drop the aside "(the orchestrator called it L3)". Plan §5 uses Q-numbers: Q2→L2, Q3→L4/L6, Q5→L8. Q4 (Deploy Previews in Redirect URLs) is closed by console rules §9: no. The lead may reopen Q4, but I would not accept a wildcard (verified open redirect). | One numbering scheme, so the lead's answers can't be misfiled. |
| D9 | Owner of a public "sign-up closed" flag | **supabase-auth-engineer (Juno)**, as a committed constant in `src/auth/` (for example `src/auth/config.ts` `SIGN_UP_OPEN`), changed through git. `src/auth/**` is deny-listed, so no agent can flip it. **Not** a `VITE_*` variable: the `dist/` scan fails on any `VITE_*` other than the public pair (console rules §6), and widening that list needs my review. The flag is **UX only**. The Supabase setting "Allow new users to sign up" is the control, and the two must match (add to the SEC-18 checklist). Penny has nothing to own. | It keeps the secret-scan rule simple, and the real control stays server-side. |

## 3. Findings (fix round before the design push)

Format: severity · file:line · risk → fix. No blocker.

| Id | Sev | Where | Risk → fix |
|---|---|---|---|
| F-01 | Medium | `knowledge/supabase-auth-engineer/examples/02-function-guard-jwt/guard.ts:73,77,81–124,132` | The example teaches codes that don't match the contract (`forbidden_supabase_key_configured`, `publishable_key_invalid`, `bad_header`, `no_profile` …), and `toResponse` sends `forbidden`, `unauthorized` or `unavailable`. Builders copy examples, so this is where doc 05's `forbidden` came from. → Return only `no_token`, `invalid_token`, `not_super_admin`, `auth_unavailable` and `misconfigured` (D1, D2). Keep detail in a log field. |
| F-02 | Medium | same file, `:102–104` | The `standard` level never checks `session_id`, although doc 04 §5.2 step 3 and console rules §2 require a UUID that isn't the nil UUID. → Add the check and its tests (missing, malformed, nil → 401). |
| F-03 | Medium | `guard.ts:33,61,63`; `knowledge/netlify-engineer/examples/02-function-guards/guards.ts:40,62`; console rules §6; doc 04 §5.2 step 1; doc 05 AUTH-ENV-01/02 | Four different forbidden-name lists. Penny's regex misses `SUPABASE_SERVICE_KEY`, Juno's skips empty values, and the value test is `startsWith` in some places and `includes` in others. → One canonical rule (I write it into console rules §6): a name matching `/(^\|_)SERVICE_(ROLE\|KEY)\|^(VITE_\|NEXT_PUBLIC_)?SUPABASE_.*(SECRET\|JWT\|SERVICE)/i` fails **even when empty**; a value that **contains** `sb_secret_` or is a service_role JWT fails. One implementation in `_lib/supabase-auth.ts` (Juno). Penny's and Juno's examples and doc 05 follow it. |
| F-04 | Low | `guard.ts:23` | `ALLOWED_ALGS` includes `RS256`, while auth.md §5 pins `ES256`. → Use `ES256` only, with `RS256` behind an explicit config value if the project ever uses RSA. |
| F-05 | Medium | `.claude/agents/supabase-auth-engineer.md:55,56` | The agent is told it may verify with `getClaims()`, and that a preview wildcard is allowed "unless security-expert accepts the risk". Both contradict console rules §2 and §9. → Line 55: "`jose` (ES256, `kid`) with explicit `iss`, `aud`, `role`, `is_anonymous`, `sub` and `session_id`; `getClaims()` alone is not acceptable." Line 56: "exact URLs, no wildcard of any kind, no Deploy Preview entry." |
| F-06 | Low | `.claude/skills/supabase-auth/SKILL.md` step 3 | It omits `is_anonymous !== true` and the `session_id` UUID check. → Add both. |
| F-07 | Medium | docs 04 §4 (lines ~199, 205, 295), doc 05 AUTH-APR-10, console rules §1 #9 | These describe a claim before #10/#11 and `failed` on refusal. → Apply D4. |
| F-08 | Medium | auth.md §2 (lines 70–71), §7 route table (line 187), auth-flows §4.5 (line 227, link path), doc 05 E2E "a recovery link …" | These describe the contract order and the `/auth/confirm` session differently. → Apply D6 and D7. |
| F-09 | Low | `knowledge/qa-engineer/examples/04-e2e-auth-mocked-supabase/playwright.config.ts` | The test is flaky under load (8/33 failed in the full runner, 33/33 alone), and a flaky gate gets ignored. → Use one worker or longer timeouts for this config, then re-run the runner twice. |
| F-10 | Low | `knowledge/security-expert/examples/02-request-guard-csrf-origin/guard.ts:268–299` (mine) | It has no `x-job-mac` refusal (D3), and its bodies are prose, not codes (D2). → I fix both. |
| F-11 | Low | `docs/security/console-rules.md` §1 #9, §3, §6 (mine) | → I apply D4, D5 (`auth/**`), the F-03 rule and the D9 line in SEC-18. |
| F-12 | Low | `docs/plan/supabase-auth-plan.md` §3.8, §5 Q4 | It says "plus localhost for development" and leaves Q4 open. → Mark both as superseded by console rules §9 and D8. |

## 4. Conditions for the next gates

### 4.1 Before the build phase starts
1. The lead accepts D-007 (L1).
2. §3 is closed, and D1–D9 are reflected in the owning docs.
3. Build reviews by Ward, each before merge:
   - the `supabase/` migration (with the PGlite and pgTAP tests);
   - `_lib/supabase-auth.ts` (with the canonical env guard, D6's order and the named constants);
   - `_lib/auth.ts`;
   - `_lib/allowlist.ts` (with `auth/**`);
   - the MAC compare in `jobs.mts` and `agent-run.mts` (AUTH-JOB-11).
4. The SEC-01..SEC-20 ids are adopted into doc 05.

### 4.2 Before `CONSOLE_COMMITS_ENABLED` is first set to `"true"`
All of [console rules §11](../console-rules.md):
1. Every mapped test passes in CI.
2. Live checks 1–3, SEC-01 and SEC-02 have been run.
3. The Supabase project is set up as required:
   - an ES256 key in the JWKS;
   - 900 s expiry;
   - Confirm email on;
   - custom SMTP;
   - no secret or legacy keys;
   - the redirect lint passes;
   - the sign-up setting matches the D9 flag.
4. **L2 (MFA) and L3 (console origin)** are recorded, each as done or as an accepted risk.
5. A new dated review in this folder gives the build a go.

## 5. Re-check after Kit's T10 (in progress during this review)
- `web-app-security`, `secrets-management` and `threat-modeling` still describe the scrypt gate, `__Host-session`, `/api/session`, `CONSOLE_PASSWORD_HASH` and `SESSION_SECRET`.
- I re-run `grep -rn -E "CONSOLE_PASSWORD_HASH|SESSION_SECRET|scrypt|__Host-session|/api/session|password gate"` over `.claude/` and `CLAUDE.md`. Only lines marked superseded may remain.
- `llm-agent-security` and `security-testing` were already updated when I read them. They need re-checking against D4 and D5.
- Then I re-run the full runner after Kit's runner rows land.

## Sources
- Repo: [`threat-model.md`](../threat-model.md), [`console-rules.md`](../console-rules.md), `knowledge/security-expert/docs/supabase-auth-server-facts.md` (redirect matching, `GET /user` session check, `amr`), [`architecture/auth.md`](../../architecture/auth.md).
- Supabase sessions (sessions on Free never time out; `signOut` scopes): <https://supabase.com/docs/guides/auth/sessions>, <https://supabase.com/docs/reference/javascript/auth-signout>
- Supabase general configuration ("Allow new users to sign up"): <https://supabase.com/docs/guides/auth/general-configuration>
- OWASP Forgot Password ("invalidate existing sessions"): <https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html>
