# Beach Day: research docs

**Beach Day** is a mobile-first, installable web app (PWA) on Netlify. You pick a South Florida beach and see whether today and the next few days are good beach days. The score comes from the free, keyless **Open-Meteo** Forecast and Marine APIs. The app also has an **Agent Console**: a password-protected page where the user can chat with the project's agents (`.claude/agents`) and approve the code changes they propose. Approved changes are committed to GitHub, and Netlify redeploys.

These docs are the shared context for the team of expert agents that will build the app. Read this page first, then the file for your area.

| # | Doc | Read it if you're building… |
|---|---|---|
| 01 | [Use case, data and the beach-day score](01-use-case-and-beach-score.md) | forecast UI, scoring, beach list, copy |
| 02 | [PWA installability (iPhone and Android) and when to use Capacitor](02-pwa-installability.md) | manifest, icons, service worker, offline, install UX |
| 03 | [Architecture: static Netlify site + Functions](03-architecture.md) | repo layout, `netlify.toml`, functions, Blobs, env vars, deploys |
| 04 | [Agent Console: chat, proposals, approve → commit → redeploy, security](04-agent-console.md) | console UI, Claude API functions, GitHub commits, auth, rate limits, long jobs |
| 05 | [Testing and accessibility](05-testing-and-accessibility.md) | tests, CI, WCAG 2.2 AA, device checks |
| — | [Expert roster (agents and skills)](expert-roster.md) | setting up the agent team, ownership, who to ask |

## Key decisions (TL;DR)

1. **The browser calls Open-Meteo directly** (CORS `*`, no key, per-IP free limits of 600/min, 5,000/h and 10,000/day, non-commercial). Open-Meteo's terms warn that apps on Netlify get rate-limited sooner when calls come from shared server IPs. Show "Weather data by Open-Meteo.com" (CC BY 4.0).
2. **Score from hourly data in the daytime beach window**, not from 24 h daily aggregates: rain 25 %, air comfort 20 %, wind 15 %, waves 15 %, water temperature 15 %, sky 10 %. Hard caps for thunderstorms (WMO 95–99), gusts and high surf. UV and heat are **advisories** based on EPA and NWS scales. Labels: Great ≥ 80, Good 60–79, Fair 40–59, Poor < 40. The thresholds are product choices; tune them.
3. **No rip-current data in Open-Meteo** (`rip_current_risk` returns a 400). Link to the NWS Miami Surf Zone Forecast, and never say "safe to swim".
4. **Marine grid cells can be far from the beach.** For Fort Lauderdale the API snapped to a cell about 18 km away, and `cell_selection=nearest` returned `null`. Each beach needs hand-checked offshore marine coordinates, a distance check at runtime, and handling for `null` values.
5. **A PWA is enough for v1.** Android (Chrome with Google Mobile Services, Samsung Internet) installs a real WebAPK. iOS 16.4+ uses Share → Add to Home Screen in Safari, Chrome, Edge or Firefox, with no install prompt API. A manifest with 192 and 512 px icons is required; a service worker is not required to install but is needed for offline. Use **Capacitor** only for App Store presence, widgets, background tasks, or iOS push for users who won't add the app to their Home Screen.
6. **Netlify Function limits shape the console:** synchronous and **streaming** functions get 60 s, **background** functions get 15 min (immediate 202, retried on error), scheduled functions get 30 s. So chat streams through a 60 s function, and change jobs run in a background function that writes progress to **Netlify Blobs** (strong consistency) while the UI polls.
7. **Security for the Agent Console:**
   - Our own password gate on every `/api/*` endpoint: a scrypt hash, an HttpOnly SameSite=Strict cookie, Origin checks, and a lockout after failed logins.
   - Secrets only in Function-scoped, secret-marked Netlify environment variables; Netlify's secret scanning fails any build that contains them.
   - A **fine-grained GitHub PAT** limited to `BeachDay`, with Contents read/write only, no Workflows permission, and an expiry date.
   - A server-enforced **path allow-list**. Agents can't touch `netlify/**`, `netlify.toml`, `package*.json`, `.github/**`, `.claude/**`, `_headers` or `sw.js`.
   - The model **never commits**. A human approves the diff, and the server checks it again before committing.
   - Netlify per-function `rateLimit`, plus a daily token budget.
8. **Claude API:** the TypeScript SDK runs in Functions, with `claude-opus-5-5` as the default.
   - Thinking is always adaptive; set `output_config.effort` explicitly (low for chat, high for jobs).
   - Forced `tool_choice` returns a 400 on current models, so use `auto` with `strict` tools.
   - Handle `stop_reason: "refusal"`; the server-side fallback is opted in.
   - Prompt caching keeps agent system prompts cheap.
9. **Commits** use the Git Data API: one atomic commit, a fast-forward-only ref update, and stale-proposal detection. Netlify's continuous deployment redeploys the new commit, and the console detects it through `/version.json`.
10. **Quality bar:** WCAG 2.2 AA (24 px minimum targets, focus not obscured, no drag-only controls, accessible login), plus Vitest, Playwright and axe tests, and real-device checks on an iPhone and an Android phone.

## Open questions for the team

- Commit approved changes **straight to `main`** (fast, as briefed) or to a **branch + PR + Deploy Preview** (safer)? Doc 04 supports both; the default follows the brief.
- Should the Agent Console be in the same Netlify site (current plan) or a separate, team-login-protected site?
- Is a GitHub App worth it instead of a PAT (no expiry to rotate, not tied to one person)?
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
- **Safety thresholds** came from web searches of EPA, NWS, CDC and Florida DEP pages, listed in doc 01's sources. The NWS API (`api.weather.gov`) was not reachable from the research environment; its details are marked "to verify".
- **Live checks:** Open-Meteo calls (units, multi-location requests, CORS and rate-limit headers, the invalid `rip_current_risk` variable, grid snapping) were run against the real API.
