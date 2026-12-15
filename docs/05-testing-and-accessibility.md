# 05 — Testing and accessibility

> Audience: the QA agent, the accessibility agent and every builder agent (each PR ships with tests).
> Researched 2026-12-10 from W3C WAI (WCAG 2.2), MDN, Chrome/Lighthouse release notes and the Netlify, Open-Meteo and Claude docs referenced in the other files. Auth test plan added 2026-12-11 (§1.3–§1.5, §2.2) for the Supabase Auth design; fix round 2026-12-14/15 after the security review `docs/security/reviews/2026-12-11-supabase-auth-design.md`.
>
> **Status of the auth parts:** [D-007](decisions.md#d-007-supabase-auth-replaces-the-console-password-gate) (Supabase Auth replaces the console password gate) is **Accepted (2026-12-14)**. §1.3–§1.5 and §2.2 are the test plan for it; nothing is built yet, so these tests are written first and the build phase makes them pass. The password gate and its `AUTH-LEGACY-*` tests are **deleted, never skipped** (§1.2). The lead's open questions stay open and are marked where they matter: MFA for `super_admin` (`AUTH-APR-17`, L2), a separate console origin (L3) and sign-up on or off (L4). Test ids (`AUTH-…`) are Tess's; the threat model in `docs/security/` (Ward) cites them and adds its own `SEC-01..SEC-20`, which §1.9 maps onto the `AUTH-*` ids. Updated 2026-12-14: code-first email flow and the two canonical routes (`/auth/callback` = Google only, `/auth/confirm` = every email link), `SEC-*` mapping, the AUTH-SCAN-06 decision, `REAUTH_WINDOW_S`, no wildcard and no localhost in the Redirect URLs. Updated 2026-12-15 (security review decisions D1 to D7): contract error codes only in bodies, `500 misconfigured` for every env-guard failure, the Approve check order (a refusal at #10 or #11 leaves the proposal `pending`, the claim comes after #11), `auth/**` on the deny list, and the `/auth/confirm` session rules.

## 1. Test strategy (pyramid)

| Layer | Tool | What | Runs |
|---|---|---|---|
| Unit | **Vitest** | `score.ts` (sub-scores, caps, windows, renormalisation when marine data is missing), Open-Meteo URL builders and response normalisers, WMO code mapping, allow-list/deny-list, path normalisation, secret scanner, **job HMAC**, **redirect allow-list and `next` handling**, agent frontmatter parser, model alias map | every commit |
| Contract | Vitest + **recorded fixtures** | real Open-Meteo JSON (forecast + marine, single and multi-location, with `null`s) saved under `tests/fixtures/`; one optional live "canary" test (flagged, not in CI by default) that checks variable names still exist. Supabase Auth response and error bodies are recorded **by hand** from a throwaway project (never in CI) and saved next to them | every commit; canary nightly |
| Function | Vitest against handlers with **mocked** Anthropic, GitHub, Blobs **and Supabase** | **the 401/403 matrix on every route (§1.3)**, Origin check, rate-limit paths, chat SSE framing, job state machine (idempotent on retry), job MAC, approve flow (re-auth, production context, re-validation, stale detection, fast-forward-only ref update, single commit for multi-file), secret-key guard | every commit |
| Database | Vitest or `node --test` with **PGlite** (Postgres in WASM, no network) | `public.profiles`, its trigger and RLS, run against the real migration files (§1.4) | every commit |
| Local integration | `netlify dev` (Netlify CLI) | Functions + redirects + headers + Blobs locally | before PR |
| End-to-end | **Playwright** (Chromium, WebKit, mobile emulation: iPhone, Pixel) | pick beach → today card → 5-day strip; offline reload shows the cached forecast; install manifest present; **sign up, sign in, Continue with Google, forgot password, sign out and the Agents gate with Supabase mocked (§1.5)**; console chat stream (mocked Claude) → proposal → approve (mocked GitHub) | every PR (against a Deploy Preview URL) |
| Accessibility | **@axe-core/playwright** in the e2e run, plus manual checks (§2.1, §2.2) | zero serious/critical axe violations on every page/state, including every auth state | every PR |
| Performance/PWA | Lighthouse (performance, a11y, best practices), Chrome DevTools → Application (Manifest, Service Workers) | Lighthouse **removed its PWA category in v12** (2024) after Chrome's installability criteria changed, so check installability manually or with targeted checks | per release |
| Real devices | iPhone (Safari, Add to Home Screen, standalone, offline), Android (Chrome install prompt, WebAPK); **the auth device matrix (§1.6)** | install, launch, offline, update prompt, sign-in in the installed app | per release |

Playwright notes: run with `--trace off` by default (turn on traces only to debug; traces hold request and response bodies, so never record one against a session with a real token). Use `page.route('https://api.open-meteo.com/**', …)` to serve fixtures, making e2e deterministic. Emulate offline with `context.setOffline(true)`. Never call the real Claude, GitHub **or Supabase** APIs from CI; only the deployed app does that with real secrets. Mocking pattern, seeded sessions, PKCE proof and the server-side matrix shape: `knowledge/qa-engineer/docs/playwright-mocking-supabase-auth.md`, runnable in `knowledge/qa-engineer/examples/04-e2e-auth-mocked-supabase`.

#### Running the suites (npm-free: only `npx`, no script in `package.json` needed)

Written 2026-12-15 (build wave 1). Run from the repo root. Nothing here needs a secret, a network or a global install.

| What | Command | Notes |
|---|---|---|
| Unit, Function, auth, security, database, contract (Vitest, Node, no jsdom) | `npx vitest run` | One folder: `npx vitest run tests/unit/score`. Config: `vitest.config.ts` (includes `tests/{unit,functions,auth,security,db,contract}/**/*.test.*`; e2e specs are `*.spec.ts` and are never picked up) |
| End to end and axe (Playwright, Chromium) | `npx playwright test --trace off` | Builds first: `BEACHDAY_LOCAL_BUILD=1 npm run build`, then serves a **private copy** of `dist/` with `vite preview` on a free random port (`reuseExistingServer` is false). Config: `playwright.config.ts` |
| One project | `npx playwright test --project=phone --trace off` | Projects: `desktop` (1280 wide), `phone` (iPhone-like: 390 x 844, 3x, touch, on Chromium), `pixel` (Pixel 7 preset). `phone` runs every spec; `pixel` runs forecast, info pages, layout and offline; `desktop` skips the layout spec |
| One file or test | `npx playwright test tests/e2e/console.spec.ts -g "reauth" --project=desktop --trace off` | |
| Re-run without rebuilding | `BD_E2E_SKIP_BUILD=1 npx playwright test --trace off` | Reuses the snapshot of the last e2e build (`node_modules/.cache/beachday-e2e/dist`); fails loudly if there is none |
| Typecheck the tests | `npx tsc --noEmit -p tests/tsconfig.json` | Covers `tests/e2e/**` and `tests/unit/e2e-helpers/**` (module owners typecheck their own tests) |
| Stricter axe | `BD_AXE_STRICT=1 npx playwright test tests/e2e/a11y.spec.ts --trace off` | Default gate is zero **serious or critical**; moderate and minor are listed as `axe-minor` annotations. Strict fails on any |

How the harness keeps the run honest (`tests/e2e/helpers/`, proved by `harness.spec.ts` and `tests/unit/e2e-helpers`):
- **The build is a local build with a fake public pair** (`helpers/env.ts`: `https://abcdefghijklmnop.supabase.co`, `sb_publishable_E2E_FAKE_…`), which overrides anything in the caller's shell. The sandbox sets `ANTHROPIC_BASE_URL`, which a non-local build refuses by design (D-006). Never deploy that `dist/`.
- **A private snapshot of `dist/`** is served, not `dist/`: every `npm run build` in the checkout rewrites `dist/` (on 2026-12-15 another expert's build swapped the CSP origin in the middle of a run and a passing test failed). The snapshot step checks the fake origin is in `_headers` and fails if another build overwrote it.
- **Netlify behaviour that `vite preview` lacks is emulated from the repo's own files** (`helpers/netlify-emulation.ts`): the `[[redirects]]` 200 rewrites of `netlify.toml` (so `/auth/callback` and `/auth/confirm` serve `auth/index.html`) and the snapshot's `_headers`, so the **Content-Security-Policy is enforced**: an inline script, an inline `style=` or a request to a host outside `connect-src` fails the test (`emulation.cspViolations` must be empty at the end of every test).
- **Every outside service is a route mock**: Open-Meteo (`helpers/open-meteo.ts`: Isobel's `tests/fixtures/`, recognised by content, or a synthetic day; scenarios `normal`, `stormy`, `marineNull`; failures 503 and 429), Supabase (`helpers/supabase.ts`: password, refresh, pkce, signup, recover, verify, user, logout, authorize, `profiles`, and a JWKS whose ES256 key really signs the seeded tokens), and the console `/api/*` (`helpers/console-api.ts`: agents, SSE chat, jobs, proposals, Approve with a per-call answer list such as `["reauth_required", "ok"]`, every code in `API_ERROR_STATUS`). The mocked guard answers `401 no_token` without a bearer JWT and `403 job_mac_not_accepted` for `x-job-mac`, so a UI that forgets the header or sends a cookie fails.
- **A catch-all aborts and records any other off-origin request** (`blocked` must be empty at the end), and the CSP stops the browser from reaching Claude or GitHub at all. A test that provokes either on purpose clears the list, so the guard itself is tested.
- **Clock and zone** are pinned (09:00 in Miami on the first day of the data, `America/New_York`). Sessions are **seeded** into `localStorage` with a fake token, once per tab, never saved from a real sign-in.
- **A spec for a page that is still the wave-0 stub is `test.fixme`**, decided by the `<!-- stub: owner replaces -->` comment in the entry HTML (`helpers/ui-state.ts`). It switches on by itself when the owner replaces the file; nothing is edited and nothing is forgotten. The finders for the real screens are in `helpers/ui.ts` and `helpers/console-ui.ts` and are **provisional** until the wave-3 browser pass.

### 1.1 Scoring test cases (must exist)

- A perfect day (78–86 °F, 10 % rain, 5 mph, 1 ft waves, 82 °F water) → **Great** (≥ 80).
- A thunderstorm code in the 2 pm hour → that hour ≤ 15; best window moves to the morning; advisory present.
- Gusts of 40 mph → capped ≤ 30.
- Marine `null` → waves/water dropped, weights renormalised, "marine data unavailable" flag.
- Marine cell more than 10 km from the beach → distance note flag.
- Feels-like 105 °F → heat advisory, air sub-score 0.
- UV 11 → advisory only, score unchanged.
- Day boundaries in `America/New_York`, including a fixture around the DST change (the API fixes `utc_offset_seconds` for the whole response).
- Snapshot of the `reasons[]` strings (they're user-facing copy).

### 1.2 Security tests (must exist before the commit path is enabled)

General (every design):
- Proposals that touch `netlify/functions/x.mts`, `../etc`, `.github/workflows/a.yml`, `package.json`, `public/sw.js`, `public/_headers`, backslash and NUL paths, 11 files or a 201 KB file → rejected at proposal time **and** at approve time (also when the stored proposal is tampered with directly in Blobs). Under D-007 (accepted 2026-12-14) the list also holds `console/**`, `src/console/**`, `src/pwa/**`, `src/auth/**`, `auth/**` (the Vite entry for the `/auth/*` pages, D5), `public/auth/**`, `supabase/**`, `src/types/auth.ts`, `docs/decisions.md`, `docs/security/**` and `tests/security/**`, at proposal **and** approve time (`SEC-13`; doc 04 §5.4; the security expert's list in `docs/security/console-rules.md` is final).
- Content containing `sk-ant-…`, `github_pat_…`, `BEGIN PRIVATE KEY`, `process.env` inside `src/**`, **`sb_secret_…`, or a JWT whose payload has `"role":"service_role"`** → rejected. Content naming `sb-<ref>-auth-token` or `…-code-verifier` outside `src/auth/**` → rejected (`SEC-12`).
- Approve twice concurrently → exactly one commit.
- Background job retried by Netlify → does not run twice (conditional write).
- Build output scan of `dist/` (§1.3, `AUTH-SCAN-*`): our own scan, because Netlify secret scanning is not on the Free plan (D-004).
- Model output with `<script>` or `<img onerror>` renders as text.

Password gate: **removed.** `AUTH-LEGACY-01` (no session cookie gives 401, wrong `Origin` gives 403) and `AUTH-LEGACY-02` (lockout, cookie flags, session HMAC) were deleted on 2026-12-14 when D-007 was accepted, not skipped: a skipped test is a lie in the report. What they checked lives on in `AUTH-API-01`, `AUTH-API-19` and `AUTH-API-20` (an old `bd_session` cookie is ignored). The build phase deletes the gate's code and any test file for it in the same change, and the sweep `grep -rn "AUTH-LEGACY\|bd_session\|__Host-session\|/api/session" tests/` must find nothing except `AUTH-API-20`.

### 1.3 Auth security tests (D-007, accepted 2026-12-14)

Where they live in the build phase: `tests/auth/` (Tess owns the files; they import the real guard from `netlify/functions/_lib/` and the real migrations from `supabase/migrations/`, never a copy). Models that run today and must keep passing: `knowledge/supabase-auth-engineer/examples/01-profiles-rls-pglite`, `02-function-guard-jwt`, `03-redirect-allowlist`. All tests are offline. Supabase's Data API and Auth server are replaced by an injected `fetch` that records every call; tokens come from a locally generated ES256 key pair and a local JWKS. Every case below is a pass/fail check that also asserts **how many outbound calls were made**.

#### AUTH-API: the 401/403 matrix, on every route

Routes (doc 04 §5.2 route table): `GET /api/agents`, `POST /api/chat`, `POST /api/jobs`, `GET /api/jobs/{id}`, `GET /api/proposals/{id}`, `POST /api/proposals/{id}/reject`, `POST /api/proposals/{id}/approve`. `POST /api/agent-run` has its own table (`AUTH-JOB`). The test is table-driven, **routes × cases**, built from one exported route list, so a new route that is not in the list fails a completeness test (`AUTH-API-00`: every Function file under `netlify/functions/` that serves `/api/*` appears in the matrix).

| Id | Case (request) | Expected | Also assert |
|---|---|---|---|
| AUTH-API-01 | No `Authorization` header | **401** | zero outbound calls |
| AUTH-API-02 | Wrong scheme (`Basic …`), `Bearer` with an empty value | 401 | zero outbound calls |
| AUTH-API-03 | Malformed token: not three base64url parts, four parts, three parts that are not JSON | 401 | zero outbound calls |
| AUTH-API-04 | Expired (`exp` in the past, beyond the small clock tolerance) | 401 | |
| AUTH-API-05 | Wrong `iss`: another project, `https://evil.example/auth/v1`, the right issuer with a trailing slash | 401 | |
| AUTH-API-06 | Wrong `aud`: `anon`, `service_role`, `other-app`; an array without `authenticated` | 401 | an array that includes `authenticated` is accepted (the form of `aud` in a real token is **to verify**, auth.md §5) |
| AUTH-API-07 | Algorithm confusion: `alg: none`; HS256 signed with the public key as secret; HS256 with and without `kid` | 401 | **zero outbound calls**, not even to the Auth server (the `getClaims()` fallback for HS256 would call `/auth/v1/user`, and that endpoint is rate limited per IP) |
| AUTH-API-08 | Forged: signed by another key with the **same `kid`**; unknown `kid`; payload swapped after signing | 401 | |
| AUTH-API-09 | Wrong token kind: `role` claim `anon`, `service_role` or `supabase_admin`; `is_anonymous: true` | 401 | |
| AUTH-API-10 | `sub` that is not a UUID (for example `1' or '1'='1`) | 401 | no Data API call with that value |
| AUTH-API-11 | Valid token, `profiles.role = 'user'` | **403** | body is exactly `{"error":"not_super_admin"}` (security review D1: the contract code `AuthFailureCode`, `docs/architecture/auth.md` §2, and doc 04 §5.2; the console's states key on it). **Not** `forbidden`, and no prose |
| AUTH-API-12 | Valid token, no `profiles` row; two rows; a role outside the two values; a non-array body | **403** `{"error":"not_super_admin"}` | fail closed; a missing row gets the same code as a `user` (no separate `no_profile`, D1) |
| AUTH-API-13 | Valid token for a `user` that carries `user_metadata.role`, `app_metadata.role`, `roles: [...]` or `user_role` set to `super_admin` | **403** | the role is **not** read from any claim |
| AUTH-API-14 | Valid token, `super_admin` | **2xx** (route-specific success) | exactly one Data API call: `GET …/rest/v1/profiles?select=role&id=eq.<sub>` with `Authorization: Bearer <that token>` and `apikey: <publishable key>`; no header or body anywhere contains `sb_secret_` or `service_role` |
| AUTH-API-15 | Same token, `profiles` changed from `super_admin` to `user` between two requests | first 2xx, second **403** | demotion takes effect on the next request (no stale role in a token) |
| AUTH-API-16 | Data API unreachable, 5xx, or a non-JSON body | **503** | never 200 |
| AUTH-API-17 | Data API answers 401 (key revoked after the local check) | 401 | |
| AUTH-API-18 | JWKS empty or unreachable (asymmetric signing keys not enabled, paused project) | 503 or 401, **never 2xx**; the exact code is the guard's (auth.md §5, §12) | guard fails closed |
| AUTH-API-19 | State-changing method (POST) with a wrong or missing `Origin`, with and without a valid token. **The test sends no `Sec-Fetch-Site` header** (Node's `Request` adds none), because `Sec-Fetch-Site: same-origin` wins and skips the Origin check | **403** (also with **no token**, because the Origin step runs before the token step) | order: env guard, request guard (method, `x-job-mac`, URL credentials, `Sec-Fetch-Site` / `Origin`, bearer header), token, role (doc 04 §5.2). Extra cases: `Sec-Fetch-Site: cross-site` and `same-site` → 403 whatever the `Origin`; `same-origin` with a wrong `Origin` → not Origin-checked (passes to the token step); a **GET** with a bad `Origin` and no token → **401** (GET is not Origin-checked); precedence: bad env → **500** `misconfigured`, `x-job-mac` on a browser route → **403** `job_mac_not_accepted`, a token in the URL → **400**, each answered **before** the Origin check even when the Origin is also wrong |
| AUTH-API-20 | Old password-gate material: a `bd_session` cookie, no bearer header | 401 | the cookie is ignored |
| AUTH-API-21 | Every response, success or failure | `Cache-Control: no-store`; no `Access-Control-Allow-Origin`; a `OPTIONS` preflight gets no CORS headers | failure bodies carry only the code, no upstream text |
| AUTH-API-22 | The Agents page contract: `GET /api/agents` as a `user` | 403 and the body holds **no** agent name, prompt or role | |
| AUTH-API-23 | Credentials in the URL: `?access_token=`, `refresh_token`, `token`, `jwt`, `apikey`, `code` or `token_hash` on any route; `OPTIONS` on any route | 400 for the query case; `OPTIONS` 405 with no `Access-Control-Allow-*` | zero outbound calls (= `SEC-06`, extends `AUTH-API-21`) |
| AUTH-API-24 | Negative role cache (deny-only, ≤ 60 s): a `user` hammering a route | at most 1 Data API read per 60 s per instance; a promotion takes effect within 60 s; `AUTH-API-15` (demotion on the next request) still passes with the cache on | (= `SEC-07`) |
| AUTH-API-25 | **Contract codes only.** Every refusal in this section and in `AUTH-ENV`, `AUTH-APR` and `AUTH-JOB`, on every route | the body is exactly `{"error": <code>}` (with `Cache-Control: no-store`) and `<code>` is in the closed set (`AuthFailureCode` + `GateFailureCode` + doc 04 §5.2's list): `no_token`, `invalid_token`, `not_super_admin`, `auth_unavailable`, `misconfigured` (the guard) plus the `GateFailureCode` set the guard makes itself (`job_mac_not_accepted`, `not_production`, `commits_disabled`; auth.md §2) and doc 04's route codes `reauth_required`, `mfa_required`, `credit_budget_low`, `not_pending`, `proposal_changed`, `proposal_invalid` and the route's own validation codes | one table-driven assertion over every refusal the matrix produces, so a stray `forbidden`, `unauthorized`, `unavailable`, `bad_header`, `no_profile` or `forbidden_supabase_key_configured`, or any prose or upstream text, fails. Finer reasons appear only in the log, as variable **names** or sub-reasons (D2; `AUTH-ENV-07`) |
| AUTH-API-90 | Canary: in the pinned `supabase-js`, `getClaims()` (a) accepts a wrong `iss` and `aud` and (b) sends an HS256 token to `GET /auth/v1/user` | passes while the facts hold | when it fails after an upgrade, re-read auth.md §5 before changing the guard |

The route-specific 2xx for AUTH-API-14: `/api/agents` 200 with the list, `/api/chat` an SSE stream that starts, `/api/jobs` 202, `/api/jobs/{id}` 200, `/api/proposals/{id}` 200, reject 200, approve see `AUTH-APR`. `/api/chat` is guarded once, at stream start, so a stream already started is not cut when the token expires (test: expiry mid-stream does not abort; the next request gets 401).

**Secret-key fail-closed guard (`AUTH-ENV`)**, on every Function including `agent-run`:

| Id | Case | Expected |
|---|---|---|
| AUTH-ENV-01 | `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_KEY` or `SUPABASE_JWT_SECRET` set, each alone, with a valid `super_admin` token. Also the **name rule** (F-03, one implementation in `_lib/supabase-auth.ts`, Ward's console rules §6): any name matching `/(^|_)SERVICE_(ROLE\|KEY)\|^(VITE_\|NEXT_PUBLIC_)?SUPABASE_.*(SECRET\|JWT\|SERVICE)/i` fails **even when its value is empty** | **500** `{"error":"misconfigured"}`, checked before the token |
| AUTH-ENV-02 | Any variable, under any name, whose value **contains** `sb_secret_` (not just starts with it) | 500 `misconfigured` |
| AUTH-ENV-03 | Any variable whose value is a JWT with payload `"role":"service_role"` | 500 `misconfigured` |
| AUTH-ENV-04 | `VITE_SUPABASE_PUBLISHABLE_KEY` missing, or not starting `sb_publishable_` (a pasted legacy `anon` JWT or a secret key) | 500 `misconfigured` (not a finer code such as `publishable_key_invalid`, D2) |
| AUTH-ENV-05 | `VITE_SUPABASE_URL` missing or not `https://<ref>.supabase.co` | 500 `misconfigured` |
| AUTH-ENV-06 | The public pair set and nothing else Supabase-related | not blocked |
| AUTH-ENV-07 | The **log** names the offending variable (the name only, never its value). The **response** holds only `misconfigured`, no variable name and no sub-code, so an attacker learns nothing about which secret exists (D2) | assert on captured logs and on the body |
| AUTH-ENV-08 | Existing `ANTHROPIC_BASE_URL` guard (D-006) still trips next to it | 500 |

#### AUTH-APR: Approve (the `approve` level)

| Id | Case | Expected | Also assert |
|---|---|---|---|
| AUTH-APR-01 | `super_admin` token, session removed at the Auth server (`GET /auth/v1/user` answers an error such as `session_not_found`) | **401** `invalid_token` | **zero GitHub calls**. The real Auth server's answer is **to verify** by hand (§1.7); this test only proves we obey it |
| AUTH-APR-02 | Auth server unreachable, 429 or 5xx | **503** `auth_unavailable` | zero GitHub calls |
| AUTH-APR-03 | Last sign-in older than the re-auth window: `REAUTH_WINDOW_S = 600` s (`docs/security/console-rules.md`) | **401 `reauth_required`**; the proposal stays `pending` (check 5) | boundary test at 600 s (accepted) and 601 s (refused) with a fake clock. The test **imports** `REAUTH_WINDOW_S`, `REAUTH_METHODS` and `SKEW_S` from `netlify/functions/_lib/supabase-auth.ts` (today: `knowledge/security-expert/examples/01-approve-gate/approve-gate.ts`), and one extra case pins the value 600, so changing the window is a visible diff that Ward reviews |
| AUTH-APR-04 | `amr` timestamps: the newest entry counts (a refreshed token keeps the old sign-in time) | follows AUTH-APR-03 | whether `amr` timestamps stay fixed across refreshes is **to verify** (§1.7) |
| AUTH-APR-05 | Deploy context `deploy-preview`, `branch-deploy`, `dev` or missing, **with a valid token and with no token at all** | **403** `not_production` (a Deploy Preview request with no token gets this, not `401 no_token`: security review D6, auth.md §2 "Approve order") | **zero** Data API, Auth-server and GitHub calls: #1 to #3 run from the request, env and `deployContext` before the bearer header is read or `verifyAccessToken` is called |
| AUTH-APR-06 | `CONSOLE_COMMITS_ENABLED` unset, `"false"`, `"1"`, `"TRUE"` | **403** `commits_disabled` | only the exact string `"true"` passes; zero GitHub calls, zero Auth-server and Data API calls, also with no token (precedence as in `AUTH-APR-05`) |
| AUTH-APR-07 | Credit estimate below 30 (D-004), **and an unknown estimate**: missing, `null`, `NaN`, a string | **409** `credit_budget_low` (unknown counts as too low, so it fails closed); exactly 30 passes this check | zero GitHub calls. Between 30 and about 60 the console asks for a second confirmation first (E2E, build phase) |
| AUTH-APR-08 | Role `user`, or no token | 403 / 401 | zero GitHub calls and the proposal is untouched |
| AUTH-APR-09 | A valid job MAC (`x-job-mac`) sent to approve, and to **every** browser route | **403** `job_mac_not_accepted` (check 1, before everything else on Approve) | zero Auth-server and GitHub calls |
| AUTH-APR-10 | Proposal changed after the lead saw the diff (the server recomputes the hash and compares with `timingSafeEqual`) | **409** `proposal_changed`; **the proposal stays `pending`** (security review D4: #10 is a pure computation on the record just read, so nothing is claimed first and a stale review screen must not kill a valid proposal) | **no write to the proposal** (the status, the ETag and the body are unchanged; assert the Blobs mock saw no `set` on `proposals/{id}`), one **audit entry** is written, zero GitHub calls. The same proposal then approves with the right hash |
| AUTH-APR-11 | Allow-list and secret scan re-run at approve time (#11, after #10), with the stored proposal tampered in Blobs | **422** `proposal_invalid`; the proposal stays `pending` (no write to it, an audit entry, as `AUTH-APR-10`) | list in §1.2; zero GitHub calls. `failed` is only for errors **after** the claim (GitHub error, staleness): a separate case injects a GitHub 500 after the claim and expects `failed` |
| AUTH-APR-12 | Two concurrent approves. **The claim comes after #11**: #9 is a strong read that requires `pending` and keeps its ETag, then #10, then #11, then the **ETag-conditional claim** to `approving` using the ETag from the #9 read | exactly **one** commit; the loser's claim fails (412) and gets **409** `not_pending` | a barrier test: both requests pass #9 to #11 on the same record, only one claim wins. A fixture that claims **before** #10 or #11 fails `AUTH-APR-10`/`11` (the proposal would not be `pending`); a fixture that claims without the #9 ETag fails this case |
| AUTH-APR-13 | A GitHub or Auth-server error never echoes upstream text or a token in the response or logs | | |
| AUTH-APR-14 | `session_id` missing, malformed or the nil UUID (check 4) | **401** `invalid_token` | **zero Auth-server calls** (checked before re-auth and `getUser`, because the Auth server checks the session only when one is present) and zero GitHub calls (= `SEC-08`) |
| AUTH-APR-15 | `getUser` returns another user's `id`, or answers 429 | 401 / 503 | zero GitHub calls (= `SEC-14`) |
| AUTH-APR-16 | Re-auth ignores `token_refresh`, `recovery`, `otp`, `magiclink`, `email/signup` and a legacy string-only `amr`; a timestamp more than `SKEW_S` = 30 s in the future gives `reauth_required`; a fresh TOTP step-up passes | as stated | (= `SEC-09`) |
| AUTH-APR-17 | MFA required (if the lead decides): `aal1` at Approve (check 6); `aal2` passes. With MFA off the case does not apply | **401** `mfa_required`; the proposal stays stored and the console retries after the step-up | zero Auth-server and GitHub calls (= `SEC-10`) |
| AUTH-APR-18 | The diff hash shown in the review screen equals the one sent with Approve and the server's recomputation | equal | E2E (= `SEC-20`) |
| AUTH-APR-19 | **Order of the checks** (doc 04 §4, table-driven, all eleven, then the claim): for every pair of failing checks, the earlier one answers. A request failing checks 1 and 2 gets `job_mac_not_accepted`; failing 2 and 4 gets `not_production`; failing 4 and 5 gets `invalid_token`; failing 5 and 7 gets `reauth_required`; failing 7 and 8 gets 401 or 503, never `credit_budget_low`; failing 8 and 9 gets `credit_budget_low`; failing 9 and 10 gets `not_pending`; failing 10 and 11 gets `proposal_changed` | the earlier refusal each time | **checks 1 to 3 run in `requireSuperAdmin` before the token is read, and 4 to 7 inside `verifyAccessToken(token, "approve")` in that order (D6)**; the Auth server is called only for check 7; the claim happens after #11 and GitHub after the claim, never before. A fixture that swaps two checks fails the test |
| AUTH-APR-20 | **Guard contract (type test).** `requireSuperAdmin(req, "approve")` without `{ deployContext }`, `requireSuperAdmin(req, "standard", { deployContext })` and a `GateFailureCode` of `"forbidden"` must **not compile** | a must-fail `tsc` file against the real `src/types/auth.ts` and `_lib/auth.ts`: exactly those three errors (Ellis's check on 2026-12-15 gave six with the other three contract errors); a caller file compiles | an `approve` call that forgets `deployContext` would skip #2 |
| AUTH-APR-21 | `GateFailureCode` is exactly `job_mac_not_accepted`, `not_production`, `commits_disabled`, and each is returned by `requireSuperAdmin` itself (not by `verifyAccessToken`) | assert the three codes and that `verifyAccessToken` is never called when one of them answers | |

#### AUTH-JOB: the background job identity

Job identity: a record `{jobId, userId, role: "super_admin", verifiedAt, mac}` MACed with `JOB_HMAC_KEY`, valid for 300 s (auth.md §8).

| Id | Case | Expected |
|---|---|---|
| AUTH-JOB-01 | Valid record and header MAC, `verifiedAt` 299 s old | accepted, job claimed once |
| AUTH-JOB-02 | `verifiedAt` 301 s old | rejected (expired) |
| AUTH-JOB-03 | Forged MAC; MAC made with another key; one byte flipped; empty; missing header | rejected |
| AUTH-JOB-04 | Any of `userId`, `role`, `verifiedAt`, `jobId` edited in Blobs after enqueue | rejected |
| AUTH-JOB-05 | Record role `user`; record role anything but `super_admin` | rejected |
| AUTH-JOB-06 | Stored MAC valid but the **header** MAC differs, or the reverse | rejected |
| AUTH-JOB-07 | A valid **bearer token** (even `super_admin`) and no MAC | rejected: the token is never authority for `agent-run` |
| AUTH-JOB-08 | `JOB_HMAC_KEY` unset or shorter than 32 bytes | 500, no job runs |
| AUTH-JOB-09 | Same delivery twice (Netlify retry) | runs once (ETag-conditional claim) |
| AUTH-JOB-10 | The token that created the job has expired or been signed out by the time the job runs | job still runs within the window; it can only write a proposal |
| AUTH-JOB-11 | MAC comparison is constant-time | review item for Ward (a unit test cannot show timing); the code must use `timingSafeEqual` |
| AUTH-JOB-12 | Canonical JSON: the same fields in another key order give the same MAC | |

#### AUTH-SCAN: the `dist/` secret scan

Runs on a fixture directory and, once, on a real `npm run build` in which a secret is planted (the build must exit non-zero).

| Id | Case | Expected |
|---|---|---|
| AUTH-SCAN-01 | `sb_secret_EXAMPLE…` in a `.js`, `.html`, `.json`, `.map` or `.webmanifest` file | **fail** |
| AUTH-SCAN-02 | A JWT whose payload (base64url) has `"role":"service_role"`, header HS256, in a minified one-line bundle | **fail** |
| AUTH-SCAN-03 | `sk-ant-…`, `github_pat_…`, `ghp_…`, `BEGIN PRIVATE KEY` | fail |
| AUTH-SCAN-04 | The **value** of `JOB_HMAC_KEY`, `GITHUB_TOKEN`, `GITHUB_READ_TOKEN`, `ANTHROPIC_API_KEY` when set in the build environment (minimum length to avoid noise) | fail |
| AUTH-SCAN-05 | `sb_publishable_EXAMPLE…` and `https://<ref>.supabase.co` | **pass** (public by design) |
| AUTH-SCAN-06 | A legacy `anon` JWT (payload `"role":"anon"`) | **pass**. **Decided (Ward, `docs/security/threat-model.md`):** it is the legacy publishable key, not a secret, so failing on it would be a false alarm. The risk of it being *used* is caught by `AUTH-ENV-04` (a publishable key that does not start `sb_publishable_` gives 500) and by the lead disabling legacy keys (`SEC-18`). A `service_role` JWT still fails (`AUTH-SCAN-02`); the two fixtures sit side by side so one cannot be loosened without the other failing |
| AUTH-SCAN-07 | The scan reads the built `dist/`, not `src/`, and exits non-zero so the Netlify build fails | |
| AUTH-SCAN-08 | The failure message names the file and the pattern, never the secret value | |
| AUTH-SCAN-09 | A clean build passes (no false positive on the real `dist/`) | |
| AUTH-SCAN-10 | Any `VITE_*` value other than the public pair (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`) in the build environment or in `dist/` | **fail** (= `SEC-11`) |

#### AUTH-RED and AUTH-SW

| Id | Case | Expected |
|---|---|---|
| AUTH-RED-01 | `redirectTo` / `emailRedirectTo` built by our code | exactly `<origin>/auth/callback` or `<origin>/auth/confirm`; no query, no fragment |
| AUTH-RED-02 | Attempts: other host, suffix trick (`https://site.example.evil.example`), `@` userinfo, `http:`, backslashes, tab, CR/LF, `javascript:`, `//evil`, a 3 000-character URL | rejected |
| AUTH-RED-03 | `next` / return-to: `https://evil.example`, `//evil.example`, `/\evil.example`, `/%2f%2fevil.example`, `/%5cevil.example`, `javascript:` | falls back to `/`; same-origin paths such as `/console/` are kept |
| AUTH-RED-04 | The allow-list text the lead pastes into Supabase (kept in the repo as a lint input) | **every wildcard is refused**: no `**`, no single `*`, no `?`, no preview or `netlify.app` pattern. **No localhost exception**: no `http:` entry at all and no `localhost` or `127.0.0.1` host; only exact `https://<production-origin>/auth/callback` and `/auth/confirm`. No foreign origin. Localhost belongs only in a **separate development Supabase project**, never in the production list (Ellis, `docs/architecture/auth.md` §7: a `**` host pattern is a verified open redirect, `SEC-02`). A fixture with each forbidden form fails the lint |
| AUTH-RED-05 | Email-link and Google targets stay apart | `emailRedirectTo` and `resetPasswordForEmail(…, { redirectTo })` are exactly `<origin>/auth/confirm`; `signInWithOAuth` is exactly `<origin>/auth/callback`. A `token_hash` at `/auth/callback` verifies nothing and is stripped (example 04) |
| AUTH-SW-01 | The service worker never answers or caches `*.supabase.co`, `accounts.google.com`, `/api/*`, non-GET requests, or a URL with `code`, `token_hash`, `access_token`, `refresh_token`, `error_description` | model: `knowledge/mobile-pwa-expert/examples/03-auth-safe-service-worker`; the same assertions run against the real `public/sw.js` |
| AUTH-SW-02 | After sign-in, Cache Storage holds only the shell and Open-Meteo caches | |
| AUTH-CI-01 | `netlify/functions/**` imports only types from `src/**`; a fixture with a runtime import fails the check | pass on the repo, fail on the fixture (= `SEC-03`; model: security example 03 `check-imports.ts`) |
| AUTH-CI-02 | `GITHUB_TOKEN` is read only in `proposals.mts`, `GITHUB_READ_TOKEN` only in `agent-run.mts`, `JOB_HMAC_KEY` only in `jobs.mts` and `agent-run.mts` (grep test) | as stated (= `SEC-04`) |
| AUTH-CI-03 | The `src/auth` client is created with `flowType: 'pkce'` and explicit `persistSession`, `autoRefreshToken`, `detectSessionInUrl` | the unit test reads the options (= `SEC-05`) |
| AUTH-LOG-01 | The logger redacts `authorization`, `apikey`, `cookie` and any JWT-shaped string | unit test (= `SEC-16`; with `AUTH-ENV-07`, `AUTH-APR-13`) |

The route names are settled (`docs/architecture/auth.md` §7): `/auth/callback` is the Google PKCE return only, and `/auth/confirm?token_hash=…&type=email|recovery` is every email link. There is no `/auth/new-password` and no `/auth/reset`; a test that finds either route fails (`AUTH-RED-05` and example 04 use only the two).

### 1.4 Database tests: `public.profiles` and RLS (`AUTH-RLS`)

Run in PGlite against `supabase/migrations/*.sql` plus a small shim for `auth.users`, the `anon` and `authenticated` roles and `auth.uid()`. Each case is run as the Data API would: role switched with `set local role`, verified claims in `request.jwt.claims`, rolled back after.

| Id | Case | Expected |
|---|---|---|
| AUTH-RLS-01 | Insert into `auth.users` | a `profiles` row with role **`user`** (trigger default) |
| AUTH-RLS-02 | Sign-up with `{"role":"super_admin"}` in `raw_user_meta_data` and in `raw_app_meta_data` | still `user` (metadata ignored) |
| AUTH-RLS-03 | User A selects | only A's row; B's row is invisible, also by `where id = B` |
| AUTH-RLS-04 | A token carrying a forged `user_metadata.role` | no extra rows |
| AUTH-RLS-05 | `authenticated` token with no `sub` | no rows |
| AUTH-RLS-06 | `anon` select | denied (`42501`), or no rows |
| AUTH-RLS-07 | The owner runs `update public.profiles set role = 'super_admin'` for their own row, and for all rows | **denied** (`42501`: grant revoked and no policy); role unchanged |
| AUTH-RLS-08 | `insert` (including an explicit `role = 'super_admin'`), `delete`, `truncate` as `authenticated` and as `anon` | denied |
| AUTH-RLS-09 | `public.handle_new_user()` called as a client | denied (execute revoked) |
| AUTH-RLS-10 | The trigger function is `security definer` with `search_path` empty and uses schema-qualified names | catalog query; a version without `set search_path = ''` fails sign-up in the real service, so this is also asserted by a sign-up insert that must succeed |
| AUTH-RLS-11 | RLS is enabled on **every** table in `public`; the only policy on `profiles` is one `SELECT` for `authenticated` using `(select auth.uid()) = id` | catalog query, so a new table without RLS fails the suite |
| AUTH-RLS-12 | The `role` check constraint refuses any value but `user` and `super_admin` | |
| AUTH-RLS-13 | Delete the auth user | the profile is deleted (cascade) |
| AUTH-RLS-14 | The lead's one-time promotion, as the migration owner role (the SQL editor), works, and the promoted user then reads `super_admin` | |
| AUTH-RLS-15 | **Expect-fail:** `EXTRA_SQL=broken-policy.sql` (an `update` grant plus an "update own row" policy, the example in Supabase's managing-user-data guide) makes AUTH-RLS-07 (both cases) and AUTH-RLS-11 (one policy only) fail; 3 of 15 tests failed on 2026-12-11 | proves the suite bites; its row in `knowledge/run-all-examples.sh` is an expect-fail check |
| AUTH-RLS-16 | After the real migration is applied to the **real project**, read-only catalog queries (`role_table_grants`, `pg_policies`) show the same grants and policies | **manual, once** (§1.7): PGlite does not have Supabase's default privileges |

### 1.5 End-to-end auth flows (Playwright, Supabase mocked)

Every request to `https://*.supabase.co/**` is answered by a route mock (wildcard, because a Deploy Preview build holds the real project ref; Free has no env scopes, D-004). A catch-all route aborts and records any other off-origin request, and each test ends with `expect(blocked).toEqual([])`. A test that proves the guard itself bites sends a request to an unmocked host and expects it to be recorded. Example 04's stand-in follows the canonical routes (`docs/architecture/auth.md` §7): `/auth/callback` is the **Google (PKCE) return only**, and `/auth/confirm?token_hash=…&type=email|recovery` is **every email link**. Email flows are **code-first** (a 6-digit code typed on the screen the person is already on, `verifyOtp`, `autocomplete="one-time-code"`); the link is the fallback and needs no PKCE verifier. A session is **seeded** into `localStorage` with a fake token, never saved from a real sign-in (Playwright warns against committing browser state files: <https://playwright.dev/docs/auth>). The clock is pinned.

Acceptance criteria from `docs/design/ux/auth-flows.md` §8, and where each is tested:

| AC | What | Test |
|---|---|---|
| A1 | Signed out at launch: no auth alert, sheet or banner; **no request to Supabase**; the forecast loads | example 04 |
| A2 | Paste works, right `autocomplete`, no `autocomplete="off"` | example 04 (a real `Control+V`; fails against `BROKEN=paste`, `BROKEN=autocomplete`) |
| A3 | Sign-up and reset look the same for a known address, an unknown one and a per-address email limit | example 04 |
| A4 | Wrong credentials: one alert, never says which part | example 04 |
| A5 | Tab stays in the sheet, Esc closes, focus returns to Account | `knowledge/ux-designer-apple-hig/examples/03-targets-focus-and-sheet`, repeated in the build suite for each auth view |
| A6 | Invalid email: focus, `aria-invalid`, `aria-describedby` | example 04 |
| A7 | Supabase unreachable: the forecast works; the Agents page shows only "unavailable" and nothing from the console | example 04 |
| A8 | `user` gets 403: only the denied screen, no console content | example 04 |
| A9 | Expired refresh token → expired panel, **Approve not retried**; network failure only → stays signed in | build phase: mock `grant_type=refresh_token` with `refresh_token_not_found`, then with an aborted request |
| A10 | `/auth/confirm` with a good `token_hash` verifies **nothing until Continue is tapped**; a used, missing or foreign-`type` link shows the expired screen; `/auth/callback?code=` with no verifier shows "Finish where you started"; `code` and `token_hash` are gone from the URL afterwards; a `token_hash` at `/auth/callback` verifies nothing | example 04 (all of these; Google PKCE proven by SHA-256 of the verifier) and build phase (an expired Google code) |
| A10b | The check-your-email screen: the code field is `autocomplete="one-time-code"`, accepts paste, and a wrong code shows `auth.error.codeInvalid` with the same text for a known account, an unknown address and a sign-up for an existing address | example 04 (a real `Control+V`; `verifyOtp` body is `{email, token, type: "email"}` for sign-up and `type: "recovery"` for a reset) |
| A10c | **Sessions after an email link (D7).** `type=email`: `signOut({ scope: 'local' })` is the very next Auth call after `verifyOtp` succeeds, and `localStorage` holds no session afterwards (the page says "sign in"). `type=recovery`: the session is kept **only** for the new-password form (no sign-out before `updateUser`; a refused password such as `weak_password` signs nobody out); after `updateUser` succeeds `signOut({ scope: 'global' })` follows immediately, `localStorage` is empty, the heading is `auth.recovery.doneLink` and a Sign in link is offered. The in-app **code** path is unchanged: `others`, still signed in, `auth.recovery.done` | example 04 ("a good sign-up link", "a recovery link: the session lives only for the form…", "…whose new password is refused signs nobody out", and "reset code" for the `others` path). Mutations in its README fail the named tests |
| A11 | Google button: exact label, `G` hidden from assistive technology, ≥ 44 px, same width as Sign in, each theme | example 04 (light), build phase (every theme) |
| A12 | 200 % text and the Spanish deck at 320 px: no truncation, no sideways scroll | build phase, `page.setViewportSize` 320 px with a larger root font size |
| A13 | No auth string says "safe", "log in", `!`, or whether an account exists | `node lint-copy.mjs` from `knowledge/ux-designer-apple-hig/examples/02-copy-deck-lint`, run on every copy change |

More flows to cover in the build phase: sign-up then **check your email** (focus on the heading, the resend cool-down is not announced every second); the resend cool-down (60 s, not announced every second; example 04 only checks that Send again repeats the request); the reset flow by link (`/auth/confirm?type=recovery`) and by code are in example 04 (see A10c), but whether `PASSWORD_RECOVERY` also fires after `verifyOtp` is **to verify** (the stand-in does not wait for that event); Google `access_denied` and `provider_disabled`; the re-auth dialog at Approve (the proposal survives a Google redirect); sign out sends scope `local`, sign out everywhere `global`; a signed-in `user` never sees the "Open the Agents page" link (a hint only, so the server check is what is tested).

**Asserted on every sign-in test:** requests carry the **publishable** key and no header or body contains `sb_secret_` or `service_role`; the token reaches `/api/*` only as `Authorization: Bearer`, with no cookie; `redirect_to` is exactly the allow-listed URL (`/auth/callback` for Google, `/auth/confirm` for sign-up and reset emails); for Google a PKCE `code_challenge` is sent and the `code_verifier` hashes to it, while the email-link and code paths send no PKCE exchange at all. After a password change the sign-out scope depends on **how the person got in** (security review D7, Wren's two Done states): by the typed **code** in the sheet, `signOut({ scope: 'others' })` once, this device stays signed in, copy `auth.recovery.done` ("Password updated. You're signed in."); by the **link** at `/auth/confirm?type=recovery`, `signOut({ scope: 'global' })` once after `updateUser` succeeds, nobody stays signed in, copy `auth.recovery.doneLink` ("Password changed. Sign in with your new password."). A sign out from the Account sheet sends `local`. The minimum password length shown is `{min}` = 15 (Ellis's proposal; the test reads the same constant as the hint). After a chat, a job and an Approve the console has written nothing to `localStorage`, `sessionStorage` or IndexedDB except Supabase's own key (`SEC-15`, build phase).

**Accessibility in every auth state (axe):** sign in idle, field errors, wrong credentials, create account, forgot password, check your email, unavailable, signed in, Agents (200, 403, 401 expired, unreachable), check your email with a wrong code, set a new password (idle, field error, done) in the sheet **and** on `/auth/confirm`, `/auth/confirm` (ready for email and for recovery, confirmed, used or expired, unavailable), callback (confirmed, other browser, expired), the re-auth dialog; each in light and dark. Tags `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa`.

### 1.6 Device pass for auth (per release, until every cell is filled)

The matrix is Pip's (`knowledge/mobile-pwa-expert/docs/auth-in-installed-pwas.md` §8): 14 rows covering iPhone Safari and Home Screen app, Android Chrome and WebAPK, email and password, Continue with Google, sign-up with the emailed code and with the link, reset with the code, a `?code=` with no verifier, airplane mode at `/auth/callback`, Cache Storage contents, and offline after sign-out. Every cell is **unconfirmed** today. Record the device, OS and browser version for each row in `tests/reports/auth-devices-<date>.md`. If Google sign-in cannot finish inside the iPhone Home Screen app, the fallback is Pip's (hide the button in standalone on iOS, offer email and password); that needs the lead's and Wren's agreement and is **not** done before the pass.

### 1.7 Live checks (by hand, once, never in CI)

The mocks assume things that no page read confirms. Before the commit path is enabled, someone runs these against a **throwaway** Supabase project (never the production project, never the lead's account; no secret key is created) and writes the results to `tests/reports/auth-live-checks-<date>.md`:

1. `GET /auth/v1/user` with a token from a session that was then signed out: does it answer `session_not_found` (feeds `AUTH-APR-01`)?
2. The real `aud` of an access token: string or array (`AUTH-API-06`).
3. Do `amr` timestamps stay fixed across a refresh (`AUTH-APR-04`)?
4. What `signUp` returns for an address that already has an account, and whether `email_not_confirmed` needs the right password first (Wren's verify list, AC-A3 and AC-A4).
5. Record one real response of each kind into `tests/fixtures/` (token, error bodies, `recover`, `signup`).
6. After the migration: `role_table_grants` and `pg_policies` on `public.profiles` (`AUTH-RLS-16`).
7. The JWKS URL lists the ES256 key, and the guard accepts a real token (`AUTH-API-14` with a real project).
8. `SEC-01`: 35 `GET /auth/v1/user` calls from one IP within 5 minutes; record whether hosted Supabase answers 429.
9. `SEC-02`: with a production-style list, `redirect_to=https://evil.example/…` falls back to the Site URL; on a **scratch** project only, a `**` host pattern accepts a foreign host (proves why `AUTH-RED-04` bans every wildcard).
10. `SEC-17`: an unconfirmed password sign-up for address X, then a Google sign-in with X: the password identity is removed and that password cannot sign in.
11. Email links: record what `verifyOtp({ email, token, type })` and `verifyOtp({ token_hash, type })` return on a real project for `email` and `recovery`, and whether `PASSWORD_RECOVERY` fires after `verifyOtp`; that the link-verified session is gone afterwards (D7: `local` after `type=email`, `global` after a `type=recovery` password change); example 04 only proves we make those calls, not what the real Auth server does with them.

### 1.8 Threats to test ids (for `docs/security/`)

| Threat | Test ids |
|---|---|
| Account takeover (credential stuffing, linking, unconfirmed email) | Supabase's own limits are not ours to test; `AUTH-API-20` (old cookie ignored), AC-A3 and AC-A4 (no enumeration), live check 4 |
| OAuth redirect abuse, open redirect | `AUTH-RED-01..05`, A10, PKCE proof in example 04, `SEC-02` (live) |
| Role escalation (metadata, profiles write, forged claim, `search_path`) | `AUTH-RLS-02..15`, `AUTH-API-11..15` |
| Token theft by XSS from `localStorage` | `AUTH-SCAN-*`, "model output renders as text" (§1.2), the CSP header test (Penny), the allow-list denies `src/auth/**` |
| Token replay after sign-out | `AUTH-APR-01..04`, `AUTH-API-15`; the window with `standard` routes is accepted and documented |
| Supabase paused or down | `AUTH-API-16..18`, A7 |
| Leaked or configured secret key | `AUTH-ENV-01..07`, `AUTH-SCAN-01..02` |
| Jobs outliving the token | `AUTH-JOB-01..12`, `AUTH-APR-09` |

The full `SEC-*` list from `docs/security/threat-model.md` §4 is mapped in §1.9.

### 1.9 Ward's `SEC-01..SEC-20` and the `AUTH-*` ids

`docs/security/threat-model.md` §4 lists twenty test ids. Where one overlaps an `AUTH-*` row, the `AUTH-*` row holds the test and the `SEC-*` id is its alias (both stay in the sheet that goes to Ward). Kinds: **CI** runs in every build, **live** is by hand against a throwaway project (§1.7, never in CI), **release** is a checklist item.

| SEC | What | Kind | Where it lives in this doc |
|---|---|---|---|
| SEC-01 | 35 `GET /auth/v1/user` calls in 5 min: does Supabase answer 429? | live | §1.7 check 8 |
| SEC-02 | Redirect matching: evil `redirect_to` falls back; a `**` host pattern accepts a foreign host (scratch project) | live | §1.7 check 9; `AUTH-RED-04` is the repo-side lint |
| SEC-03 | Functions import only types from `src/**` | CI | `AUTH-CI-01` |
| SEC-04 | Each secret is read only in its own Function (grep test) | CI | `AUTH-CI-02` |
| SEC-05 | `flowType: 'pkce'` and explicit client options | CI | `AUTH-CI-03` |
| SEC-06 | Credentials in the URL give 400; `OPTIONS` gives 405 without CORS headers | CI | `AUTH-API-23` (extends `AUTH-API-21`) |
| SEC-07 | Negative role cache: at most one read per 60 s; promotion within 60 s; demotion still immediate | CI | `AUTH-API-24` |
| SEC-08 | Approve with `session_id` missing, malformed or nil | CI | `AUTH-APR-14` |
| SEC-09 | Re-auth ignores refresh, recovery, otp, magiclink, signup; future timestamps beyond 30 s; TOTP step-up passes | CI | `AUTH-APR-16` (with `AUTH-APR-03`, `AUTH-APR-04`) |
| SEC-10 | MFA required: `aal1` gives `mfa_required` | CI (if the lead decides) | `AUTH-APR-17` |
| SEC-11 | Any `VITE_*` other than the public pair fails the scan; an `anon` JWT passes | CI | `AUTH-SCAN-10` and `AUTH-SCAN-06` |
| SEC-12 | Proposal content naming the session key or the verifier key outside `src/auth/**` is rejected; red-flag labels are shown and named in the Approve confirmation | CI + E2E | §1.2 content bullet; the red-flag labels are an E2E case in the build phase |
| SEC-13 | The narrowed deny list at proposal and approve | CI | §1.2 first bullet |
| SEC-14 | `getUser` returns another user's id, or 429 | CI | `AUTH-APR-15` |
| SEC-15 | The console writes nothing to web storage except Supabase's own key | E2E | §1.5 "Asserted on every sign-in test" |
| SEC-16 | The logger redacts `authorization`, `apikey`, `cookie`, JWT-shaped strings | CI | `AUTH-LOG-01` (with `AUTH-ENV-07`, `AUTH-APR-13`) |
| SEC-17 | Unconfirmed password sign-up, then Google with the same email | live | §1.7 check 10 |
| SEC-18 | Release checklist: Confirm email on, legacy keys disabled, no secret keys, JWT expiry 900 s, ES256 key, sign-up setting, MFA on the lead's accounts | release | §3 Definition of done, last checklist item; written to `tests/reports/release-<date>.md` |
| SEC-19 | The deploy log shows exactly the 2 rate-limit rules, valid | release (Penny's Deploy Preview check) | §3; Tess reads Penny's result |
| SEC-20 | The diff hash in the review screen equals the one sent with Approve and the server's recomputation | E2E | `AUTH-APR-18` |

## 2. Accessibility target: WCAG 2.2 AA

WCAG 2.2 is the current W3C recommendation; new criteria compared with 2.1 that affect us:

| SC | Level | What it means for Beach Day |
|---|---|---|
| **2.4.11 Focus Not Obscured (Minimum)** | AA | The sticky header/bottom nav and the iOS install hint must not cover the focused element |
| **2.5.7 Dragging Movements** | AA | The swipeable 5-day strip and hourly chart need tap/button alternatives (prev/next buttons) |
| **2.5.8 Target Size (Minimum)** | AA | Targets ≥ **24 × 24 CSS px** (or spaced); we use **≥ 44 × 44** for the main controls, which is comfortable on phones |
| **3.2.6 Consistent Help** | A | Help/"About the score" link in the same place on every page |
| **3.3.7 Redundant Entry** | A | Remember the selected beach; don't make users re-pick. In the sign-in sheet the email typed earlier is kept between views |
| **3.3.8 Accessible Authentication (Minimum)** | AA | Sign-in, create account and reset: allow paste and password managers; no cognitive puzzles; **Continue with Google** is the alternative that needs no password (§2.2) |

Plus the classics that bite weather apps:

- **Colour is never the only signal (1.4.1):** the score uses colour **plus** the text label (Great/Good/Fair/Poor) and the number; advisories use an icon **plus** text; form errors use an icon **plus** text.
- **Contrast (1.4.3 / 1.4.11):** text ≥ 4.5:1 (≥ 3:1 for large text), and chart lines/score-ring/focus indicators ≥ 3:1 against adjacent colours. Check the "sandy" palette in both light and dark mode, and in **bright sunlight** (on the beach!): prefer a high-contrast palette. The Google button keeps Google's own colours, so check them separately in both themes.
- **Charts (1.1.1):** every chart (hourly score, wind, waves) has a **text/table alternative** ("Best 9 am–1 pm; rain 60 % after 3 pm") and is not a canvas-only image. SVG with `role="img"` + `aria-label`, or a visually hidden data table.
- **Units read correctly:** "82°F" is read inconsistently by screen readers; use `<abbr title="degrees Fahrenheit">°F</abbr>` or visually hidden text, and spell out "miles per hour" in labels.
- **Reflow and zoom (1.4.10 / 1.4.4):** works at 320 CSS px width and 200 % text; **don't disable pinch-zoom** in the viewport meta.
- **Motion:** respect `prefers-reduced-motion` (no animated waves for those users).
- **Language:** `<html lang="en">`, and `lang="es"` on any Spanish copy (a large share of South Florida speaks Spanish; i18n is a good v2 candidate).
- **Status messages (4.1.3):** "Updated 7:42 am", "You're offline: showing the last forecast" and errors go in an `aria-live="polite"` region; chat streaming output in a live region that announces **complete sentences or the finished message**, not every token (use `aria-busy="true"` while streaming). Auth screens have one polite `status` and one `alert` region per view, present in the DOM before they fill.
- **Forms:** the beach picker is a native `<select>` or an accessible combobox with a `<label>`; the console chat input has a visible label; the "Approve & deploy" button is a real `<button>` behind a confirmation dialog (focus-trapped `<dialog>`, Esc closes, focus returns). Auth fields have visible labels (no placeholder-as-label), the right `autocomplete`, errors tied with `aria-describedby`, and a Show password button of at least 44 px.
- **Diff view:** use semantic markup (`<ins>`/`<del>` or a table with headers) and don't rely on red/green alone (prefix lines with +/−).
- **Standalone PWA:** there's no browser back button, so provide in-app navigation and handle the Android back gesture via history state. Every auth sheet has Close and every landing page has "Back to the forecast".

### 2.1 Manual accessibility checks per release

1. Keyboard only: tab through everything; visible focus; no traps; the dialog returns focus.
2. **VoiceOver on iPhone** (Safari and installed standalone app) and **TalkBack on Android Chrome**: pick a beach, hear the verdict and reasons, open the hourly details, use the chat.
3. 200 % text and a 320 px viewport.
4. High contrast / forced colours (Windows) for the console on desktop.
5. Reduced motion on.

### 2.2 Manual checks for the sign-in screens (SC 3.3.8 and friends)

Axe cannot show that a password manager fills a form. Per release, in `tests/reports/a11y-<date>.md`:
1. **Password managers:** iOS Passwords (Safari and the Home Screen app), Chrome's manager on Android, and one third-party manager each offer to fill and to save on sign-in, create account and set-new-password. Check `autocomplete="username"` on the sign-up email (Wren's verify item).
2. **Paste** into every field with the system clipboard, on desktop and on a phone.
3. **VoiceOver and TalkBack:** the sheet announces its heading when it opens; errors are read when focus lands on the field; "Signing in…" and "You're signed out." are announced without moving focus; the Google button reads "Continue with Google" with no stray "G".
4. **Keyboard:** Tab order matches `auth-flows.md` §4; Esc closes the sheet and focus returns to Account; no focus is hidden under the on-screen keyboard or a sticky bar (2.4.11).
5. 200 % text and the Spanish deck at 320 px on every auth screen (A12).
6. If CAPTCHA is ever switched on: which provider mode passes 3.3.8 is **to verify** first (Wren).

## 3. Definition of done (every PR from an agent)

- [ ] Unit tests for new logic; e2e updated if UI flows change; axe has no serious/critical issues, **in every auth state a change touches**.
- [ ] No new secrets or env reads in `src/**`; allow-list respected.
- [ ] A new or changed `/api/*` route is in the 401/403 matrix (`AUTH-API-00` fails otherwise), and calls the one guard first.
- [ ] A change to `supabase/**`, the guard, the allow-list, the scan or the service worker updates its `AUTH-*` tests, and Ward reviews it.
- [ ] No test calls the real Claude, GitHub or Supabase; no real token or `storageState` file is committed.
- [ ] Copy for any new score reason/advisory/auth string reviewed (plain language, no "safe to swim"; `lint-copy.mjs` passes).
- [ ] Works offline (or degrades with a clear message).
- [ ] Deploy Preview checked on a phone-sized viewport.
- [ ] **Before `CONSOLE_COMMITS_ENABLED` is set to `true`** (D-007, accepted 2026-12-14): `AUTH-API`, `AUTH-ENV`, `AUTH-APR`, `AUTH-JOB`, `AUTH-SCAN`, `AUTH-RED` and `AUTH-RLS` are green, the live checks in §1.7 are written up, the release items `SEC-18` (Supabase settings) and `SEC-19` (exactly 2 rate-limit rules) are recorded, and the security expert has signed off.

## Sources

- W3C WAI, What's new in WCAG 2.2: <https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/> · WCAG 2.2: <https://www.w3.org/TR/WCAG22/> · Understanding SC 3.3.8: <https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html>
- Lighthouse releases (PWA category removed in v12): <https://github.com/GoogleChrome/lighthouse/releases> · Chrome, Revisiting installability criteria: <https://developer.chrome.com/blog/update-install-criteria>
- MDN, PWA best practices: <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Best_practices>
- MDN, ARIA live regions: <https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Guides/Live_regions>
- Playwright: <https://playwright.dev/docs/intro> · Mock APIs: <https://playwright.dev/docs/mock> · Authentication (do not commit browser state): <https://playwright.dev/docs/auth> · Accessibility testing: <https://playwright.dev/docs/accessibility-testing> · axe-core for Playwright: <https://github.com/dequelabs/axe-core-npm/tree/develop/packages/playwright> · Vitest: <https://vitest.dev/>
- Netlify CLI local development: <https://docs.netlify.com/api-and-cli-guides/cli-guides/local-development/>
- Open-Meteo docs (fixtures and variable names): <https://open-meteo.com/en/docs>, <https://open-meteo.com/en/docs/marine-weather-api>
- Supabase (the design under test): JWTs and JWKS <https://supabase.com/docs/guides/auth/jwts> · claims <https://supabase.com/docs/guides/auth/jwt-fields> · signing keys <https://supabase.com/docs/guides/auth/signing-keys> · PKCE <https://supabase.com/docs/guides/auth/sessions/pkce-flow> · redirect URLs <https://supabase.com/docs/guides/auth/redirect-urls> · Row Level Security <https://supabase.com/docs/guides/database/postgres/row-level-security> · managing user data <https://supabase.com/docs/guides/auth/managing-user-data> · API keys <https://supabase.com/docs/guides/api/api-keys> · error codes <https://supabase.com/docs/guides/auth/debugging/error-codes>
- PGlite (Postgres in WASM): <https://pglite.dev/> · jose: <https://github.com/panva/jose> · RFC 7636 (PKCE): <https://www.rfc-editor.org/rfc/rfc7636>
- Design and plan: [`architecture/auth.md`](architecture/auth.md) · [`design/ux/auth-flows.md`](design/ux/auth-flows.md) · [`04-agent-console.md`](04-agent-console.md) §5.2 · `docs/security/` (Ward, in progress) · `knowledge/mobile-pwa-expert/docs/auth-in-installed-pwas.md`
