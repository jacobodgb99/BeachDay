# BeachDay

BeachDay: an installable web app built and maintained by a Claude Code agent team, with an Agent Console in the deployed app.

You pick a South Florida beach and see whether today and the next few days are good beach days, scored from the free Open-Meteo forecast and marine APIs. Each beach links to the National Weather Service rip-current forecast (D-002): the app never says "safe to swim". The Agent Console lets the project lead chat with the agents and approve their code changes, which are committed to GitHub and redeployed by Netlify.

Read first: [`CLAUDE.md`](CLAUDE.md) · [`docs/README.md`](docs/README.md) · [`docs/decisions.md`](docs/decisions.md) (overrides every other doc).

## Pages

| Path | What |
|---|---|
| `/` | Forecast app (installable PWA, offline fallback) |
| `/console/` | Agent Console (sign in with Supabase Auth, `super_admin` only) |
| `/how-it-works/` | How the score and the app work |
| `/resources/` | Every link the project relies on |
| `/guide/` | Step-by-step setup and deploy guide |
| `/auth/callback`, `/auth/confirm` | Sign-in landing pages (Google return, email links), one entry `auth/index.html` |
| `/version.json` | Which commit is live |

## Local development

Node 22 and npm 10. Dependencies are pinned exactly and the lockfile is committed.

```bash
npm ci                                   # install from package-lock.json
BEACHDAY_LOCAL_BUILD=1 npm run build     # env check, typecheck, vite build, dist/_headers, version.json, dist/ secret scan
npm run dev                              # Vite dev server (http://localhost:5173)
npm run preview                          # serve the built dist/ (http://localhost:4173)
npm run netlify:dev -- --offline --no-open   # serves dist/ + Functions + redirects + Blobs on http://localhost:8888 (build first)
npm test                                 # Vitest unit tests
npm run test:e2e                         # Playwright (Chromium), traces off
npm run typecheck                        # tsc for src, Functions and the root configs
```

- `BEACHDAY_LOCAL_BUILD=1` lets a local build run without the two Supabase public variables (sign-in then does not work, and the fake `dist/_headers` must never be deployed). It is refused on Netlify. To sign in locally, export `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for a development project.
- `npm run netlify:dev` runs `npx --yes netlify-cli@27.29.0 dev`: the CLI is not a dependency (it is large). The first run downloads it.
- `netlify dev` serves the **built `dist/`** (`[dev] framework = "#static"` in `netlify.toml`), so run `BEACHDAY_LOCAL_BUILD=1 npm run build` first and **restart** it after every rebuild (it reads `dist/_headers` only at start). Use `npm run dev` for hot reload. Locally you can check the CSP (with your Supabase origin), HSTS, the `/auth/*` and `/console/*` rewrites, `/version.json`, `GET /api/agents` giving 401 and `POST /api/agent-run` giving 202 (a background route answers 202 at once; the MAC check runs inside). You cannot check `Cache-Control` here (the CLI's static server sets `public, max-age=0` itself), so confirm `no-cache` on `/sw.js` and `no-store` on `/console/` and `/auth/*` on a Deploy Preview (0 credits).
- If your shell sets `NODE_OPTIONS=--use-openssl-ca` (some sandboxes do), Functions fail with a 500 "invalid NODE_OPTIONS": start it with `env -u NODE_OPTIONS -u ANTHROPIC_BASE_URL npm run netlify:dev -- --offline --no-open`. The CLI also (re)writes its `netlify-*` skills into `.claude/skills/` on start; run `git status` afterwards and do not commit a diff there.
- A local shell that sets `ANTHROPIC_BASE_URL` (some proxies do) fails a normal build on purpose (D-006). Use `BEACHDAY_LOCAL_BUILD=1` or `env -u ANTHROPIC_BASE_URL`.
- Keep real values in an untracked `.env` (git-ignored) or in your shell, never in a file that is committed.

## Deploy on Netlify (Free plan)

Free plan limits (D-004): **300 credits a month**, a hard cap that pauses every site at 0. A production deploy costs **15 credits**. Deploy Previews, branch deploys, failed builds and rollbacks cost 0. Batch changes into one deploy.

Build settings come from [`netlify.toml`](netlify.toml): command `npm run build`, publish `dist`, Functions in `netlify/functions`, Node 22. Do not set them in the Netlify UI. [`public/_headers`](public/_headers) is the only place for headers, and rate-limit rules live in the Function files.

1. **Supabase and Google first** (the lead, in the dashboards, about an hour). Follow [`/guide/`](guide/index.html) and [`docs/architecture/auth.md`](docs/architecture/auth.md) §14: create the project, an ES256 signing key, 900 s sessions, exactly two Redirect URLs (`<origin>/auth/callback` and `<origin>/auth/confirm`, no wildcard), the Google web client, custom SMTP and the two email templates. Copy the project URL and the **publishable** key. Never create or copy a secret or `service_role` key.
2. **Run the migration** [`supabase/migrations/20261214202923_profiles.sql`](supabase/migrations/20261214202923_profiles.sql) in the Supabase SQL editor (creates `profiles`, the sign-up trigger, Row Level Security and the revokes).
3. **Create the Netlify site:** Add new project, Import from Git, pick this GitHub repo and the `main` branch. On the configure screen open the environment variables and **add them before the first deploy** (table below). Choose the site name there: it decides the production origin you put in Supabase's Site URL and Redirect URLs. A first build with a missing variable fails at `check-env` and costs 0 credits, so a mistake here is cheap.
4. **First production deploy: 15 credits.** Watch the log for `check-env: ok`, `render-headers: wrote dist/_headers` and `scan-dist: dist/ is clean`, and for exactly two rate-limit rules in post-processing.
5. **Promote your own account, once:** open `/console/`, sign up and confirm, then in the Supabase SQL editor run `update public.profiles set role = 'super_admin' where id = '<your auth.users uuid>';`. Only the lead can do this.
6. **Smoke test** (no credentials needed): `/version.json` shows the commit; `/` loads and a forecast shows a score, attribution and the NWS link; `GET /api/agents` without a token returns **401** with `cache-control: no-store` (a **500** means a forbidden variable or a wrong Supabase pair, a **503** means Supabase is paused); `curl -sI <origin>/auth/callback?code=x` shows the CSP, `Strict-Transport-Security`, `cache-control: no-store` and `referrer-policy: no-referrer`; `curl -sI <origin>/sw.js` shows `no-cache`; `curl -sI <origin>/console/` shows `no-store`. Run the `/auth/callback` and `/console/` checks on the first **Deploy Preview** (0 credits) before the production deploy: Netlify does not document whether the `/auth/*` and `/console/*` header blocks apply to a request answered by the 200 rewrite to `index.html`, so confirm it there. If the `/auth/*` block is missing from the response, tell the netlify-engineer.
7. **Later commits:** pushes to `main` deploy. `[build] ignore` (`scripts/ignore-build.sh`) skips the build when only `docs/**`, `.claude/**`, `knowledge/**`, `supabase/**`, `tests/**` or `*.md` changed, so those commits cost 0 credits. Add `[skip netlify]` to a docs-only commit as well when you want to be sure; never to a commit that changes the app.
8. **Rollback:** Netlify, Deploys, a previous good deploy, "Publish deploy". It is instant and free. The next Git-triggered deploy overwrites a rolled-back version, so fix forward or revert before pushing.

The console's agent definitions, skills and knowledge notes are bundled into the Functions at deploy time (`included_files`). A change to an agent's instructions, a skill or a knowledge note does not deploy by itself (`[build] ignore`), so it reaches the console, and any agent chat or job that uses it, only at the **next app deploy**. Until then the console shows the snapshot of the last deploy that built.

### Turning commits on (Approve)

Approve commits straight to `main` (D-003) and stays **off** until the security expert's release gate passes (MFA for `super_admin`, a separate console origin; see `docs/security/`). To switch it on, after that gate and a passing smoke test: create the fine-grained token (this repo only, Contents read and write, no Workflows, 90-day expiry, D-005), add it as `GITHUB_TOKEN`, add `GITHUB_OWNER` and `GITHUB_REPO`, then set `CONSOLE_COMMITS_ENABLED` to exactly `true`. Approve also requires the production deploy context and a sign-in within 10 minutes. To switch it off, delete the variable or set it to anything else. Rotate both GitHub tokens every 90 days.

## Environment variables

Set every variable in the Netlify UI (Site configuration, Environment variables), **not** in `netlify.toml`: variables declared there are not visible to Functions. On the Free plan there are no scopes, so every variable is visible to the build and to every Function. That is why the build never prints env values and `npm run build` ends with a scan of `dist/` for secret values.

| Name | Required | Secret | Read by | Format (example, not a real value) |
|---|---|---|---|---|
| `VITE_SUPABASE_URL` | yes | no, public by design | the build (bundled into the browser), all Functions | `https://abcdefghijklmnopqrst.supabase.co` (exactly this shape: no path, no trailing slash, no custom domain) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | yes | no, public by design | the build, all Functions | `sb_publishable_xxxxxxxxxxxxxxxxxxxxxx` |
| `ANTHROPIC_API_KEY` | yes, for chat and jobs | yes | `chat`, `agent-run-background` (`_lib/claude.ts`) | `sk-ant-...` (our own key: Claude usage is billed by Anthropic, not Netlify, D-006) |
| `JOB_HMAC_KEY` | yes, for jobs | yes | `jobs`, `agent-run-background` | 32 or more random bytes, for example `openssl rand -hex 32` |
| `GITHUB_READ_TOKEN` | yes, for jobs | yes | `agent-run-background` | fine-grained token, this repo only, Contents **read-only**, 90 days: `github_pat_...` |
| `GITHUB_TOKEN` | only when commits are on | yes | `proposals` (Approve) only | fine-grained token, this repo only, Contents read and write, no Workflows, 90 days: `github_pat_...` |
| `GITHUB_OWNER` | yes, for GitHub calls | no | `proposals`, `agent-run-background` | the account or organisation, for example `my-account` |
| `GITHUB_REPO` | yes, for GitHub calls | no | same | the repository name only, for example `BeachDay` (no `owner/` prefix) |
| `CONSOLE_COMMITS_ENABLED` | no | no | `proposals` (Approve kill switch) | exactly `true` to allow commits; unset means off |
| `AGENT_DAILY_TOKEN_BUDGET` | no | no | `chat`, `jobs` (`_lib/claude.ts`) | a non-negative integer, for example `500000`; unset uses the built-in default; a bad value means 0 (fail closed) |
| `CLAUDE_MODEL_DEFAULT` | no | no | not read by any Function today (each agent's `model:` picks its model) | `claude-opus-5-5`; listed in docs/03 §7 |

Set automatically by Netlify and used by the build: `COMMIT_REF`, `BRANCH`, `CONTEXT`, `DEPLOY_ID` (written to `/version.json`) and `NETLIFY`. Not read from the environment: the branch (Approve always commits to `main`).

### Must never be set (the build and every Function fail closed)

- Any name matching `/(^|_)SERVICE_(ROLE|KEY)|^(VITE_|NEXT_PUBLIC_)?SUPABASE_.*(SECRET|JWT|SERVICE)/i`, **even with an empty value**: `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_KEY`, `SUPABASE_JWT_SECRET`.
- Any variable whose value contains `sb_secret_` or is a JWT whose payload says `service_role`.
- Any `VITE_*` variable other than the two public ones (Vite publishes every one of them).
- `ANTHROPIC_BASE_URL`, even empty (it would send Claude traffic through Netlify AI Gateway and bill it in credits, D-006).
- `BEACHDAY_LOCAL_BUILD` on Netlify.
- Retired by D-007, delete them once the new build has passed its smoke test: `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`.

A Function that finds one of these answers `500 misconfigured` and logs only the variable names. In the Supabase dashboard, delete any secret key and disable the legacy `anon` and `service_role` keys.

## Security notes

- Secrets live only in Netlify environment variables and are used only in Functions. Nothing secret goes in the browser, `dist/` or a `VITE_*` variable.
- Strict CSP (`script-src 'self'`, `style-src 'self'`): no inline scripts or style attributes in HTML.
- `netlify/**`, `netlify.toml`, `package*.json`, `.github/**`, `.claude/**`, `public/sw.js` and `public/_headers` change only through git with human review, never through the console.
- Protect the Netlify, GitHub, Supabase and Google accounts with MFA: they are part of the secrets' perimeter.
