# Build plan: Beach Day app, Agent Console and info pages (2026-12-15)

Owner: orchestrator (Morgan). The lead asked for the full build, deploy-ready for Netlify, with experts running in parallel and peer review before anything is accepted. Inputs: docs 01–05, `docs/architecture/auth.md`, `docs/security/**`, `docs/design/ux/auth-flows.md`, `docs/decisions.md` (D-001…D-007), and the answers the architect, Open-Meteo, security and PWA experts gave the lead (recorded in those docs).

## 1. What "done" means

1. **Forecast app** (`/`): pick a South Florida beach, today's score (0–100) with reasons and advisories, the next days, the NWS rip-current link (D-002), Open-Meteo attribution. Installable PWA with an offline fallback.
2. **Agent Console** (`/console/`): lists every agent in `.claude/agents` with name, persona, model, personality and knowledge files; chat with any agent through `/api/chat` (the agent's own instructions, knowledge folder and model); change jobs that produce proposals shown as a diff; **Approve** commits to `main` via the GitHub API (D-003), so Netlify redeploys. Gated by Supabase Auth (email + password, Continue with Google), `super_admin` only, checked in every Function (D-007).
3. **Info pages:** `/how-it-works/`, `/resources/` (every link the project relies on: official docs, the GitHub repo, <https://mcp-api.netlify.app/>, `/guide/`), `/guide/` (step-by-step setup and deploy guide). Linked from the header or footer of every page.
4. `netlify.toml`, `_headers`, the env check and the `dist/` secret scan; a README with deploy steps and every environment variable.
5. Tests: unit (score, API, guards, allow-list), Function tests (401/403 matrix, Approve with a mocked GitHub API), Playwright e2e in Chromium incl. phone layout and the Approve flow; axe clean.
6. Proven locally (build, preview/`netlify dev`, e2e), peer-reviewed, pushed to `main`.

Secrets: `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `GITHUB_READ_TOKEN`, `JOB_HMAC_KEY` only in Netlify env vars, read only in Functions. Commits stay off (`CONSOLE_COMMITS_ENABLED` unset) until Ward's release gate (L2 MFA, L3 console origin) passes.

## 2. Ownership for this build

As in the roster, plus these assignments made by the orchestrator for this build:
- `src/copy/**` (copy decks bundled into the UI): Wren.
- `how-it-works/`, `resources/`, `guide/` entry HTML and `src/ui/pages/**`: Remy (content from Wren).
- `src/types/**`: Ellis.
- `scripts/**` (build, env check, headers, scan), `vite.config.ts`, `tsconfig*.json`, `README.md` deploy section: Penny.
- `playwright.config.ts`, `vitest.config.ts`, `tests/**`: Tess. Module owners may add unit tests for their own module under `tests/unit/<module>/`; Tess reviews them.
- `src/ui/auth/**` (sign-in screens): Remy, on Juno's `src/auth/**` API.

## 3. Waves

| Wave | Who (parallel inside a wave) | Output | Waits for |
|---|---|---|---|
| 0 | Penny · Ellis | tooling skeleton + `npm install` · shared types | — |
| 1 | Sable · Wren · Isobel · Juno · Pip · Otto (back end) · Ward · Tess · Kit | tokens and visual spec · flows and copy · forecast + score · auth client + token verifier · PWA · Functions · allow-list + scan rules · test harness · roster/ownership | wave 0 |
| 2 | Remy · Otto (console UI) · Penny (final build, headers, README) | screens and pages · console front end · deploy config | wave 1 |
| 3 | peer reviews, all in parallel; Tess e2e in a real browser | review notes | wave 2 |
| 4 | owners fix; re-review; local run; push to `main` | — | wave 3 |

Handoffs go through the orchestrator only (each expert's **Needs** line).

## 4. Status (2026-12-16)

**Built and pushed to `main`.** The console's commits stay off (`CONSOLE_COMMITS_ENABLED` unset).

Final checks:
- Vitest: 938 passed, 1 skipped.
- Playwright: 447 of 447 on desktop, phone (390 x 844) and pixel. This includes the Approve flow against a mocked GitHub API.
- Typechecks are clean (app, Functions, node, tests).
- `BEACHDAY_LOCAL_BUILD=1 npm run build` passes, and the `dist/` scan is clean.
- Knowledge examples: 52 of 52.
- Copy lint: 0 errors in 4 decks.
- Contrast: 527 checks, 0 failures.
- `netlify dev` proof (Penny) passed.

Ward's verdict: pushing with commits off is **GO**. Enabling commits is **NO-GO** until all of these are done:
- F-11: Approve checks the stored oldContent against the head tree.
- F-12: `GET /api/budget` subtracts commits on main.
- F-13, F-14, F-16: Otto's lows.
- F-15: `src/ui/dom.ts` hardening (Remy).
- console-rules §11: live checks, L2 MFA, L3 console origin.

The user chose a lean finish, so these are left open, plus:
- Remy's leftover polish: hard-coded strings in chart.ts and format.ts, note-line wrap, the Hourly details chevron, v2 screenshots.
- Sable: check the console visually at the 48rem width.
- Penny: `curl -I` after the deploy for `sw.js` no-cache and `/console/*` no-store.
- Lead accepted the JS-off waiver on 2026-12-16 (AC-I9: a `<noscript>` message only; see docs/design/ux/info-pages.md §9).

Fixed by the orchestrator in the lean finish:
- The reset email-limit answer moved to `src/auth/api.ts`, so the per-IP limit stays an error.
- The chat log role moved to a wrapper (axe `listitem`).
- Test finders updated for the folded picker and the day chips' visible names.
- AC-A9 uses an expired token (supabase-js 2.120 keeps an unexpired session after a refused refresh).

