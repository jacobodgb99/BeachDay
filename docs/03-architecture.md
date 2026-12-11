# 03 — Architecture: static Netlify site + Netlify Functions

> Audience: every builder agent. This is the shared map. Researched 2026-12-10 from docs.netlify.com (Functions, configuration defaults, Background Functions, Blobs, environment variables, Secrets Controller, rate limiting, build hooks, deploys).

## 1. Principles

1. **Static first.** The forecast UI is plain static files served from Netlify's CDN. No server is needed to show a forecast.
2. **The browser calls Open-Meteo directly.** Open-Meteo is keyless, sends `access-control-allow-origin: *`, and its free-tier limits are **per IP**; its terms warn that apps on **Netlify** "might be rate-limited earlier than expected" because many sites share egress IPs. Calling it from Functions would funnel every user through Netlify's IPs and cost function invocations. (See `01-use-case-and-beach-score.md` §2.4.)
3. **Functions only for things that need a secret or server trust:** the Agent Console (Claude API key, GitHub token, password check). Nothing else: rip-current info is an external link to the NWS, not a proxy ([D-002](decisions.md)).
4. **No secrets in the browser, ever.** Keys live in Netlify environment variables scoped to **Functions** and marked **secret**.
5. **Framework-light.** Vite + TypeScript with no UI framework (or a tiny one such as Preact) keeps the bundle small for phones and makes a later Capacitor wrap trivial. A heavy SSR framework isn't needed.

## 2. Repository layout (proposal)

```text
/
├─ netlify.toml
├─ package.json            # vite, typescript, vitest, playwright, @axe-core/playwright, @netlify/functions, @netlify/blobs, @anthropic-ai/sdk
├─ index.html              # app shell (forecast UI)
├─ console/index.html      # Agent Console UI (separate entry, gated)
├─ public/
│  ├─ manifest.webmanifest
│  ├─ sw.js
│  ├─ _headers             # security headers, cache rules
│  ├─ icons/…
│  └─ data/beaches.json
├─ src/
│  ├─ api/openMeteo.ts     # URL builders + fetch + normalisation (imperial units)
│  ├─ score/score.ts       # pure scoring (doc 01 §4)
│  ├─ ui/…                 # views: beach picker, today card, 5-day strip, hourly chart, details
│  └─ console/…            # Agent Console front-end
├─ netlify/functions/      # server code (outside the publish dir, as Netlify recommends)
│  ├─ agents.mts           # GET  /api/agents
│  ├─ session.mts          # POST /api/session (login) / DELETE (logout)
│  ├─ chat.mts             # POST /api/chat (streaming)
│  ├─ jobs.mts             # POST /api/jobs (enqueue), GET /api/jobs/:id (poll)
│  ├─ agent-run.mts        # background: true (long agent jobs, up to 15 min)
│  ├─ proposals.mts        # GET /api/proposals/:id, POST /api/proposals/:id/approve|reject
│  └─ _lib/                # auth.ts, github.ts, allowlist.ts, agents.ts, ratelimit.ts
├─ .claude/agents/*.md     # agent definitions (read by the Agent Console)
├─ tests/                  # unit (vitest), e2e + a11y (playwright)
└─ docs/                   # this research
```

## 3. Request flow

```text
Phone (PWA) ──HTTPS──▶ Netlify CDN: index.html, JS, CSS, manifest, sw.js, beaches.json
     │
     ├──HTTPS (CORS)──▶ api.open-meteo.com/v1/forecast         (keyless, per-user IP)
     ├──HTTPS (CORS)──▶ marine-api.open-meteo.com/v1/marine
     │
     └──/api/* (same origin, cookie)──▶ Netlify Functions ──▶ api.anthropic.com  (ANTHROPIC_API_KEY)
                                              │            └─▶ api.github.com     (GITHUB_TOKEN, one repo)
                                              └─▶ Netlify Blobs (sessions, jobs, proposals, rate-limit counters)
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
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
```

- **Streaming:** return a `Response` whose body is a `ReadableStream` (e.g. `text/event-stream`).
- **Background:** `export const config = { background: true, path: "/api/agent-run" }` (the older `-background` filename suffix still works). Background functions **can't stream** and their return value is discarded, so write results somewhere (Blobs) and let the client poll.
- **Environment variables:** read with `process.env.NAME` (or `Netlify.env.get`). **Variables declared in `netlify.toml` are not available to Functions**: set secrets in the UI/CLI/API. Values up to 5,000 characters. **On the Free plan ([D-004](decisions.md)) variables can't be scoped:** every variable is visible to builds *and* Functions (scopes are Pro+).
- **Secrets Controller** (secret values are write-only, and **secret scanning fails the build** if a value appears in repo code or build output) is a **Personal+** feature and **not available on Free** ([D-004](decisions.md)). We replace it with **our own post-build scan** (`npm run build` ends with a script that fails if any secret env value or a known key prefix such as `sk-ant-` or `github_pat_` appears in `dist/`). Mark the variables secret if the plan is upgraded.
- **Rate limiting in code** (`config.rateLimit`) works on **all plans** for functions/edge functions/redirects; it aggregates per IP+domain; window up to **180 s**; enforcement can lag **up to 10 s**. The action is a 429 or a rewrite. Per-domain fair-share needs Enterprise. **The Free plan allows only 2 code-based rules per project** ([D-004](decisions.md)): one on `/api/session`, one on the Function that serves `/api/chat` and `/api/jobs`. Every other limit is an app-level counter in Blobs.
- **Region:** optional `region` per function; default is fine (the Anthropic and GitHub APIs are global).
- **Bundling files into a function:** `[functions] included_files = [".claude/agents/*.md"]` in `netlify.toml` lets `agents.mts` read the agent definitions at runtime (or generate `agents.json` at build time; see doc 04).

### Netlify Blobs (state store)

- `getStore(name)` from `@netlify/blobs`: site-wide key/value store shared across deploys; siteID/token are set automatically inside Functions. Methods include `set`, `setJSON`, `get(key, { type: "json" })`, `getWithMetadata`, `list`, `delete`; `set`/`setJSON` support conditional writes (`onlyIfNew`, `onlyIfMatch` with an ETag).
- **Consistency:** eventual by default (updates reach all edges **within 60 s**); opt into `consistency: "strong"` per store or per read. **Use strong consistency for jobs, proposals and rate-limit counters.**
- Limits: store name ≤ 64 bytes, key ≤ 600 bytes, object ≤ 5 GB. Default region `us-east-2`.
- `getDeployStore` is per-deploy (used by build plugins); we want `getStore` so jobs survive the redeploy that an approval triggers.

Stores we'll use: `sessions`, `jobs`, `proposals`, `ratelimit`, `audit`.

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

[[headers]]
  for = "/*"
  [headers.values]
    Content-Security-Policy = "default-src 'self'; connect-src 'self' https://api.open-meteo.com https://marine-api.open-meteo.com https://geocoding-api.open-meteo.com; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    X-Content-Type-Options = "nosniff"
    Referrer-Policy = "strict-origin-when-cross-origin"
    Permissions-Policy = "geolocation=(self), camera=(), microphone=()"

[[headers]]
  for = "/sw.js"
  [headers.values]
    Cache-Control = "no-cache"

[[headers]]
  for = "/api/*"
  [headers.values]
    Cache-Control = "no-store"
```

The CSP's `connect-src` deliberately lists only Open-Meteo hosts and our own origin: the browser never talks to Anthropic or GitHub.

## 6. Deploys

- **Continuous deployment:** connect the GitHub repo in Netlify; each push to `main` builds and publishes production, and PRs get **Deploy Previews**. An approved agent change committed to `main` therefore **redeploys automatically**, with no build hook needed.
- **Build hooks** (`POST https://api.netlify.com/build_hooks/{id}`, optional `trigger_branch`, `trigger_title`, `clear_cache`) are only needed to rebuild *without* a commit. Treat the hook URL as a secret.
- **Skipping deploys:** `[skip ci]` or `[skip netlify]` in a commit message skips the deploy. Agents must **not** add it to approved changes that change the app (the user expects the redeploy). On the Free plan every production deploy costs **15 of 300 monthly credits**, so docs-only commits should skip, and `netlify.toml` gets a `[build] ignore` command that stops the build (exit code 0) when only `docs/**`, `.claude/**`, `*.md` or `tests/**` changed ([D-004](decisions.md)).
- **Rollback:** Netlify keeps previous deploys; "Publish deploy" on an older one is the instant rollback if an approved change breaks production (rollbacks cost no credits). Also keep `git revert` available through the console (doc 04).
- **Approve commits straight to `main`** ([D-003](decisions.md)). There's no branch/PR/Deploy Preview step for console changes.

## 7. Environment variables

Scopes and the "secret" flag need Pro / Personal plans. On Free ([D-004](decisions.md)) every variable is visible to builds and Functions; the columns show the target settings after an upgrade.

| Name | Scope | Secret | Purpose |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | Functions | ✅ | Claude API. Our own key, so Netlify AI Gateway stays off (D-006) |
| `ANTHROPIC_BASE_URL` | — | — | **Must not be set** (D-006). Claude-calling Functions fail closed if it is |
| `GITHUB_TOKEN` | Functions | ✅ | Fine-grained PAT, this repo only, Contents R/W (doc 04) |
| `GITHUB_REPO` | Functions | — | `jacobodgb99/BeachDay` |
| `GITHUB_BRANCH` | Functions | — | `main` |
| `CONSOLE_PASSWORD_HASH` | Functions | ✅ | scrypt/argon2 hash of the console password (never the plain text) |
| `SESSION_SECRET` | Functions | ✅ | HMAC key for session cookies |
| `CLAUDE_MODEL_DEFAULT` | Functions | — | e.g. `claude-opus-5-5` |
| `AGENT_DAILY_TOKEN_BUDGET` | Functions | — | spend guardrail |

Use different values for Deploy Previews (Netlify supports per-context values). Regardless of values, the approve Function refuses to commit unless `context.deploy.context === "production"` ([D-003](decisions.md)).

## 8. Front-end data flow (forecast)

1. Load `beaches.json` → user picks a beach (remember it in `localStorage`; optional "nearest beach" via geolocation with permission).
2. Fire **two requests in parallel**: forecast (hourly + daily, `forecast_days=5`, imperial units, `timezone=America/New_York`) and marine (hourly `wave_height`, `sea_surface_temperature`, …, `length_unit=imperial`, `temperature_unit=fahrenheit`, at the beach's `marineLat/Lon`).
3. Normalise → join on `time` → `scoreHour` → best window per day (doc 01 §4).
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
