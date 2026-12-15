# Security review: Supabase Auth design phase (T11)

> Reviewer: security-expert (Ward), who holds the release veto. Written 2026-12-14 for the design phase that opened on 2026-12-11. The design is [D-007](../../decisions.md#d-007-supabase-auth-replaces-the-console-password-gate), **accepted by the lead on 2026-12-14** (it was Proposed when this review was written). Accepting it did not decide the lead's open items (L2 MFA, L3 console origin, L4 sign-up; auth.md §15). Nothing here accepts a decision: only the lead does that. **Re-check: §5 and §6, 2026-12-15.**
>
> Reviewed against [plan §3](../../plan/supabase-auth-plan.md), [`threat-model.md`](../threat-model.md) and [`console-rules.md`](../console-rules.md): `.claude/agents/supabase-auth-engineer.md`, the skills `supabase-auth`, `supabase-row-level-security` and `oauth-google-sign-in`, `knowledge/supabase-auth-engineer/**`, [`architecture/auth.md`](../../architecture/auth.md), D-007 and its D-001/D-004 notes, docs 02 §3, 03, 04 and 05, [`design/ux/auth-flows.md`](../../design/ux/auth-flows.md), and the D-007 changes under `knowledge/{mobile-pwa-expert,netlify-engineer,qa-engineer,agent-console-engineer}/`. Kit (T10) was still editing skills, CLAUDE.md and the runner during the review. Those files were reviewed as they stood, and §5 lists what I re-check.

## 1. Verdict

| Gate | Verdict |
|---|---|
| **Design phase** (push the docs, `[skip netlify]`, 0 credits) | **GO** (re-check 2026-12-15, §5). F-01..F-12 are closed. No blocker. The migration's findings F-13 and F-14 (§6) are closed. It may go on a throwaway project for live checks 1–6, not the real project yet (§4.1, §6). |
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
1. The lead accepts D-007 (L1). **Met on 2026-12-14.**
2. §3 is closed, and D1–D9 are reflected in the owning docs.
3. Build reviews by Ward, each before merge:
   - the `supabase/` migration (with the PGlite and pgTAP tests). Reviewed in §6: F-13 and F-14 closed. Live checks 1–6 must run on a throwaway project, with results recorded in §6, before it is applied to the real project;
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

## 5. Re-check of the fix round (2026-12-15)

Read at `HEAD` after the fix-round commits (`git log 7efc95a..HEAD`, parts 1–5). Every finding is checked against the file, not the commit message.

| Id | Status | Evidence |
|---|---|---|
| F-01 | **Closed** | `knowledge/supabase-auth-engineer/examples/02-function-guard-jwt/guard.ts`: `deny()` emits only `misconfigured` (:114), `no_token` (:126), `invalid_token` (:128 …), `auth_unavailable` (:166), `not_super_admin` (:173). `toResponse` (:181–186) sends `{"error": r.code}`; detail stays in the result for the log. |
| F-02 | **Closed** | Same file :47–49, :152–154: `session_id` must be a UUID and not the nil UUID at the `standard` level, else `401 invalid_token`. |
| F-03 | **Closed** | One regex, identical in Juno's guard (:63), Penny's `knowledge/netlify-engineer/examples/02-function-guards/guards.ts` (:45, value test `includes` at :67), doc 05 AUTH-ENV-01 (:91), doc 04 §5.2 step 1, `secrets-management` skill and [console rules §6.1](../console-rules.md). Build-time reference with tests: `knowledge/security-expert/examples/03-path-allowlist-and-secret-scan/scan-dist.ts` `forbiddenEnv()` (names fail even when empty; mutations to `startsWith`, skip-empty and dropping `SERVICE_KEY` each fail a test). |
| F-04 | **Closed** | Juno's guard :45 `ALLOWED_ALGS = ['ES256']`; :43 says RS256 needs an explicit decision. |
| F-05 | **Closed** | `.claude/agents/supabase-auth-engineer.md:55` (jose, ES256, `kid`, explicit claims, "`getClaims()` alone is not acceptable"), `:56` ("no wildcard of any kind and no Deploy Preview entry"). |
| F-06 | **Closed** | `.claude/skills/supabase-auth/SKILL.md:25` adds `is_anonymous` not `true` and the non-nil `session_id` UUID. |
| F-07 | **Closed** | Doc 04 §4 :195, :207, :211, :213 and the route table :303 (claim after #11 with the #9 ETag, refusal at #10/#11 writes nothing, `failed` only after the claim); doc 05 AUTH-APR-10/11/12 (:113–115, "no `set` on `proposals/{id}`", barrier test); console rules §1 (claim row); `github-rest-and-git` skill :22; example 01 README and comment. |
| F-08 | **Closed** | auth.md §2 :59–92 (`ApproveGuardOptions`, #1–#3 before `verifyAccessToken`, `403 not_production` before `401`), §6 :173–180 and §7 :215 (`/auth/confirm` sign-out by type); auth-flows §4.3 :161, §4.5 :221–230; doc 05 A10c (:222) and the sign-out assertions (:229); doc 04 §5.2 step 2.5 exception (:280). |
| F-09 | **Closed** | `knowledge/qa-engineer/examples/04-e2e-auth-mocked-supabase/playwright.config.ts`: `workers: 1`, `retries: 0`, timeouts 60 s / 15 s, a free random port. The flake is gone (runner result below). |
| F-10 | **Closed** | `knowledge/security-expert/examples/02-request-guard-csrf-origin/guard.ts`: `x-job-mac` → `403 job_mac_not_accepted` before the URL and Origin checks; every body is one `RequestGuardCode`; the Approve-only hand-on of a missing token (D6). 9/9 tests; four mutations each fail a test. Doc 04 §5.2 adopted the code names (:276–290). |
| F-11 | **Closed** | [console rules](../console-rules.md) §1 (D4/D6), §2 (request-guard order and codes, D1, D2, D3), §3 (`auth/**`, D5), §6.1 (F-03), the D9 line, §9 (D7), §11 #3 (sign-up setting = `SIGN_UP_OPEN`); threat model SEC-06, SEC-11, SEC-13, SEC-18. |
| F-12 | **Closed** | `docs/plan/supabase-auth-plan.md:53` (localhost struck through, superseded) and §5 item 4 (:84, Deploy Previews struck through, superseded). |

The items from the first §5 list:
- **Old gate in `.claude/` and `CLAUDE.md`:** `grep -rn -E "CONSOLE_PASSWORD_HASH|SESSION_SECRET|scrypt|__Host-session|/api/session|password gate"` leaves only lines that say superseded, retired or "replaces the password gate" (`web-app-security:10`, `secrets-management:19`, `netlify-serverless-patterns:24,27`, `technical-decision-records:15`, the Juno agent :38, :76, `CLAUDE.md:56`). **Clean.**
- **`llm-agent-security` and `security-testing` against D4 and D5:** both deny `auth/**` and `public/auth/**` with the D5 meaning. **Low, not blocking (Kit):** the `security-testing` AUTH-APR line (:13) doesn't yet say that a `409 proposal_changed` or `422 proposal_invalid` leaves the proposal `pending` with no write, and its AUTH-API line doesn't list `x-job-mac` → 403 on browser routes. Doc 05 (the authority) already has both, so a builder who follows the skill to doc 05 gets it right.
- **D8:** the "(the orchestrator called it L3)" aside appears nowhere outside this review.
- **Runner:** clean, below.

Checks run (2026-12-15):
- `bash knowledge/run-all-examples.sh`: **52 passed, 0 failed** (exit 0), including `qa 04 auth e2e` and its must-fail twin (F-09 closed).
- Security examples: approve gate, job MAC, request guard 9/9, allow-list and scan 9/9, strict `tsc` exit 0.

## 6. The `profiles` migration (`supabase/migrations/20261214202923_profiles.sql`, Juno), first review

Reviewed as a build-phase file: nothing applies it until §4.1 holds. Tested with Juno's PGlite harness on a Supabase shim (`MIGRATION=<path> node --test rls.test.ts`): **17/17 pass**; applied twice (`APPLY_TWICE=1`): 17/17, so it is idempotent; with the broken "update own profile" policy (`EXTRA_SQL=broken-policy.sql`): the suite **fails**, so it bites.

What holds up:
- **Grants:** `revoke all … from public, anon, authenticated, service_role`, then `grant select … to authenticated` only. No insert, update or delete grant anywhere, so TRUNCATE and REFERENCES (which RLS doesn't cover) are closed by the grant. `anon` has nothing.
- **RLS:** enabled. Exactly one policy, SELECT to `authenticated`, `using ((select auth.uid()) = id)`. No `auth.uid() is null` branch.
- **Trigger:** `security definer`, `set search_path = ''`, schema-qualified insert of `id` only, so `role` always takes the default and metadata is never read. Execute revoked from `public`, `anon`, `authenticated` and `service_role`. `drop trigger if exists` replaces a starter-template trigger of the same name.
- **No `FORCE ROW LEVEL SECURITY`: accepted.** FORCE only subjects the table **owner** to the policies. `anon` and `authenticated` are subject either way ("Table owners normally bypass row security as well, though a table owner can choose to be subject to row security with ALTER TABLE … FORCE ROW LEVEL SECURITY", PostgreSQL). With FORCE and, rightly, no insert or update policy, the owner-run trigger and the lead's promotion would fail unless the owner has `BYPASSRLS`, and a failing trigger blocks every sign-up. Adding owner policies to make FORCE work would add write paths for no gain against clients.
- **Backfill:** inserts missing ids only, `on conflict do nothing`, never changes a role.
- **Promotion:** not executed, documented as a one-time SQL-editor step for the lead.

| Id | Sev | Where | Risk → fix |
|---|---|---|---|
| F-13 | Medium | `supabase/migrations/20261214202923_profiles.sql:17–19, 108–150` (Juno) | The header says the self-check aborts if a pre-existing `profiles` table (for example from a starter template) differs from the design, because `create table if not exists` would skip it silently. **It doesn't, for three cases I ran** (PGlite, a pre-existing table, then the migration): `role … default 'super_admin'` (every new sign-up would become `super_admin`), a check constraint that also allows `'admin'` (the `LIKE '%user%super_admin%'` test passes it), and `id` without the foreign key to `auth.users` and `on delete cascade`. In each case the migration **applied** without error. Most of the harness tests still caught these, but the harness doesn't run on the live project; the self-check does. → In the self-check, assert: the `role` column default is exactly `'user'::text`; the check constraint definition is exactly `CHECK ((role = ANY (ARRAY['user'::text, 'super_admin'::text])))`; `id` is the primary key and has a foreign key to `auth.users(id)` with `ON DELETE CASCADE`; the columns are `uuid` and `text NOT NULL`; the trigger `on_auth_user_created` exists on `auth.users` and calls `public.handle_new_user`; `public.handle_new_user` is owned by the table owner (else the trigger's insert is subject to RLS and every sign-up fails); and `MAINTAIN` is not granted to `anon` or `authenticated` (PostgreSQL 17). Add one pre-existing-table case per check to the harness (`PRE_SQL`), each expecting the migration itself to throw. |

**F-13 re-check (2026-12-15): Closed.** Juno's new self-check (`20261214202923_profiles.sql`, step 6) asserts the exact `'user'::text` default, exactly one check constraint with the exact text, `id uuid` primary key with a foreign key to `auth.users(id) on delete cascade`, `role text not null`, the function as `security definer` with `search_path=""` and owned by the table owner, the trigger (after insert, for each row, enabled, calling `handle_new_user`), and no `MAINTAIN` (PostgreSQL 17) for `anon` or `authenticated`. My own probes: the three cases above now **abort** the migration with their own message, and so does a function owned by another role. A later `MAINTAIN` grant is removed by the re-run's `revoke all` before the check, which is right. Juno's harness: 17/17, applied twice 17/17, broken policy fails, `precheck.test.ts` 11/11 (orchestrator's run).

| Id | Sev | Where | Risk → fix |
|---|---|---|---|
| F-14 | Medium | `supabase/migrations/20261214202923_profiles.sql`, step 6 (Juno) | Same class as F-13, found while re-checking it. The self-check confirms **our** trigger but not that it is the **only** one. I added a starter-template-style trigger `zz_tpl_role` (after insert on `auth.users`, `security definer`, `update public.profiles set role = raw_user_meta_data->>'role'`) before the migration. The migration **applied**, and a sign-up with metadata `{"role":"super_admin"}` ended as **`super_admin`**: triggers fire in name order, so it runs after ours and overwrites the role (TH-05). → In the self-check, abort unless the only non-internal trigger on `auth.users` is `on_auth_user_created` (`select count(*) from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal` = 1), and unless `public.profiles` has no triggers of its own. Add the case to `precheck.test.ts`. If hosted Supabase turns out to have its own triggers on `auth.users` (live check 6), allow-list those by name instead of counting. |

**F-14 re-check (2026-12-15): Closed.** Step 6 now aborts if `auth.users` has any non-internal trigger other than `on_auth_user_created`, if `public.profiles` has any user trigger, or if it has any rewrite rule. Each message names what it found and gives the query to inspect it. My probes, each **aborting** the migration: the metadata-copying `zz_tpl_role` trigger (the sign-up escalation above can no longer happen), a `BEFORE INSERT` trigger on `profiles` forcing `super_admin`, a rewrite rule on `profiles` (it aborts at the backfill's `ON CONFLICT`, before the rule check, which is still an abort), plus the three F-13 cases. Harness: `rls.test.ts` 17/17, applied twice 17/17, broken policy 13 pass / 4 fail (must fail), `precheck.test.ts` 14/14. If hosted Supabase puts its own triggers on `auth.users`, the migration aborts safely and names them (live check 6), and I review any allow-list by name.

**To verify on a throwaway Supabase project before the real one** (the shim is not hosted Supabase):
1. `supabase db push` succeeds, then pgTAP AUTH-RLS-01..16 pass against it.
2. Table owner and function owner are the same role: `select tableowner from pg_tables where schemaname = 'public' and tablename = 'profiles'` and `select proowner::regrole from pg_proc where proname = 'handle_new_user'`. Then one real email sign-up and one Google sign-up each create a `user` row, with no "Database error saving new user".
3. For the record (FORCE stays off either way): `select rolbypassrls from pg_roles where rolname = 'postgres'`.
4. Over the Data API: `GET /rest/v1/profiles` with only the publishable key returns no rows or 401; with a user's token, only that user's row; `PATCH` of `role` with a user's token is refused.
5. The lead's promotion in the SQL editor works, and `select … where role = 'super_admin'` returns exactly one row.
6. **Triggers and rules on `auth.users` and `public.profiles`**, before and after the migration: `select tgrelid::regclass, tgname, tgfoid::regprocedure, tgenabled from pg_trigger where tgrelid in ('auth.users'::regclass, 'public.profiles'::regclass) and not tgisinternal` lists only `on_auth_user_created` on `auth.users` after the migration, and nothing on `profiles`. `select schemaname, tablename, rulename from pg_rules where (schemaname, tablename) in (('auth', 'users'), ('public', 'profiles'))` returns no rows. If the fresh hosted project already has a trigger on `auth.users`, the migration aborts by design: record its name and definition here for my review, don't drop or allow-list it on your own.

Verdict on the migration (2026-12-15): **F-13 and F-14 are closed. GO to apply it on a throwaway Supabase project** and run live checks 1–6 there. **Not yet on the real project:** that waits for the live-check results recorded here and my go. This does not hold up the design-phase push.

## Sources
- Repo: [`threat-model.md`](../threat-model.md), [`console-rules.md`](../console-rules.md), `knowledge/security-expert/docs/supabase-auth-server-facts.md` (redirect matching, `GET /user` session check, `amr`), [`architecture/auth.md`](../../architecture/auth.md).
- Supabase sessions (sessions on Free never time out; `signOut` scopes): <https://supabase.com/docs/guides/auth/sessions>, <https://supabase.com/docs/reference/javascript/auth-signout>
- Supabase general configuration ("Allow new users to sign up"): <https://supabase.com/docs/guides/auth/general-configuration>
- OWASP Forgot Password ("invalidate existing sessions"): <https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html>
- PostgreSQL, row security (owners bypass unless FORCE; TRUNCATE and REFERENCES not subject to row security): <https://www.postgresql.org/docs/current/ddl-rowsecurity.html>
- Supabase, Row Level Security and default grants: <https://supabase.com/docs/guides/database/postgres/row-level-security>
