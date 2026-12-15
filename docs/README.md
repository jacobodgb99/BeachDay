# Beach Day: research docs

**Beach Day** is a mobile-first, installable web app (PWA) on Netlify. You pick a South Florida beach and see whether today and the next few days are good beach days. The score comes from the free, keyless **Open-Meteo** Forecast and Marine APIs. The app also has an **Agent Console**: a page where the project lead can chat with the project's agents (`.claude/agents`) and approve the code changes they propose. Approved changes are committed to GitHub, and Netlify redeploys.

[D-007](decisions.md) (**Accepted** by the lead on 2026-12-14) replaces the console's old password gate with **Supabase Auth**: people sign in with email and password or Continue with Google, but only a `super_admin` can use the console. It is designed, not built yet. Still open for the lead: MFA for `super_admin` (L2), a separate console origin (L3), whether sign-up is open to everyone (L4) and the minimum password length (L5). Design: [`architecture/auth.md`](architecture/auth.md) (§15 lists the open items).

These docs are the shared context for the team of expert agents that will build the app. Read this page first, then the file for your area.

| # | Doc | Read it if you're building… |
|---|---|---|
| 01 | [Use case, data and the beach-day score](01-use-case-and-beach-score.md) | forecast UI, scoring, beach list, copy |
| 02 | [PWA installability (iPhone and Android) and when to use Capacitor](02-pwa-installability.md) | manifest, icons, service worker, offline, install UX |
| 03 | [Architecture: static Netlify site + Functions](03-architecture.md) | repo layout, `netlify.toml`, functions, Blobs, env vars, deploys |
| 04 | [Agent Console: chat, proposals, approve → commit → redeploy, security](04-agent-console.md) | console UI, Claude API functions, GitHub commits, auth, rate limits, long jobs |
| 05 | [Testing and accessibility](05-testing-and-accessibility.md) | tests, CI, WCAG 2.2 AA, device checks |
| — | [Architecture notes](architecture/) (start with [auth](architecture/auth.md)) | sign-in, tokens, roles, Functions guard, env vars, setup the lead does (D-007) |
| — | [Security](security/) (threat model, console rules, reviews) | anything touching `/api/*`, secrets, the allow-list or Approve |
| — | [UX design](design/ux/) (e.g. auth flows, states and copy) | screens, states, copy and accessibility |
| — | [Plans](plan/) (task boards per phase) | what is being worked on, by whom, and what's left |
| — | [Expert roster (agents and skills)](expert-roster.md) | setting up the agent team, ownership, who to ask |
| — | [Agent brains (names, models, personalities)](agent-brains.md) | which model each agent runs on and why, and who they are |
| — | [**Decision log**](decisions.md) | everyone: decisions here override the docs above |

## Key decisions (TL;DR)

1. **The browser calls Open-Meteo directly** (CORS `*`, no key, per-IP free limits of 600/min, 5,000/h and 10,000/day, non-commercial). Open-Meteo's terms warn that apps on Netlify get rate-limited sooner when calls come from shared server IPs. Show "Weather data by Open-Meteo.com" (CC BY 4.0).
2. **Score from hourly data in the daytime beach window**, not from 24 h daily aggregates: rain 25 %, air comfort 20 %, wind 15 %, waves 15 %, water temperature 15 %, sky 10 %. Hard caps for thunderstorms (WMO 95–99), gusts and high surf. UV and heat are **advisories** based on EPA and NWS scales. Labels: Great ≥ 80, Good 60–79, Fair 40–59, Poor < 40. The thresholds are product choices; tune them.
3. **No rip-current data in Open-Meteo** (`rip_current_risk` returns a 400). **Decided ([D-002](decisions.md)): no proxy; link out to the National Weather Service**, and never say "safe to swim".
4. **Marine grid cells can be far from the beach.** For Fort Lauderdale the API snapped to a cell about 18 km away, and `cell_selection=nearest` returned `null`. Each beach needs hand-checked offshore marine coordinates, a distance check at runtime, and handling for `null` values.
5. **A PWA is enough for v1.** Android (Chrome with Google Mobile Services, Samsung Internet) installs a real WebAPK. iOS 16.4+ uses Share → Add to Home Screen in Safari, Chrome, Edge or Firefox, with no install prompt API. A manifest with 192 and 512 px icons is required; a service worker is not required to install but is needed for offline. Use **Capacitor** only for App Store presence, widgets, background tasks, or iOS push for users who won't add the app to their Home Screen.
6. **Netlify Function limits shape the console:** synchronous and **streaming** functions get 60 s, **background** functions get 15 min (immediate 202, retried on error), scheduled functions get 30 s. So chat streams through a 60 s function, and change jobs run in a background function that writes progress to **Netlify Blobs** (strong consistency) while the UI polls.
7. **Security for the Agent Console:**
   - **Accepted in [D-007](decisions.md)** (2026-12-14): **Supabase Auth** replaces the earlier password gate (a scrypt hash, an HttpOnly SameSite=Strict cookie and a lockout after failed logins).
     - Every `/api/*` call carries a Supabase access token. The Function verifies it (ES256, JWKS) **and** reads the role from `public.profiles` with the caller's own token. Only `super_admin` passes.
     - Approve first refuses anything outside the production deploy context or while the kill switch is off, before any token work; then it also checks the session with the Auth server and asks for a recent sign-in.
     - Refusals carry only contract codes, such as `403 not_super_admin` and `500 misconfigured`.
     - Only the project URL and the publishable key are used. A Supabase secret key is never set, and Functions fail closed if one is.
     - Details: [`architecture/auth.md`](architecture/auth.md).
   - Secrets only in Netlify environment variables, never in the browser. On the **Free plan** ([D-004](decisions.md)) there are no scopes or secret scanning, so our own post-build scan fails any build whose output contains them.
   - A **fine-grained GitHub PAT** ([D-005](decisions.md)) limited to `BeachDay`, with Contents read/write only, no Workflows permission, and an expiry date.
   - A server-enforced **path allow-list**. Agents can't touch `netlify/**`, `netlify.toml`, `package*.json`, `.github/**`, `.claude/**`, `_headers` or `sw.js`.
   - The model **never commits**. A human approves the diff, and the server checks it again before committing.
   - Netlify `rateLimit` (2 rules on Free), app-level limits in Blobs, a daily token budget, and a **Netlify credit budget**: Free is 300 credits/month with a hard stop, and each approved change is a 15-credit production deploy.
8. **Claude API:** the TypeScript SDK runs in Functions, with `claude-opus-5-5` as the default.
   - Thinking is always adaptive; set `output_config.effort` explicitly (low for chat, high for jobs).
   - Forced `tool_choice` returns a 400 on current models, so use `auto` with `strict` tools.
   - Handle `stop_reason: "refusal"`; the server-side fallback is opted in.
   - Prompt caching keeps agent system prompts cheap.
9. **Commits go straight to `main`** ([D-003](decisions.md)) and use the Git Data API: one atomic commit, a fast-forward-only ref update, and stale-proposal detection. Netlify's continuous deployment redeploys the new commit, and the console detects it through `/version.json`.
10. **Quality bar:** WCAG 2.2 AA (24 px minimum targets, focus not obscured, no drag-only controls, accessible login), plus Vitest, Playwright and axe tests, and real-device checks on an iPhone and an Android phone.

## Decisions

See the [decision log](decisions.md): D-001 PWA + static + Functions only · D-002 no rip-current proxy, link to NWS · D-003 Approve commits straight to `main` · D-004 Netlify Free plan · D-005 fine-grained PAT · D-006 Claude billed directly to Anthropic · **D-007 Supabase Auth replaces the console password gate (Accepted 2026-12-14; amends D-001 and D-004; lead questions L2–L5 still open)**.

## Open questions for the team

- Should the Agent Console be in the same Netlify site (current plan) or on its own origin? This is now lead decision **L3** in [`architecture/auth.md`](architecture/auth.md) §15 (the security expert recommends its own origin; on the Free plan a second site shares the same 300 credits).
- Spanish localisation in v1 or v2?
- Final beach list and its checked marine coordinates (doc 01 §5).

## How this research was done

- **Date:** 2026-12-10.
- **Official docs read:**
  - Open-Meteo: forecast, marine, geocoding, terms, pricing and licence pages
  - MDN PWA guides: installability, manifest, service workers, caching, install prompt, icons
  - WebKit blog: iOS Web Push and storage policy
  - Chrome and web.dev
  - Capacitor docs
  - Netlify docs: Functions overview/API/configuration, Background and Scheduled Functions, environment variables, Secrets Controller, Blobs, rate limiting, password protection, build hooks, deploys
  - Claude API docs: models, Messages, streaming, tool use, errors, rate limits, prompt caching, effort, structured outputs
  - Claude Code subagent docs
  - GitHub REST docs: contents, git trees/commits/refs, fine-grained PATs, rate limits, best practices, rulesets
  - W3C WCAG 2.2
  - 2026-12-11, for D-007 (then proposed, accepted 2026-12-14): Supabase Auth docs (JWTs, signing keys, sessions, PKCE, redirect URLs, Google login, identities, rate limits, SMTP, API keys, MFA, managing user data, RLS) and the supabase-js reference. Sources are in [`architecture/auth.md`](architecture/auth.md)
- **Safety thresholds** came from web searches of EPA, NWS, CDC and Florida DEP pages, listed in doc 01's sources. The NWS API (`api.weather.gov`) was not reachable from the research environment; its details are marked "to verify".
- **Live checks:** Open-Meteo calls (units, multi-location requests, CORS and rate-limit headers, the invalid `rip_current_risk` variable, grid snapping) were run against the real API.
