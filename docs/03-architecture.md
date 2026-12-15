# 03 — Architecture: static Netlify site + Netlify Functions

> Audience: every builder agent. This is the shared map. Researched 2026-12-10 from docs.netlify.com (Functions, configuration defaults, Background Functions, Blobs, environment variables, Secrets Controller, rate limiting, build hooks, deploys). Updated 2026-12-11 for **Supabase Auth ([D-007](decisions.md), accepted by the lead on 2026-12-14)**, which replaces the console password gate in doc 04 §5.2. The lead's open items (MFA, a separate console origin, open sign-up, password length) are still open ([auth.md](architecture/auth.md) §15). Full auth design: [`architecture/auth.md`](architecture/auth.md).

## 1. Principles

1. **Static first.** The forecast UI is plain static files served from Netlify's CDN. No server is needed to show a forecast.
2. **The browser calls Open-Meteo directly.** Open-Meteo is keyless, sends `access-control-allow-origin: *`, and its free-tier limits are **per IP**; its terms warn that apps on **Netlify** "might be rate-limited earlier than expected" because many sites share egress IPs. Calling it from Functions would funnel every user through Netlify's IPs and cost function invocations. (See `01-use-case-and-beach-score.md` §2.4.)
3. **Functions only for things that need a secret or server trust:** the Agent Console (Claude API key, GitHub token, and the access-token and `super_admin` role check on every `/api/*` call, [D-007](decisions.md)). Nothing else: rip-current info is an external link to the NWS, not a proxy ([D-002](decisions.md)).
   - Sign-in itself happens in the browser against hosted **Supabase Auth**, not in a Function (D-007).
   - Supabase is a hosted service, like Open-Meteo or GitHub, not a server of ours.
4. **No secrets in the browser, ever.** Keys live in Netlify environment variables scoped to **Functions** and marked **secret**.
   - The Supabase project URL and **publishable** key are public by design: "Safe to expose online", limited by RLS.
   - A Supabase **secret** or `service_role` key is never set anywhere (D-007).
5. **Framework-light.** Vite + TypeScript with no UI framework (or a tiny one such as Preact) keeps the bundle small for phones and makes a later Capacitor wrap trivial. A heavy SSR framework isn't needed.

## 2. Repository layout (build, 2026-12-15)

Owners in brackets ([build plan](plan/build-plan.md) §2, [roster](expert-roster.md)). Every `*/index.html` at the root is a Vite entry; the header or footer of every page links the three info pages.

```text
/
├─ netlify.toml            # [Penny]
├─ package.json            # [Penny] vite, typescript, vitest, playwright, @axe-core/playwright, @netlify/functions, @netlify/blobs, @anthropic-ai/sdk, @supabase/supabase-js, jose
├─ vite.config.ts, tsconfig*.json   # [Penny] multi-page build; browser, Functions and Node configs
├─ vitest.config.ts, playwright.config.ts   # [Tess]
├─ index.html              # forecast app shell [Remy]
├─ how-it-works/index.html # /how-it-works/: how the score works, data sources, attribution [Remy; copy Wren]
├─ resources/index.html    # /resources/: every link the project relies on [Remy; copy Wren]
├─ guide/index.html        # /guide/: step-by-step setup and deploy guide [Remy; copy Wren]
├─ console/index.html      # Agent Console UI (separate entry, gated) [Otto]
├─ auth/index.html         # auth landing: one Vite entry for /auth/callback and /auth/confirm (logic in src/auth/; D-007)
├─ public/
│  ├─ manifest.webmanifest, sw.js, icons/…   # [Pip]
│  ├─ offline.html         # static offline fallback (no inline script or style) [Pip]
│  ├─ _headers             # security headers, cache rules (template rendered at build) [Penny]
│  └─ data/beaches.json    # [Isobel]
├─ scripts/                # [Penny] build steps: env check, render _headers, version.json, dist/ secret scan
├─ src/
│  ├─ types/               # shared contracts, types only [Ellis]: auth.ts (guard contract, auth.md §2),
│  │                       #   console.ts (/api shapes, error codes, chat SSE events), forecast.ts (Beach, HourlyPoint, DayScore)
│  ├─ api/                 # Open-Meteo URL builders, fetch, normalisation to forecast.ts types (imperial units) [Isobel]
│  ├─ score/               # pure scoring (doc 01 §4) → DayScore [Isobel]
│  ├─ copy/                # copy decks bundled into the UI: score wording, advisories, error-code messages [Wren]
│  ├─ auth/…               # Supabase browser client, sign-in/up/out, OAuth, reset; no rendering (D-007) [Juno]
│  ├─ pwa/                 # SW registration, install and update prompts [Pip]
│  ├─ ui/…                 # forecast views and tokens.css [Remy, Sable]; ui/pages/ info pages, ui/auth/ sign-in screens [Remy]
│  └─ console/…            # Agent Console front-end, talks only to /api/* [Otto]
├─ netlify/functions/      # server code (outside the publish dir, as Netlify recommends)
│  ├─ agents.mts           # GET  /api/agents
│  ├─ chat.mts             # POST /api/chat (streaming); platform rate-limit rule 1
│  ├─ jobs.mts             # POST /api/jobs, GET /api/jobs/:id (2–3 s poll), GET /api/jobs[?agentId=] (recent, ≤ 20); no platform rule, Blobs counters
│  ├─ agent-run-background.mts  # POST /api/agent-run, background (`-background` suffix; up to 15 min); trusts only the job MAC
│  ├─ budget.mts           # GET /api/budget, POST /api/budget {creditsUsed}: credit estimate for Approve check #8 (D-004); Blobs counter
│  ├─ proposals.mts        # GET /api/proposals/:id, POST /api/proposals/:id/approve|reject; platform rule 2
│  └─ _lib/                # supabase-auth.ts (token + role), auth.ts (requireSuperAdmin), github.ts, allowlist.ts, agents.ts, ratelimit.ts
├─ supabase/               # migrations: profiles, trigger, RLS, revokes (D-007; git only)
├─ .claude/agents/*.md     # agent definitions (read by the Agent Console)
├─ tests/                  # unit (vitest), e2e + a11y (playwright)
└─ docs/                   # this research
```

There is no `session.mts`: sign-in moves to Supabase, so `/api/session` goes away ([D-007](decisions.md)). The auth pages `/auth/callback` (Google PKCE return only) and `/auth/confirm` (every email link: sign-up confirmation and the password-recovery landing) are static front-end routes, not Functions; these two are the only auth routes ([auth.md](architecture/auth.md) §7). Both are served from the one Vite entry `auth/index.html` at the repo root (built to `dist/auth/index.html`); nothing lives in `public/auth/`, because any file there would be served under `/auth/` and receive `?code=` or `token_hash`. Functions import only **types** from `src/**`.

Module rules: `api` and `score` import nothing from `ui` and touch no DOM; the score returns structured reasons and advisories (`src/types/forecast.ts`), and `src/copy` words them, so the D-002 wording rules live in one place. `src/types/` holds types only, plus `as const` code lists (`API_ERROR_STATUS`).

**Entry-reachable code is deny-listed (Ward's review F-01, High, decided 2026-12-15):** every JS/TS module that the `/auth/` or `/console/` entry can reach through its imports is on the console allow-list's DENY list (`src/auth/**`, `src/ui/auth/**`, `src/console/**`, `console/**`, `auth/**`, and anything they import). Those pages hold the lead's tokens and handle `?code=`/`token_hash`, so agent-editable code must never run there. JSON copy and CSS they load stay editable. A new import from these entries into an allowed module is a security change: move the module under a denied path or copy it there, and update `_lib/allowlist.ts` with Ward ([console rules](security/console-rules.md) §3).

## 3. Request flow

```text
Phone (PWA) ──HTTPS──▶ Netlify CDN: index.html, JS, CSS, manifest, sw.js, beaches.json
     │
     ├──HTTPS (CORS)──▶ api.open-meteo.com/v1/forecast         (keyless, per-user IP)
     ├──HTTPS (CORS)──▶ marine-api.open-meteo.com/v1/marine
     │
     ├──HTTPS (CORS)──▶ <ref>.supabase.co/auth/v1               (sign-in, publishable key; D-007)
     │
     └──/api/* (same origin, Authorization: Bearer <Supabase access token>)
              ──▶ Netlify Functions ──▶ <ref>.supabase.co  (JWKS; profiles.role read with the caller's token)
                        │            ──▶ api.anthropic.com  (ANTHROPIC_API_KEY)
                        │            └─▶ api.github.com     (GITHUB_TOKEN, one repo)
                        └─▶ Netlify Blobs (jobs, proposals, transcripts, rate-limit counters, audit)
GitHub commit on main ──▶ Netlify continuous deployment ──▶ new deploy ──▶ SW update prompt in installed apps
```

## 4. Netlify Functions facts that shape the design

From the Netlify **function configuration defaults** table (`/build/functions/configuration`):

| Setting | Default / limit | Configurable? |
|---|---|---|
| Memory | 1024 MB (up to 4096 MB on Credit-based Pro/Enterprise) | Yes |
| **Synchronous execution limit** | **60 s** | No |
| **Streaming** responses | **60 s** execution, **20 MB** response | No |
| **Scheduled** functions | **30 s** | No |
| **Background** functions | **15 min**; client gets an immediate **202**; on error, retry after 1 min, then after 2 min more | No |
| Buffered request/response payload | 6 MB (≈ 4.5 MB for binary, base64-encoded) | No |
| Background request/response payload | 256 KB | No |

Modern syntax (TypeScript, `.mts`): default export `(req: Request, context: Context) => Response`, with routing in the exported `config`:

```ts
import type { Config, Context } from "@netlify/functions";
export default async (req: Request, context: Context) => Response.json({ ok: true });
export const config: Config = {
  path: "/api/agents",
  method: "GET",
};
```

`agents.mts` gets no `rateLimit`: the Free plan's two code-based rules are already used by `chat.mts` and `proposals.mts` (below), and a rule here would be a third. Its limit is a Blobs counter (doc 04 §5.5).

- **Streaming:** return a `Response` whose body is a `ReadableStream` (e.g. `text/event-stream`).
- **Background:** `export const config = { background: true, path: "/api/agent-run" }` (the older `-background` filename suffix still works). Background functions **can't stream** and their return value is discarded, so write results somewhere (Blobs) and let the client poll.
- **Environment variables:** read with `process.env.NAME` (or `Netlify.env.get`). **Variables declared in `netlify.toml` are not available to Functions**: set secrets in the UI/CLI/API. Values up to 5,000 characters. **On the Free plan ([D-004](decisions.md)) variables can't be scoped:** every variable is visible to builds *and* Functions (scopes are Pro+).
- **Secrets Controller** (secret values are write-only, and **secret scanning fails the build** if a value appears in repo code or build output) is a **Personal+** feature and **not available on Free** ([D-004](decisions.md)). We replace it with **our own post-build scan** (`npm run build` ends with a script that fails if any secret env value or a known key prefix such as `sk-ant-` or `github_pat_` appears in `dist/`). Mark the variables secret if the plan is upgraded.
- **Rate limiting in code** (`config.rateLimit`) works on **all plans** for functions/edge functions/redirects; it aggregates per IP+domain; window up to **180 s**; enforcement can lag **up to 10 s**. The action is a 429 or a rewrite. Per-domain fair-share needs Enterprise. **The Free plan allows only 2 code-based rules per project** ([D-004](decisions.md)): rule 1 on `chat.mts` (`/api/chat`), rule 2 on `proposals.mts` (`/api/proposals/*`, including Approve). `jobs.mts` has none: it serves the 2–3 s poll, and enqueue is capped by Blobs counters. A rule lives in one Function's `config`, so it can't span two files. Every other limit is an app-level counter in Blobs.
  - A rule used to be on `/api/session`. With Supabase Auth ([D-007](decisions.md)) that route is gone, and Supabase's own Auth rate limits cover sign-in and sign-up.
  - Agreed in doc 04 §5.5 (option B); Penny confirms.
- **Region:** optional `region` per function; default is fine (the Anthropic and GitHub APIs are global).
- **Bundling files into a function:** `[functions] included_files = [".claude/agents/*.md"]` in `netlify.toml` lets `agents.mts` read the agent definitions at runtime (or generate `agents.json` at build time; see doc 04).

### Netlify Blobs (state store)

- `getStore(name)` from `@netlify/blobs`: site-wide key/value store shared across deploys; siteID/token are set automatically inside Functions. Methods include `set`, `setJSON`, `get(key, { type: "json" })`, `getWithMetadata`, `list`, `delete`; `set`/`setJSON` support conditional writes (`onlyIfNew`, `onlyIfMatch` with an ETag).
- **Consistency:** eventual by default (updates reach all edges **within 60 s**); opt into `consistency: "strong"` per store or per read. **Use strong consistency for jobs, proposals and rate-limit counters.**
- Limits: store name ≤ 64 bytes, key ≤ 600 bytes, object ≤ 5 GB. Default region `us-east-2`.
- `getDeployStore` is per-deploy (used by build plugins); we want `getStore` so jobs survive the redeploy that an approval triggers.

Stores we'll use: `jobs`, `proposals`, `conversations`, `ratelimit`, `audit`. No `sessions` store: sessions are Supabase's ([D-007](decisions.md)). Blobs stays the console's only data store; the only Supabase table is `public.profiles`.

## 5. `netlify.toml` (starting point)

```toml
[build]
  command = "npm run build"
  publish = "dist"

[functions]
  directory = "netlify/functions"
  node_bundler = "esbuild"
  included_files = [".claude/agents/*.md"]

# SPA-style fallback for the console route
[[redirects]]
  from = "/console/*"
  to = "/console/index.html"
  status = 200

# Auth landing: /auth/callback (Google PKCE) and /auth/confirm (email link), both built
# from the Vite entry auth/index.html. A 200 rewrite keeps ?code= / ?token_hash= (D-007).
[[redirects]]
  from = "/auth/*"
  to = "/auth/index.html"
  status = 200
```

**Headers live only in `public/_headers`, never in `[[headers]]`.** That file is a template with the placeholder `__SUPABASE_ORIGIN__`; the build renders it from `VITE_SUPABASE_URL` to `dist/_headers`, fails if the URL isn't exactly `https://<project-ref>.supabase.co`, and lints the result (Penny's `knowledge/netlify-engineer/examples/04-headers-and-csp`, tested in Chromium). Penny owns `public/_headers` and the final `netlify.toml`.

The CSP every block carries:

```text
default-src 'self'; connect-src 'self' https://api.open-meteo.com https://marine-api.open-meteo.com https://geocoding-api.open-meteo.com https://<project-ref>.supabase.co; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'
```

plus `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` and `Permissions-Policy: geolocation=(self), camera=(), microphone=()`. `base-uri 'none'` matches the web-app-security skill. Per path: `/assets/*` is `immutable`; `/sw.js` and `/manifest.webmanifest` are `no-cache`; `/auth/*` is `no-store` with `Referrer-Policy: no-referrer`.
- **No `/api/*` header block.** Netlify custom headers "apply only to files Netlify serves from our own backing store", not to Function responses, so every Function sets `Cache-Control: no-store` in code (<https://docs.netlify.com/manage/routing/headers/>).
- The redirect for `/auth/*` keeps the query: Netlify "automatically passes on all query string parameters to destination paths for redirects with `200`, `301`, and `302`" (<https://docs.netlify.com/manage/routing/redirects/redirect-options/#query-parameters>).

The CSP's `connect-src` deliberately lists only Open-Meteo hosts, our own origin and, with Supabase Auth ([D-007](decisions.md)), exactly one Supabase host: `https://<project-ref>.supabase.co` (Auth, JWKS and the Data API). No wildcard `*.supabase.co`. The browser never talks to Anthropic or GitHub.
- Continue with Google is a **top-level navigation** (our origin → Supabase → Google → back), not a `fetch`, so it needs no `connect-src` entry. Penny's browser test confirmed this.
- The Google button is our own HTML with a self-hosted logo, and there is no CAPTCHA script. So `script-src 'self'` stays as it is.
- `img-src 'self' data:` blocks a Google profile picture, so the UI shows no avatar ([auth.md](architecture/auth.md) §11).
- **Overlapping blocks (`/*` and `/auth/*`):** Netlify doesn't document how two matching blocks combine. Its headers page says only that values with the same field name in one block are "collapsed into one header". For `Referrer-Policy` the last recognised token wins (<https://www.w3.org/TR/referrer-policy/>). So every block repeats the full set, and Penny's example tests four combine modes (merge, collapse, first match, last match); in none does a path or a `code` leave in `Referer`. Confirm on a Deploy Preview with `curl -sI` (0 credits) before the first production deploy.
- With tokens in `localStorage`, this CSP and `textContent`-only rendering are the console's main defence against token theft ([`architecture/auth.md`](architecture/auth.md) §7).

## 6. Deploys

- **Continuous deployment:** connect the GitHub repo in Netlify; each push to `main` builds and publishes production, and PRs get **Deploy Previews**. An approved agent change committed to `main` therefore **redeploys automatically**, with no build hook needed.
- **Build hooks** (`POST https://api.netlify.com/build_hooks/{id}`, optional `trigger_branch`, `trigger_title`, `clear_cache`) are only needed to rebuild *without* a commit. Treat the hook URL as a secret.
- **Skipping deploys:** `[skip ci]` or `[skip netlify]` in a commit message skips the deploy. Agents must **not** add it to approved changes that change the app (the user expects the redeploy). On the Free plan every production deploy costs **15 of 300 monthly credits**, so docs-only commits should skip, and `netlify.toml` gets a `[build] ignore` command that stops the build (exit code 0) when only `docs/**`, `.claude/**`, `knowledge/**`, `supabase/**`, `*.md` or `tests/**` changed ([D-004](decisions.md), with the amendment note there). `supabase/**` holds migrations the lead runs in the Supabase dashboard; they don't change `dist/` or a Function.
- **Rollback:** Netlify keeps previous deploys; "Publish deploy" on an older one is the instant rollback if an approved change breaks production (rollbacks cost no credits). Also keep `git revert` available through the console (doc 04).
- **Approve commits straight to `main`** ([D-003](decisions.md)). There's no branch/PR/Deploy Preview step for console changes.

## 7. Environment variables

Scopes and the "secret" flag need Pro / Personal plans. On Free ([D-004](decisions.md)) every variable is visible to builds and Functions; the columns show the target settings after an upgrade.

| Name | Scope | Secret | Purpose |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | Functions | ✅ | Claude API. Our own key, so Netlify AI Gateway stays off (D-006) |
| `ANTHROPIC_BASE_URL` | — | — | **Must not be set** (D-006). Claude-calling Functions fail closed if it is |
| `GITHUB_TOKEN` | Functions | ✅ | Fine-grained PAT, this repo only, Contents R/W (doc 04) |
| `GITHUB_OWNER` | Functions | — | Repository owner, e.g. `jacobodgb99` |
| `GITHUB_REPO` | Functions | — | Repository name, `BeachDay` |
| `VITE_SUPABASE_URL` | Builds **and** Functions | — (public) | `https://<project-ref>.supabase.co`. Bundled into the browser **and** read by Functions (`process.env`), one source of truth (D-007) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Builds **and** Functions | — (public) | `sb_publishable_…`, safe to expose, limited by RLS. Functions fail closed (`500 misconfigured`) unless it is set and starts with `sb_publishable_` (D-007) |
| `JOB_HMAC_KEY` | Functions | ✅ | ≥ 32 random bytes; MACs the job identity at enqueue (D-007; [auth.md](architecture/auth.md) §8) |
| `GITHUB_READ_TOKEN` | Functions | ✅ | Fine-grained PAT, this repo, Contents **Read** only, for agent-job read tools (console rules, `docs/security/`). 90-day expiry and rotation reminder, like `GITHUB_TOKEN` ([D-005](decisions.md)) |
| `CONSOLE_COMMITS_ENABLED` | Functions | — | Kill switch: Approve commits only when `"true"` |
| ~~`CONSOLE_PASSWORD_HASH`~~ | — | — | **Removed** with Supabase Auth (D-007). Was the scrypt hash of the console password |
| ~~`SESSION_SECRET`~~ | — | — | **Removed** with Supabase Auth (D-007). Was the HMAC key for session cookies |
| `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, any `sb_secret_…` value | — | — | **Must never be set.** They bypass RLS. Every Function fails closed (`500 misconfigured`) if one is, the same pattern as `ANTHROPIC_BASE_URL` |
| `CLAUDE_MODEL_DEFAULT` | Functions | — | e.g. `claude-opus-5-5` |
| `AGENT_DAILY_TOKEN_BUDGET` | Functions | — | spend guardrail |

Set every variable in the Netlify UI/CLI, **not** `netlify.toml`: "Environment variables declared in a Netlify configuration file (`netlify.toml`) are not available to serverless functions". On Free, the two `VITE_SUPABASE_*` values reach both the build and Functions automatically. After a plan upgrade, scope them to **both**.
- **There is no branch variable.** Approve always commits to `main` ([D-003](decisions.md)), hard-coded in the approve Function, so no setting can point commits elsewhere (security-expert's recommendation).
- **Only two `VITE_*` variables may exist:** `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`, public by design. The build fails if any other `VITE_*` variable is set, because on Free every variable reaches the build and anything `VITE_` is published. It also fails if either value doesn't match its pattern (`https://<project-ref>.supabase.co`, `sb_publishable_…`).
- **The `dist/` scan** fails on `sb_secret_`, on a JWT whose payload has `"role":"service_role"`, and on the values of an **explicit named list**: `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `GITHUB_READ_TOKEN`, `JOB_HMAC_KEY`. Free has no "secret" flag, so the list is the control; a new secret is added to it in the same change. The scan passes `sb_publishable_…` and the project URL (Ward owns the patterns, Penny runs it; `knowledge/netlify-engineer/docs/environment-variables-and-ai-gateway.md`).

Use different values for Deploy Previews (Netlify supports per-context values). Regardless of values, the approve Function refuses to commit unless `context.deploy.context === "production"` ([D-003](decisions.md)).

## 8. Front-end data flow (forecast)

The forecast never waits for Supabase. `src/auth/` is loaded with a dynamic `import()` only when someone opens account or console UI. If Supabase is down or the Free project is paused, the app shows forecasts as usual and the console shows "Sign-in unavailable" (fail closed; [auth.md](architecture/auth.md) §12).

1. Load `beaches.json` → user picks a beach (remember it in `localStorage`; optional "nearest beach" via geolocation with permission).
2. Fire **two requests in parallel**: forecast (hourly + daily, `forecast_days=5`, imperial units, `timezone=America/New_York`) and marine (hourly `wave_height`, `sea_surface_temperature`, …, `length_unit=imperial`, `temperature_unit=fahrenheit`, at the beach's `marineLat/Lon`).
3. Normalise → join on `time` → `scoreHour` → best window per day (doc 01 §4).
   - **Far marine cell (decided 2026-12-15, the orchestrator; Isobel's default):** when the marine grid cell is more than ~10 km from the beach (`MarineSource.state === "far"`), the score **still uses** its waves and water temperature and adds a `marine_far` advisory with the distance ("marine data from ~X km away"). Only `null` values or a failed request drop waves/water and renormalise (`marine_missing`). This settles doc 01 §4.2 ("null or the cell is far away → drop") against §2.5 ("show a note") in favour of §2.5; doc 01 §4.2 needs the same wording (owner: Isobel). Code: `scoreDay` option `farMarine` (default `"use"`) in `src/score/score.ts`.
4. Render; cache the raw responses for offline (SW, doc 02 §3); show "Updated hh:mm" and Open-Meteo attribution.
5. Refresh on focus if data is more than 30 min old (Open-Meteo models update hourly to every few hours; there's no value in polling faster).
6. "Best beach today": one forecast request and one marine request with **comma-separated coordinates** for all beaches (returns an array) → rank by score.

## Sources

- Netlify Functions overview: <https://docs.netlify.com/build/functions/overview/> · Get started: <https://docs.netlify.com/build/functions/get-started/> · API (streaming, config, `rateLimit`): <https://docs.netlify.com/build/functions/api/>
- Function configuration and default limits: <https://docs.netlify.com/build/functions/configuration/>
- Background Functions: <https://docs.netlify.com/build/functions/background-functions/> · Scheduled Functions: <https://docs.netlify.com/build/functions/scheduled-functions/>
- Functions usage and billing: <https://docs.netlify.com/build/functions/usage-and-billing/>
- Environment variables: <https://docs.netlify.com/build/environment-variables/overview/> · in Functions: <https://docs.netlify.com/build/functions/environment-variables/> · Secrets Controller: <https://docs.netlify.com/build/environment-variables/secrets-controller/>
- Netlify Blobs: <https://docs.netlify.com/build/data-and-storage/netlify-blobs/>
- Rate limiting: <https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/>
- File-based configuration (`netlify.toml`): <https://docs.netlify.com/build/configure-builds/file-based-configuration/> · Headers: <https://docs.netlify.com/manage/routing/headers/> · Redirects: <https://docs.netlify.com/manage/routing/redirects/overview/>
- How credits work (Free plan: 300 credits, 15 per production deploy): <https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/> · Ignore builds: <https://docs.netlify.com/build/configure-builds/ignore-builds/>
- Build hooks: <https://docs.netlify.com/build/configure-builds/build-hooks/> · Manage deploys (skip/rollback): <https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/> · Deploy overview: <https://docs.netlify.com/deploy/deploy-overview/>
- Netlify docs index for agents: <https://docs.netlify.com/llms.txt> (append `.md` to any docs URL for Markdown)
- Open-Meteo terms (Netlify rate-limit note): <https://open-meteo.com/en/terms>
- Supabase (D-007): API keys <https://supabase.com/docs/guides/api/api-keys> · JWTs and JWKS <https://supabase.com/docs/guides/auth/jwts> · Redirect URLs <https://supabase.com/docs/guides/auth/redirect-urls> · Auth rate limits <https://supabase.com/docs/guides/auth/rate-limits> · Production checklist (Free-plan pausing) <https://supabase.com/docs/guides/deployment/going-into-prod>. All further sources are in [`architecture/auth.md`](architecture/auth.md).
