# Beach Day: decision log

Decisions made by the project lead. Each one overrides anything in docs 01–05 that says otherwise. Newest last.

| ID | Date | Decision | Status |
|---|---|---|---|
| D-001 | 2026-12-10 | Beach Day is a PWA on Netlify: a static front end, Netlify Functions for the Claude and GitHub calls, and no other servers. | Accepted |
| D-002 | 2026-12-10 | No rip-current proxy. Link out to the National Weather Service instead. | Accepted |
| D-003 | 2026-12-10 | **Approve commits straight to `main`.** No branch, pull request or Deploy Preview step. | Accepted |
| D-004 | 2026-12-10 | Stay on the **Netlify Free plan** for now. | Accepted |
| D-005 | 2026-12-10 | Use a **fine-grained personal access token** for GitHub, not a GitHub App. | Accepted |
| D-006 | 2026-12-11 | **Bill Claude usage directly to Anthropic**, not through Netlify AI Gateway: our own `ANTHROPIC_API_KEY`, and `ANTHROPIC_BASE_URL` must be unset. | Accepted |
| D-007 | 2026-12-11 | **Supabase Auth replaces the console password gate:** email and password plus Continue with Google, a `profiles` role checked by every Function, publishable key only. Amends D-001 and D-004. | **Accepted** (2026-12-14) |

---

## D-001: PWA, static front end, Netlify Functions, no other servers

- Everything the browser needs is static files on Netlify's CDN; the browser calls Open-Meteo directly.
- Netlify Functions are the only server code. They hold the Claude API key and the GitHub token and run the Agent Console. Netlify Blobs is the only data store.
- No Capacitor or native wrapper for v1 (doc 02 §4). No databases, VMs or third-party backends.

> **Amended by [D-007](#d-007-supabase-auth-replaces-the-console-password-gate) (accepted 2026-12-14).** Hosted **Supabase Auth** and **one** Postgres table (`public.profiles`, under RLS) become the only exception to "no databases … or third-party backends". There is still no server of our own. Netlify Blobs stays the console's only data store. A custom SMTP provider for auth emails is one more hosted service.

## D-002: No rip-current proxy; link out to the NWS

- The app does **not** call `api.weather.gov` and has no Function for NWS data. This drops the "v2 NWS alerts proxy" option in doc 01 §6.
- Each beach in `beaches.json` gets an `nwsSurfZoneUrl` (or a county-level NWS Miami / NWS Key West / NWS Tampa Bay beach-forecast link). The details screen shows **"Official rip current forecast (National Weather Service)"** as an external link that opens in a new tab, with an external-link icon and accessible name.
- The copy stays: "Swim near a lifeguard and obey beach flags." Never "safe to swim".
- Consequence: no `User-Agent`/CORS work for NWS, and one less Function (saves Free-plan compute and one rate-limit rule).

## D-003: Approve commits straight to `main`

- `POST /api/proposals/{id}/approve` commits to `main` with a fast-forward-only ref update (doc 04 §4). Netlify then builds a **production deploy**.
- The safety net is: server-side re-validation, the path allow-list, the human diff review, tests run *before* the proposal is shown (the job runs the project's checks where possible), `/version.json` deploy detection, and **instant rollback** in Netlify (rollbacks cost no credits) plus a console **Revert** proposal.
- The approve guard must check `context.deploy.context === "production"` (Netlify Functions `Context` object). Deploy Previews and branch deploys never commit, even though on the Free plan they see the same environment variables.

## D-004: Netlify Free plan

The Free plan shapes the design. Facts from Netlify's docs (2026-12):

| Fact | Consequence for Beach Day |
|---|---|
| **300 credits/month, hard limit.** When they run out, **all projects on the team are paused** ("Site not available") until the next cycle, and no production deploys are possible. | The public beach app goes down if the console overspends. Budget is a **release-blocking** concern. |
| **Production deploy = 15 credits.** Deploy Previews, branch deploys, failed deploys and rollbacks = 0. | ≈ 20 production deploys/month at most, fewer after compute. **Each Approve costs 15 credits.** |
| Compute = 10 credits per GB-hour (functions run at 1 GB). | A 10-minute background job ≈ 1.7 credits; a 30 s chat stream ≈ 0.08 credits. |
| Web requests = 2 credits per 10,000; bandwidth = 20 credits per GB. | Keep the PWA small and cache aggressively; Open-Meteo calls go browser → Open-Meteo and don't count. |
| **Code-based rate-limit rules: 2 per project** (Pro: 5). | Use them on `/api/session` (login) and on one Function that serves `/api/chat` and `/api/jobs` (combine the routes). Every other limit is enforced in code with Blobs counters. |
| **Environment variable scopes are Pro+.** On Free, every variable is visible to **builds and Functions**. | Secrets are readable at build time. Never prefix secrets with `VITE_`; no build script may print or embed env values. |
| **Secrets Controller / secret scanning is Personal+.** Not on Free. | We run **our own post-build secret scan**: a build step that fails if any secret env value (or known key prefix such as `sk-ant-` or `github_pat_`) appears in `dist/`. |
| Password Protection (site-wide) is Pro+ (and Credit-based plans use project visibility instead). | No change: the console already uses its own password gate on every `/api/*` route (doc 04 §5.2). |
| Background Functions, streaming, scheduled functions and Blobs work on Credit-based Free. | The console architecture in doc 04 stands. |
| Free plan: no extra team member seats. | One Netlify account owner (the project lead). |

> **Amended by [D-007](#d-007-supabase-auth-replaces-the-console-password-gate) (accepted 2026-12-14).** These rows change:
> - **Rate-limit rules:** `/api/session` no longer exists, because sign-in moves to Supabase, whose own Auth rate limits apply. Rule 1 goes on `chat.mts` (`/api/chat`), rule 2 on `proposals.mts` (`/api/proposals/*`, including Approve). `jobs.mts` has none: it serves the 2–3 s poll, and enqueue is capped by Blobs counters. A rule lives in one Function's config, so the earlier "one Function for `/api/chat` and `/api/jobs`" can't be built. Still 2 rules. Agreed in doc 04 §5.5 (option B); Penny confirms.
> - **Password Protection … our own password gate:** replaced by a Supabase access-token check **and** a `super_admin` role check on every `/api/*` route. The facts about Netlify Password Protection don't change, and it still doesn't fit.
>
> - **Operating rule 3 (skip builds):** the `[build] ignore` list also excludes `knowledge/**` (agent notes and examples) and `supabase/**` (migrations the lead runs in the Supabase dashboard). Neither changes `dist/` or a Function, so a commit touching only them costs no credits.
>
> The other rows are unchanged. The publishable key and project URL are public by design, so being visible to builds doesn't matter. A Supabase secret key must never be set (every Function fails closed if it is), and the `dist/` scan adds `sb_secret_` and `service_role` JWTs. Supabase is billed separately and costs no Netlify credits.

Operating rules that follow from D-004:

1. **Deploy budget:** the console shows *credits used this month (estimated)* and *production deploys this month*, and asks for a second confirmation when fewer than ~60 credits remain. It refuses to approve when fewer than 30 remain.
2. **Batch changes:** prefer one approval with several files over several approvals. The orchestrator groups related proposals.
3. **Skip builds that don't change the app:** `netlify.toml` `[build] ignore` command (exit code 0 = skip) that skips the build when only `docs/**`, `.claude/**`, `*.md` or `tests/**` changed, e.g. `git diff --quiet $CACHED_COMMIT_REF $COMMIT_REF -- . ':(exclude)docs' ':(exclude).claude' ':(exclude)*.md' ':(exclude)tests'`. Docs-only commits by humans or agents may also use `[skip netlify]`.
4. **Job budgets:** a per-day cap on background jobs (e.g. 10) and a per-job wall-clock cap (≈ 10 min) in addition to the Claude token budget.
5. **Turn off what isn't needed:** no scheduled housekeeping more than once a day; no Deploy Previews for docs-only PRs.
6. Revisit D-004 if real usage approaches the cap. **Personal** (1,000 credits, can buy more, has secret scanning) is the next step.

## D-005: Fine-grained personal access token

- Created by the repository owner: **Only select repositories → `BeachDay`**, permissions **Contents: Read and write** (Metadata: Read is automatic), **no Workflows**, expiry **90 days** with a rotation reminder (doc 04 §5.3).
- Stored as `GITHUB_TOKEN` in Netlify environment variables. Because of D-004 it isn't Function-scoped or write-only, so treat the Netlify account as part of the secret's perimeter (2FA on, single owner).
- A GitHub App is not used for now; revisit if more people need access or rotation becomes painful.

## D-006: Claude usage billed directly to Anthropic, not through Netlify AI Gateway

Accepted from ADR-006 (`knowledge/software-architect/examples/02-decision-record/`).

- **Why:** on credit-based plans Netlify sets `ANTHROPIC_API_KEY` and `ANTHROPIC_BASE_URL` automatically "unless you want to provide your own API keys". Gateway usage is billed at "$1 USD of AI model usage equates to 180 credits". With D-004's 300-credit hard cap, about **$1.67** of Claude usage would pause every site, including the public beach app.
- **Rule:**
  - Set our own `ANTHROPIC_API_KEY` in Netlify environment variables ("Netlify does not override these keys").
  - Never set `ANTHROPIC_BASE_URL`.
  - Every Function that calls Claude checks at startup that `ANTHROPIC_BASE_URL` is unset and our key is present, and fails closed (HTTP 500) otherwise. Pattern and tests: `knowledge/netlify-engineer/examples/02-function-guards`.
- **Spend control:** set a monthly spend limit in the Anthropic console. The console's own Claude token budget (doc 04) stays in force. Netlify credits are then spent only on deploys, Function compute, requests and bandwidth (D-004).
- **Backup:** if the guard ever trips in production, turn off Netlify AI features for the team.
- **Owners:** netlify-engineer (variable and guard in every Claude-calling Function) · security-expert (key scope, rotation, `dist/` scan) · agent-console-engineer (uses the guard).
- **Revisit** only together with D-004, for example if the lead wants a single bill.

## D-007: Supabase Auth replaces the console password gate

- **Status:** **Accepted** by the project lead on 2026-12-14. Drafted by the software architect on 2026-12-11. The password gate in doc 04 §5.2.1 is superseded. Accepting D-007 does **not** decide the open questions below: each stays open until the lead answers it, and the security expert's release gate still applies before commits are enabled.
- **Date:** 2026-12-11
- **Full design:** [`architecture/auth.md`](architecture/auth.md)
- **Amends:** [D-001](#d-001-pwa-static-front-end-netlify-functions-no-other-servers) (one hosted service and one table) and [D-004](#d-004-netlify-free-plan) (the rate-limit and password rows). See the notes under each.

### Context

The lead wants accounts: sign up, log in, log out and forgot password with email and password, plus **Continue with Google**. A `profiles` row per user holds a role (`user` by default, or `super_admin`). Only `super_admin` may open the Agents page, chat with agents or Approve. The console's own gate (a scrypt password hash, an HMAC session cookie and a lockout) can't do accounts, Google or password reset.

Facts that shape the choice:
- "Safe to expose online": the publishable key "only reaches what Row Level Security allows". Secret keys bypass RLS. The legacy `anon` and `service_role` keys are being deprecated "in early 2027".
- The default email sender only delivers to the project's team, at 2 messages per hour. So custom SMTP is required.
- Supabase advises verifying tokens with `getClaims()` or "other high-quality JWT verification libraries". The JWKS has keys only with asymmetric signing keys.
- supabase-js defaults to the implicit flow, so PKCE must be set explicitly.
- Free Supabase projects may be paused after 7 days of low activity.

### Options

| Option | Accounts, Google, reset | New servers | Cost | Fit with D-001/D-004 |
|---|---|---|---|---|
| A. Keep the password gate | No (one shared password) | none | none | Fits, but doesn't meet the request |
| B. Build our own accounts in Functions + Blobs | Only with a lot of security-critical code (hashing, reset tokens, OAuth, email) | none | Function compute, credits | Fits on paper; high risk |
| C. **Supabase Auth** (hosted) + one `profiles` table under RLS; Functions verify tokens | Yes | none of ours; one hosted service (and an SMTP provider) | Supabase Free; no Netlify credits | Amends D-001's "no third-party backends"; frees one D-004 rate-limit rule |
| D. Netlify Identity or another IdP | Varies | none | Varies | Not researched for this draft; the lead named Supabase |

### Decision

**C.**
- The browser signs in at Supabase with `@supabase/supabase-js`, using the **publishable key** and `flowType: 'pkce'`.
- Every Netlify Function checks the bearer access token on every request: ES256 only, JWKS signature, `exp`, `iss`, `aud`, `role`. It then reads `public.profiles.role` **with the caller's own token** under RLS, and requires `super_admin`.
- Approve first refuses, from the request, env and deploy context alone and before any token work, a job-MAC header, a non-production deploy context and a closed kill switch (`requireSuperAdmin(req, "approve", { deployContext })`, [`architecture/auth.md`](architecture/auth.md) §2). It then also checks the token with the Auth server and requires a recent sign-in: the latest `amr` timestamp from a password, OAuth or MFA sign-in at most 600 s old (`REAUTH_WINDOW_S`), decided by the security expert in [`security/console-rules.md`](security/console-rules.md) §1.1. If the lead turns MFA on, Approve also requires `aal2`.
- The role is never taken from the token, `user_metadata` or the browser. No custom access-token hook.
- No Supabase secret key or `service_role` key is ever set. Functions fail closed (`500 misconfigured`) if one is. Refusal bodies carry only contract codes (for example `403 not_super_admin`).
- Background jobs trust a record MACed with `JOB_HMAC_KEY` at enqueue.
- Email confirmation and reset are code-first (an emailed one-time code; length and lifetime to verify in the dashboard), with a verify-only link to our own origin (`/auth/confirm`, built from the Vite entry `auth/index.html`) that strips `token_hash` from the URL after use and leaves no session behind: it signs out locally after confirming an email, and globally after a password reset by link.
- The redirect allow-list is exactly the two production URLs (`/auth/callback`, `/auth/confirm`): no wildcard and no Deploy Preview entry. A `**` host pattern is a **verified** open redirect to any host, and Supabase accepts any path on the Site URL's host anyway (security expert, from the Auth server's source; [`security/console-rules.md`](security/console-rules.md) §9).

### Consequences

- **Removed:** `/api/session`, `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`, the Blobs `sessions` store and the failed-login lockout.
- **Added:** `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (public by design, read by the browser and Functions), `JOB_HMAC_KEY`, `GITHUB_READ_TOKEN` and `CONSOLE_COMMITS_ENABLED`.
- **CSP:** `connect-src` adds `https://<project-ref>.supabase.co`.
- **New owner:** `supabase-auth-engineer` for `src/auth/**`, `supabase/**` and `_lib/supabase-auth.ts`. Ward reviews.
- **Main risk moves to XSS:** tokens live in `localStorage`, so the strict CSP and `textContent`-only rendering become the console's main defence. CSRF no longer reaches `/api/*`, because nothing is sent automatically. The `Origin` check stays as defence in depth.
- **Revocation window:** a signed-out access token stays valid until it expires. The proposed JWT expiry is 15 minutes (L7, still the lead's call), and Approve checks the session with the Auth server.
- **Availability:** a paused or unreachable Supabase project locks the console (it fails closed with 503). The public forecast app is unaffected. The lead restores the project in the dashboard.
- **Perimeter:** the lead's Google account (automatic linking by email) and the SMTP provider join the security perimeter. "Confirm email" stays on.
- **D-005 is not affected.** The `main`-writing PAT is unchanged. `GITHUB_READ_TOKEN` is a second fine-grained PAT with Contents **Read** only, recorded as a console rule by the security expert in `docs/security/`. If the lead wants it in the decision log too, that is a small D-005 note.
- **D-006 is not affected.** Claude is still billed directly to Anthropic. The Supabase secret-key guard sits next to the `ANTHROPIC_BASE_URL` guard.
- **Credits (D-004):** no change from auth itself. Supabase is billed separately, and sign-in and sign-up never touch a Function. The build is one batched production deploy (15 credits) after acceptance.
- **Tests:** the 401/403 matrix, RLS tests, the job MAC, the secret-key guard and the `dist/` scan cases (doc 05, Tess).
- **Lead decisions still open:** see below.

### Open questions for the lead

Not decided by this decision; still open after acceptance. Numbered as in [`architecture/auth.md`](architecture/auth.md) §15, which is canonical (L1 was accepting D-007). Threat ids are the security expert's ([`security/threat-model.md`](security/threat-model.md)).

- **L2: MFA (`aal2`) for `super_admin`.** Without it **TH-03 is High**: whoever controls the lead's mailbox (password reset) or Google account controls `main`. The security expert recommends TOTP (free) required at Approve before commits are first enabled. Declining means recording it as an accepted risk with this decision.
- **L3: A separate origin for the console.** **TH-11 is High:** approved `src/**` code runs on the same origin as `/console/` and can read the lead's access and refresh tokens from `localStorage`. The security expert recommends its own origin (for example a second Netlify project); that would need its own decision record (D-001 shape, D-004 credits). Keeping one origin means recording the accepted risk here.
- **L4: Turn off "Allow new users to sign up"?** **TH-19:** any signed-up stranger can send validly signed tokens, and each refused `/api/*` call still spends Netlify credits against D-004's cap. Recommended off until a user feature needs accounts. The dashboard setting is the control; the app's sign-up flag (a constant in `src/auth/`, owned by the supabase-auth-engineer) only hides Create account and must match it.
- **L5: Minimum password length 15** (proposed; OWASP calls shorter passwords weak without MFA).
- Also open: L6 CAPTCHA (proposed off), L7 the 15-minute JWT expiry (the security expert confirmed it), L8 the SMTP provider, L9 a Supabase custom domain.

The security expert's release gate needs L2 and L3 recorded, each done or accepted as a risk, before `CONSOLE_COMMITS_ENABLED` is first set ([`security/console-rules.md`](security/console-rules.md) §11).

### Sources

- Supabase API keys: <https://supabase.com/docs/guides/api/api-keys>
- Supabase custom SMTP: <https://supabase.com/docs/guides/auth/auth-smtp>
- Supabase JWTs and JWKS: <https://supabase.com/docs/guides/auth/jwts> · Signing keys: <https://supabase.com/docs/guides/auth/signing-keys> · Claims: <https://supabase.com/docs/guides/auth/jwt-fields>
- Supabase sessions: <https://supabase.com/docs/guides/auth/sessions> · PKCE: <https://supabase.com/docs/guides/auth/sessions/pkce-flow>
- Supabase managing user data (user metadata is user-editable; trigger): <https://supabase.com/docs/guides/auth/managing-user-data>
- Supabase redirect URLs: <https://supabase.com/docs/guides/auth/redirect-urls> · Login with Google: <https://supabase.com/docs/guides/auth/social-login/auth-google>
- Supabase rate limits: <https://supabase.com/docs/guides/auth/rate-limits>
- Supabase general configuration ("Allow new users to sign up"): <https://supabase.com/docs/guides/auth/general-configuration>
- Supabase Auth server source (session check on `GET /user`, `amr` timestamps, redirect matching), read by the security expert: <https://github.com/supabase/auth>
- Supabase production checklist (Free-plan pausing): <https://supabase.com/docs/guides/deployment/going-into-prod>
- Netlify rate limiting: <https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/> · Functions env vars: <https://docs.netlify.com/build/functions/environment-variables/>

### Review checklist

- [x] security-expert: threat model and console rules (`docs/security/`, 2026-12-14), re-auth method decided
- [ ] security-expert: release verdict (`docs/security/reviews/`)
- [ ] netlify-engineer: env vars, CSP and `/auth/*` headers, rate-limit rules, secret-key guard, `dist/` scan
- [ ] supabase-auth-engineer: migration, `_lib/supabase-auth.ts`, `src/auth/**`
- [x] project lead: accepted D-007 and the D-001/D-004 notes (2026-12-14)

## Sources

- Netlify, How credits work: <https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/>
- Netlify, Billing FAQ (credit-based plans): <https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/billing-faq-for-credit-based-plans/>
- Netlify, Rate limiting (rules per plan): <https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/>
- Netlify, Environment variables overview (scopes are Pro+): <https://docs.netlify.com/build/environment-variables/overview/>
- Netlify, Secrets Controller (Personal+): <https://docs.netlify.com/build/environment-variables/secrets-controller/>
- Netlify, Functions API (`context.deploy.context`): <https://docs.netlify.com/build/functions/api/>
- Netlify, ignore builds (exit code 0 stops the build): <https://docs.netlify.com/build/configure-builds/ignore-builds/>
- Netlify, AI Gateway overview (auto-set provider keys; 180 credits per USD): <https://docs.netlify.com/build/ai-gateway/overview/>
- Netlify, Functions environment variables: <https://docs.netlify.com/build/functions/environment-variables/>
- GitHub, managing personal access tokens: <https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens>
