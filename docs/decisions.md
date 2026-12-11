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

---

## D-001: PWA, static front end, Netlify Functions, no other servers

- Everything the browser needs is static files on Netlify's CDN; the browser calls Open-Meteo directly.
- Netlify Functions are the only server code. They hold the Claude API key and the GitHub token and run the Agent Console. Netlify Blobs is the only data store.
- No Capacitor or native wrapper for v1 (doc 02 §4). No databases, VMs or third-party backends.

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
