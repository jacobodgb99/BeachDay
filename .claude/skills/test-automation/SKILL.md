---
name: test-automation
description: "Plan and write Beach Day's automated tests: the test pyramid, Vitest unit and contract tests with recorded Open-Meteo fixtures, Function tests with mocked Claude, GitHub and Blobs, Playwright end-to-end tests on Chromium and WebKit with phone emulation, and offline tests. Use when writing code that needs tests, adding fixtures or setting up CI checks."
---

# Test strategy and automation (Q1)

Owner: qa-engineer. Shared by: frontend-engineer, agent-console-engineer, open-meteo-integration-expert, mobile-pwa-expert. Full detail: `docs/05-testing-and-accessibility.md` §1.

| Layer | Tool | What |
|---|---|---|
| Unit | Vitest | scoring (sub-scores, caps, windows, renormalisation), URL builders, WMO mapping, allow-list, path normalisation, secret scanner, job MAC, redirect checks, frontmatter parser, model map |
| Contract | Vitest + `tests/fixtures/` | real Open-Meteo JSON (single, multi-location, with nulls); optional live canary, not in CI |
| Function | Vitest with mocked Anthropic, GitHub, Blobs and Supabase (injected `fetch`, locally generated keys) | the 401/403 matrix per route (`AUTH-API`), Approve re-auth, rate limits, SSE framing, job state machine idempotency, approve flow (re-validation, stale, fast-forward only, one commit) |
| Database | PGlite model, later the real migrations | RLS on `public.profiles` (`AUTH-RLS`) |
| E2E | Playwright (Chromium, WebKit, iPhone + Pixel emulation) | pick beach → today → week; offline reload; manifest; sign up → check email → sign in, Google, forgot password, sign out, not authorised, then console → chat → proposal → approve (Supabase, Claude and GitHub all mocked with `page.route`) |

## Rules
- Run Playwright with `--trace off` (turn traces on only to debug a failure).
- Serve Open-Meteo from fixtures with `page.route('https://*.open-meteo.com/**', …)`; offline via `context.setOffline(true)`.
- **Never** call the real Claude, GitHub or Supabase APIs from tests or CI. Live Supabase checks are manual, on a throwaway project.
- Required scoring cases: perfect day → Great; thunder at 2 pm → hour ≤ 15 and window moves; gusts 40 → ≤ 30; marine null → renormalised; far marine cell → note; feels-like 105 → heat advisory; UV 11 → advisory only; DST fixture; snapshot of `reasons[]`.
- Each code change ships with its tests (Definition of Done).
