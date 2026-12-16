# Agent Console security rules

> **Status:** the rules that depend on Supabase Auth are part of [D-007](../decisions.md#d-007-supabase-auth-replaces-the-console-password-gate), which the lead **accepted on 2026-12-14**. Accepting it did not decide the open lead items (L2 MFA, L3 console origin, L4 sign-up, auth.md §15), and commits stay off until the release gate in §11 passes. Rules marked **(any auth)** don't depend on the sign-in design. Owner: security-expert (Ward). Written 2026-12-14, fix round of review T11 applied 2026-12-15, build wave 1 (route codes §2.1, the built allow-list §3) 2026-12-15. The threat model they come from: [`threat-model.md`](threat-model.md). Route-by-route checks: [doc 04 §5.2](../04-agent-console.md). Design: [`architecture/auth.md`](../architecture/auth.md).
>
> Runnable proofs: `knowledge/security-expert/examples/01-approve-gate` (§1), `02-request-guard-csrf-origin` (§2), `03-path-allowlist-and-secret-scan` (§3, §5, §6); Juno's `knowledge/supabase-auth-engineer/examples/01–03` (RLS, the token and role guard, redirects). Facts read from Supabase's Auth server source: `knowledge/security-expert/docs/supabase-auth-server-facts.md`.

These rules win over anything in docs 03–05 that is weaker. If a doc disagrees, raise it with Ward through the orchestrator. Don't quietly pick the weaker one.

## 1. Approve (`POST /api/proposals/{id}/approve`)

Only the human lead approves, by clicking **Approve** in the console. No tool, job or agent can reach this route. The checks run in this order (cheap local refusals first). **Across modules** (review D6): the request guard (§2) refuses `x-job-mac` first; then `requireSuperAdmin(req, "approve", { deployContext })` in `_lib/auth.ts` runs #1–#3 (local: headers, deploy context, env) **before** it calls `verifyAccessToken(token, "approve")`. That call runs local token verification, the `profiles` read, then #4, #5, #6 and #7. So a refusal at #1–#3 makes zero JWKS, Data API, Auth-server and GitHub calls, and a Deploy Preview request without a token gets `403 not_production`, not `401`.

| # | Check | Refusal | Rule source |
|---|---|---|---|
| 1 | The request carries no job MAC header (`x-job-mac`) | 403 `job_mac_not_accepted` | auth.md §8: a job MAC is never authority here |
| 2 | `context.deploy.context === "production"` | 403 `not_production` | [D-003](../decisions.md); Deploy Previews see the same env vars on Free ([D-004](../decisions.md)) **(any auth)** |
| 3 | `CONSOLE_COMMITS_ENABLED === "true"`, exactly | 403 `commits_disabled` | Kill switch. Unset, `"TRUE"` or `"1"` all mean off **(any auth)** |
| 4 | `session_id` is a UUID and not the nil UUID | 401 `invalid_token` | The Auth server checks the session only when one is present (server facts §2) |
| 5 | **Recent sign-in** (§1.1) | 401 `reauth_required` | OWASP "Require Re-authentication for Sensitive Features" |
| 6 | `aal === "aal2"` if the lead turns MFA on (§1.2) | 401 `mfa_required` (new code, Needs → Ellis) | |
| 7 | **Auth server:** `getUser(jwt)` / `GET /auth/v1/user` with the same token returns 200 and `id === sub` | 4xx gives 401 `invalid_token` (a signed-out session gives `session_not_found`). 429, 5xx or no answer gives 503 `auth_unavailable` | auth.md §5; server facts §2 |
| 8 | Credit estimate ≥ 30. An unknown estimate counts as too low | 409 `credit_budget_low` | D-004 **(any auth)** |
| 9 | **Strong read** of the proposal; status is `pending`. Keep the read's ETag | 409 `not_pending` | Doc 04 §4 **(any auth)** |
| 10 | **Diff-hash binding** (§1.3), on the record read at #9 | 409 `proposal_changed` | **(any auth)** |
| 11 | Allow-list and content checks run again on the record read at #9 (§3) | 422 `proposal_invalid` | OWASP LLM: "Re-check authorization for every action at execution time" **(any auth)** |
| claim | **ETag-conditional write** of status `approving`, conditioned on the ETag from #9 | 412 from Blobs gives 409 `not_pending` | Review D4 **(any auth)** |

- **A refusal at #9, #10 or #11 writes nothing to the proposal.** It stays `pending`, and only an audit entry is written. A stale review screen must not kill a valid proposal: the lead reloads and approves again.
- #10 and #11 are pure computations on the record just read, so nothing needs claiming before them. Conditioning the claim on #9's ETag closes the gap between the checks and the claim: if anything wrote the proposal in between, the claim fails.
- After the claim there are two end states for a refusal: a proposed path changed on `main` since `baseSha` gives status `stale` and `409 proposal_stale`; GitHub refusing or failing gives status `failed` and `502 commit_failed` (§2.1). Neither state is reachable before the claim.

Only after the claim does the commit run (Otto's atomic Git Data API flow, doc 04 §4). The audit entry records the user id, `session_id`, proposal id, diff hash, sign-in time and commit SHA. **Never a token.**

### 1.1 Re-auth method (decided)
- **Rule:** the latest `amr[].timestamp` whose method is `password`, `oauth`, `totp`, `mfa/phone`, `mfa/webauthn` or `passkey` must be **≤ 600 s old** and no more than 30 s in the future.
  - `token_refresh`, `recovery`, `otp`, `magiclink`, `email/signup`, `invite`, `email_change`, `anonymous` and `mfa/recovery_code` never count. OWASP asks for re-authentication **after** account recovery, so a reset link isn't one.
  - A legacy string-only `amr` (no timestamps) doesn't count.
- **Why `amr`, not `iat`:** `iat` changes at every refresh. The `amr` timestamps come from `mfa_amr_claims.updated_at`, which only a sign-in or an MFA verification writes (server facts §1). So a stolen **refresh token** can mint fresh access tokens all day, but never one that passes this check.
- **Why not `reauthenticate()`:** I agree with Ellis and Kit. Supabase documents it for password changes, treats "the last 24 hours" as recent, and sends an emailed nonce (so Approve would depend on SMTP).
- **UX:** Wren's "Confirm it's you" dialog (`auth-flows.md` §4.7). Signing in again creates a new session that passes. With MFA, a TOTP step-up in the current session also passes.
- Google re-auth proves control of a live Google session in that browser. It can complete without the lead typing anything. That is one more reason for MFA (§1.2).
- **Named constants** (one place, read by the code and by AUTH-APR-03):
  - `REAUTH_WINDOW_S = 600`, `REAUTH_METHODS = ["password", "oauth", "totp", "mfa/phone", "mfa/webauthn", "passkey"]` and `SKEW_S = 30`.
  - In the build they are exported from `netlify/functions/_lib/supabase-auth.ts` (Juno). Today they live in `knowledge/security-expert/examples/01-approve-gate/approve-gate.ts`.
  - Changing the window or the method list is a security change: Ward reviews it.
- Tests: AUTH-APR-03 and AUTH-APR-04 (doc 05 §1.3). Live checks 1 and 3 (doc 05 §1.7).

### 1.2 MFA for `super_admin` (lead decision, plan §5 Q2)
- **Ward's recommendation:** enrol TOTP and require `aal2` at Approve **before `CONSOLE_COMMITS_ENABLED` is first set to `"true"`**.
- Without it, whoever controls the lead's email (password reset) or Google account controls `main`.
- If the lead declines, record it as an accepted risk under L2 (auth.md §15). Accepting D-007 did not decide it.
- Supabase's own caveat: removing a factor downgrades `aal` only "after the refresh interval has lapsed". That is ≤ 900 s with our expiry.

### 1.3 Diff-hash binding
- **Hash:** `diffHash = SHA-256(JSON ["beachday-proposal-v1", id, baseSha, [[path, action, sha256(content) | null] …sorted by path]])`.
- **Flow:** it is computed when the proposal is stored. The review screen shows it (short form) and sends it back with Approve. The server **recomputes** it from the stored record, never reading a stored hash back, and compares it with `timingSafeEqual`.
- **Proposals are immutable:** "Ask agent to revise" creates a new proposal id. This closes the gap between review and commit (a job or a Blobs write changing the files after the lead looked).

### 1.4 Token lifetime (Ellis's question): **900 s confirmed**
- Supabase: "We do not recommend going below 5 minutes for the JWT expiration time", and "Most applications should use the default expiration time of 1 hour". Source: <https://supabase.com/docs/guides/auth/sessions>
- 15 minutes bounds the window in which a signed-out or stolen access token still passes the `standard` routes, at the cost of 4 refreshes an hour per open tab. The token endpoint allows 150 per 5 minutes per IP.
- It is set in the dashboard (Auth settings → Sessions, per that page). Under the lead's setup step 3 (auth.md §14).

## 2. Every `/api/*` route
Order: env guard (§6) → request guard → `requireSuperAdmin(req, level)` → route logic.
- **Request guard, in this order** (local, no network call; `examples/02-request-guard-csrf-origin`, doc 04 §5.2 step 2):
  1. `OPTIONS` or an unserved method: `405 method_not_allowed`, with no `Access-Control-Allow-*` header.
  2. An `x-job-mac` header on any route except `agent-run`: `403 job_mac_not_accepted` (review D3). A request never carries mixed authority. A MAC header on a browser route is a bug or an attack.
  3. A credential in the URL: `400 credentials_in_url`.
  4. CSRF defence in depth on POST (below): `403 cross_site`.
  5. No single bearer token: `401 no_token` with `WWW-Authenticate: Bearer`. **Exception, Approve only** (D6): the guard hands a missing token on, and `requireSuperAdmin` answers `401 no_token` after #1–#3, so a Deploy Preview gets `403 not_production` first.
- **Credentials only from `Authorization: Bearer <one JWT>`.** Never from a cookie, a query string or the body.
  - Any `access_token`, `refresh_token`, `token`, `jwt`, `apikey`, `code` or `token_hash` query parameter gives 400.
  - `/api/*` sets no cookies.
- **Why CSRF doesn't reach `/api/*` now:** the browser attaches cookies by itself, but never an `Authorization` header. Setting that header cross-origin forces a CORS preflight, and we answer none (MDN CORS; OWASP: "requests with custom headers are automatically subject to the same-origin policy").
- **Defence in depth, kept:** POST needs `Sec-Fetch-Site: same-origin`, or, if that header is missing, `Origin` equal to the site origin. Otherwise 403.
- **No CORS:** no `Access-Control-Allow-*` header on any `/api/*` response. `OPTIONS` and unserved methods get 405.
- **Token checks (Juno's guard):**
  - Header `alg` is `ES256` (`RS256` only if the project ever uses RSA) with a `kid`, rejected **before** any key lookup or network call.
  - Signature against the project JWKS (cache ≤ 10 minutes).
  - `exp`, `iss === https://<ref>.supabase.co/auth/v1`, `aud` includes `authenticated` (string or array), `role === "authenticated"`, `is_anonymous !== true`, a UUID `sub`, and a UUID `session_id` that isn't the nil UUID.
  - `getClaims()` alone is **not** acceptable. It skips `iss`, `aud` and `role`, and falls back to the Auth server for HS256 or a missing `kid`.
- **Role:** `public.profiles.role` read per request with the caller's own token. Exactly one row with `super_admin`, else `403 not_super_admin` (review D1). Zero rows and two rows get the same code; there is no separate `no_profile`. Never from a claim, `user_metadata`, `app_metadata` or the browser.
- **Negative role cache (answer to Otto's question c):** each warm Function instance may cache "this `sub` is **not** `super_admin`" for ≤ 60 s.
  - This saves the Data API read when an ordinary signed-up user hammers a route.
  - It may **never** cache an allow: demotion must take effect on the next request.
  - A promoted account waits at most 60 s.
- **Fail closed:** JWKS, Data API or Auth unreachable gives 503 `auth_unavailable`. There is no fallback password and no "allow if Supabase is down".
- **Responses:** `Cache-Control: no-store` and a body of exactly `{"error": "<code>"}` (review D2). The code is one from the contract (`AuthFailureCode`, auth.md §2), from doc 04 §5.2 or from the request-guard list above. Never prose, an upstream body or an internal sub-code (`forbidden`, `unauthorized`, `bad_header`, `no_profile`, `publishable_key_invalid` …). Finer reasons go only to the log.
- The Agents page renders nothing from the console until `GET /api/agents` returns 200.

### 2.1 Route codes (confirmed 2026-12-15, build wave 1)
Ellis proposed six route codes in `src/types/console.ts` (`RouteFailureCode`). **Confirmed**, with the conditions below. With the request-guard codes above, `AuthFailureCode`/`GateFailureCode` (auth.md §2) and the Approve codes (§1), they are the complete list of bodies `/api/*` may send (`API_ERROR_STATUS`). Doc 04 §5.2 lists them too (Needs → Otto).

| Code | Status | When | Conditions |
|---|---|---|---|
| `invalid_request` | 400 | Body isn't JSON, fails the schema, or is over a size cap | Only after `requireSuperAdmin` (a stranger learns nothing about the schema). Never echo the schema error or the input. |
| `not_found` | 404 | Unknown agent, job, proposal or conversation, **or one that isn't the caller's** | One code for "doesn't exist" and "not yours", so ids can't be probed. Only after `requireSuperAdmin`. |
| `rate_limited` | 429 | An app-level Blobs counter (doc 04 §5.5, §8 here) is used up | May send `Retry-After` (seconds). Netlify's own two rules answer 429 without our body; the console treats a 429 without a code as `rate_limited`. |
| `budget_exhausted` | 429 | `AGENT_DAILY_TOKEN_BUDGET` is used up | Checked before any Claude call. Not used for the credit budget, which is `409 credit_budget_low` at Approve. |
| `proposal_stale` | 409 | After the claim, a proposed path changed on `main` since `baseSha` | The proposal becomes `stale` (not `failed`); the lead asks the agent to revise. Zero writes to `main`. |
| `commit_failed` | 502 | After the claim, GitHub refused or failed (including after the one retry from step 1) | The proposal becomes `failed`. The body never carries GitHub's message; the log carries the status code only. **Before** marking `failed` after an ambiguous error (timeout, 5xx on the ref update), re-read `main` and look for a commit whose message has `Proposal: <id>`: if it is there, the proposal is `committed`, not `failed`. |

`RedFlagKind` (`src/types/console.ts`) is **confirmed** with eight kinds (Ellis added two on 2026-12-15). `_lib/allowlist.ts` defines the exact patterns behind each (§3) and emits all eight:
- `safety_copy`: a line that names D-002 wording or its links (safe to swim, rip current, lifeguard, beach flags, NWS / `weather.gov`, `nwsSurfZoneUrl`, lightning, high surf, heat advisory, UV index) was added, removed or changed. A deleted file that had such lines counts too.
- `runs_locally` (**Ward's definition, which wins over the type's comment**, Needs → Ellis to align it): code that runs outside a page view. That is every `tests/**` file, which runs on developer machines and in CI where real credentials sit in the environment, plus Node or runtime APIs (`node:`, `child_process`, `require(`, `process.*`) and persistent registrations (`registerProtocolHandler`, `periodicSync`, `backgroundFetch`, `pushManager`) anywhere.

## 3. Allow-list of paths agents may change (`_lib/allowlist.ts`, authoritative) **(any auth, plus the D-007 entries)**
Checked at proposal time **and** at Approve (§1 #11). Deny wins.

```ts
ALLOW = ["src/**", "public/**", "index.html", "tests/**", "docs/**", "README.md"]
DENY  = [
  "netlify/**", "netlify.toml", "public/_headers", "public/_redirects", ".claude/**", ".github/**",
  "package.json", "package-lock.json", "pnpm-lock.yaml", "vite.config.*", "tsconfig*.json",
  "**/.env*", "**/*.pem", "**/*.key", "public/sw.js",
  "console/**", "src/console/**",                       // the console can't rewrite its own diff view or Approve button
  "src/pwa/**",                                         // install and update code persists on phones
  "src/auth/**", "auth/**", "public/auth/**", "supabase/**",   // sign-in code and pages, migrations, RLS (D-007)
  "src/types/auth.ts",                                  // the guard's contract
  "docs/decisions.md", "docs/security/**", "tests/security/**",   // the rules and the tests that enforce them
  // added in build wave 1 (2026-12-15), see "Additions" below
  "**/netlify.toml", "**/_headers", "**/_redirects", "**/package.json", "**/package-lock.json", "**/pnpm-lock.yaml",
  "**/yarn.lock", "**/.npmrc", "**/.nvmrc", "**/vite.config.*", "**/vitest.config.*", "**/vitest.workspace.*",
  "**/playwright.config.*", "**/postcss.config.*", "**/tsconfig*.json", "scripts/**",
  "**/.git", "**/.git/**", "**/.gitattributes", "**/.gitmodules", "**/.vscode/**", "**/.idea/**", "**/.husky/**", "**/.devcontainer/**",
  "**/*.p12", "**/*.pfx", "**/id_rsa*", "**/id_ed25519*", "**/.netrc",
  "public/manifest.webmanifest",
  "public/console/**", "public/console.*", "public/auth.*", "public/api/**", "public/.well-known/**",
  "src/types/console.ts", "tests/unit/security/**", "tests/auth/**",
  "src/ui/auth/**",                                     // added in wave 3 (review F-01)
  "src/ui/appearance.ts", "src/ui/copy-pending.ts", "src/ui/copy.ts", "src/ui/dom.ts", "src/ui/links.ts",
  "src/ui/sheet.ts", "src/ui/shell.ts", "src/ui/assets/icons.svg", "src/ui/assets/google-g.svg",   // F-01 page graph
  "src/ui/tokens.css", "src/copy/console.en.json", "src/copy/auth.en.json",                         // F-10 (2026-12-16)
]
```
The code is the authority for the exact list: `netlify/functions/_lib/allowlist.ts` (`ALLOW`, `DENY`), tested in `tests/unit/security/allowlist.test.ts`.

**Additions in build wave 1 (2026-12-15), and why:**
- **Config files at any depth** (`**/package.json`, `**/tsconfig*.json`, `**/vite.config.*`, …): tools read nested configs (a nested `package.json` changes module resolution, a nested `tsconfig.json` changes how the bundler transforms that folder). `scripts/**` runs in the build with every env var visible. Root copies were already denied.
- **Git and editor metadata** (`.git`, `.gitattributes`, `.gitmodules`, `.vscode/**`, …): they change how git or an editor treats the checkout (editor tasks can run on folder open).
- **`public/manifest.webmanifest`:** install metadata persists on phones like `src/pwa/**`; `related_applications` with `prefer_related_applications` would send Android users to another app.
- **`public/console/**`, `public/console.*`, `public/auth.*`, `public/api/**`:** `public/**` is copied to the site root, so these would shadow the built console, the `/auth/` pages or `/api/` paths (pretty URLs can serve `console.html` for `/console`).
- **`public/.well-known/**`:** `assetlinks.json` or `apple-app-site-association` would let another app claim our links, including `/auth/callback?code=`.
- **`src/types/console.ts`:** same reason as `src/types/auth.ts`: the Functions compile against it.
- **`tests/unit/security/**`, `tests/auth/**`:** the allow-list tests and the 401/403 matrix enforce these rules, like `tests/security/**`.
- **Folders (Juno's wave-3 finding):** a path that is a folder holding a denied path is denied too (`src/auth`, `src/types`, `tests/unit`, `src/ui`, …). A Git tree entry for a folder path, whether a delete or a create that replaces the folder with a file, would remove everything under it.
- **The page-graph rule (wave-3 review F-01, orchestrator decision 2026-12-15):** every JS/TS module reachable from `auth/index.html` or `console/index.html` is on DENY. So are the image assets those pages load. The `/auth/` pages handle `?code=`, `token_hash` and the recovery session, and the console holds the Approve button: no agent-editable code may run there.
  - **Graph on 2026-12-15** (import walk from both entries; `console/index.html` loads no script yet): `src/ui/auth/**`, `src/ui/appearance.ts`, `copy-pending.ts`, `copy.ts`, `dom.ts`, `links.ts`, `sheet.ts`, `shell.ts`, `src/ui/assets/icons.svg`, `google-g.svg`, plus the already denied `src/auth/**` and `src/pwa/**`.
  - ~~Stay agent-editable: JSON copy and CSS~~ **Narrowed by review F-10 (orchestrator decision 2026-12-16):** CSS can't run script, but it can hide a red flag or a diff row (`display:none`) or add text (`::after`), and copy can relabel a flag or soften the Approve wording. So `src/ui/tokens.css`, `src/copy/console.en.json` and `src/copy/auth.en.json` are on DENY. **Sable (tokens.css) and Wren (the two decks) change them through git only**, with human review.
  - **Still agent-editable (recorded residual):** the shared deck `src/copy/en.json`, which `src/ui/copy.ts` also loads on both pages (shell strings), and CSS not reached from either entry. The fix is to move the strings those pages need out of `en.json`; until then the human diff review is the control, and L3 (own origin) removes the class.
  - Tess's graph test walks CSS and JSON from both entries too (F-10), so a new stylesheet or deck reached from them fails CI until it is denied.
  - **Keeping it true:** Tess's CI import-graph test fails when either entry reaches a module that isn't denied. Adding an import to these pages means adding the module to DENY in the same change, reviewed by Ward.
- **Case:** DENY is matched **case-insensitively**, so `Src/Auth/x.ts` or `.GIT/config` can't slip through on a case-insensitive checkout. ALLOW stays case-sensitive.

- **Paths:** reject absolute paths, `..` and `.` segments, backslashes, NUL, drive letters, non-normalised paths and paths over 200 characters. At most 10 files and 200 KB per file. No binary. The action is `create`, `update` or `delete` only.
  - Built version: a path may contain only ASCII letters, digits, `.`, `_`, `-` and `/`. That rejects `%`-encoding (`%2e%2e`), spaces, Unicode look-alikes and invisible characters, `:` (drive letters, NTFS streams) and `~` (8.3 names). No segment may end in `.` or be a Windows device name (`con`, `nul`, …), because Windows checkouts alias those to other files.
  - No path twice in one proposal (ignoring case), and no path that is a directory of another.
  - A file object has only `path`, `action`, `content` and (stored proposals) `oldContent`. Anything else, such as a `mode` or `sha`, is rejected. The commit uses mode `100644` only (no symlinks, submodules or executables): Otto, reviewed in wave 3.
- **Content rejected:**
  - `sk-ant-`, `github_pat_`, `gh[pousr]_`, private keys, `sb_secret_` and any JWT whose payload says `"role":"service_role"`.
  - `process.env` in `src/**`.
  - The Supabase session storage key (`sb-<ref>-auth-token`, `…-code-verifier`) anywhere outside `src/auth/**`.
- **Content rejected, added in the build:** NUL and other control characters (except tab, LF, CR, FF), lone surrogates, and **Trojan Source** bidi controls and invisible characters (U+202A–202E, U+2066–2069, U+200B, U+2060, U+FEFF after the start, Hangul fillers): they make the diff the lead reviews differ from the code that runs (CVE-2021-42574, <https://trojansource.codes/>). `process.env` and `Netlify.env` are rejected in all browser code (`src/**`, `public/**`, `index.html`). In code files (not `.md`/`.txt`), any `auth-token` or `code-verifier` fragment is rejected, so the session key can't be assembled from pieces.
- **Red flags (shown, not blocking):** storage or cookie access, the word "supabase", navigation or `sendBeacon`, `eval`/`new Function`, new `<script>`/`<iframe>`/workers, and absolute URLs to hosts other than Open-Meteo and NWS.
  - Built version (`RedFlagKind`): `storage` also covers the Cache API and `navigator.storage`; `supabase` also covers `getSession()`, token fields and imports from an `/auth/` module; `navigation` also covers `postMessage`, meta refresh and forms; `dynamic_code` also covers HTML sinks (`innerHTML`, `insertAdjacentHTML`, `document.write`), non-literal `import()`, `javascript:` and obfuscation helpers (`atob`, `fromCharCode`, computed `window[...]`); `new_script` also covers frames, objects, `serviceWorker.register` and `modulepreload`; `external_host` reads hosts after any number of slashes or backslashes, after userinfo (`@`) and in protocol-relative URLs. Known hosts: the Open-Meteo APIs, `weather.gov` and its subdomains, and `www.w3.org` (SVG namespace).
  - `new_script` and `external_host` mean **new**: when the stored proposal carries `oldContent`, only tags or hosts the old file didn't have count. The other kinds count on presence.
  - Flags are computed for every created or updated file except `.md` and `.txt`.
  - The review screen shows a "touches sensitive APIs" badge, and the Approve confirmation names each flag.
  - Why: tokens live in `localStorage` on the same origin as every allowed file (§10).
- **Answers to Otto's question (a):**
  - `src/types/auth.ts` is **denied**. It is cheap to deny, and loosening it would weaken the compile-time checks on the guard.
  - `tests/**` stays allowed **only while the Netlify build runs no tests**. If the build ever runs tests, `tests/**` moves to DENY, because test code would run with every env var visible (D-004).
  - `tests/security/**` is denied now: an agent mustn't be able to weaken the tests that hold these rules.
- **The `/auth/` pages (review D5):**
  - `public/auth/**` means **any static file the build would serve under `/auth/`**. Such a page runs on our origin and receives `?code=` or `token_hash`, and Supabase accepts any path on the Site URL host (server facts §4).
  - Today the design puts no file there. The landing page's HTML is a Vite entry at **`auth/index.html`** (repo root, like `console/index.html`), and its logic lives in `src/auth/**`.
  - `auth/**` is denied explicitly. Root `auth/` isn't on ALLOW today, so this entry only keeps a future ALLOW change (for example `*.html` or `**`) from opening it.
- Doc 04 §5.4 must match this list, including `src/types/auth.ts`, `auth/**`, `public/auth/**`, `tests/security/**`, the session-key content rule and the build-wave-1 additions above. Needs → Otto.
- **Open (Ward, build wave 1):** `tests/**` code runs on developer machines and in any CI that runs tests, with real credentials in the environment. Until `runs_locally` exists as a red flag, reviewers read every `tests/**` change in a proposal as executable code. If CI with secrets ever runs tests, `tests/**` moves to DENY.

## 4. GitHub tokens and the job MAC
- **`GITHUB_TOKEN`:** a fine-grained PAT, BeachDay only, Contents read/write, no Workflows, 90 days ([D-005](../decisions.md), unchanged). It is referenced **only** by the approve Function (`proposals.mts`).
- **`GITHUB_READ_TOKEN`:** the same recipe with **Contents: Read-only**. It is used only by the background run's `list_files`/`read_file`, the code that reads untrusted repo text and model output. A prompt-injected job holds no write credential.
  - **Second, narrow use (decided 2026-12-16, review F-12):** `GET /api/budget` (`budget.mts`) may use it for one call, the count of commits on `main` since the credit baseline (`countMainCommitsSince`), so the budget screen never shows more credits than Approve #8 allows. Nothing else in that file reads GitHub, and a failed count shows "unknown". `GITHUB_TOKEN` stays in `proposals.mts` only. SEC-04 allows exactly these two files for the read token.
- Both are visible to every Function and the build on Free (no scopes, D-004). So the split is enforced by a grep test (SEC-04) and review. Rotate both on the 90-day reminder.
- **`JOB_HMAC_KEY`:** ≥ 32 random bytes. Used only by `POST /api/jobs` (sign) and `agent-run` (verify).
  - The MAC is over the canonical `{jobId, userId, role, verifiedAt}`, compared with `timingSafeEqual`, and valid for ≤ 300 s after `verifiedAt` (it covers Netlify's two retries). The ETag claim then makes the run happen once.
  - `agent-run` never accepts a bearer token as authority. Approve never accepts a job MAC (§1 #1).
  - **AUTH-JOB-11 (reviewed: the requirement):**
    - Decode the presented MAC as strict base64url of exactly 32 bytes.
    - Compare it with the recomputed MAC bytes using `crypto.timingSafeEqual`, and only after checking equal length (the length is public).
    - Check the stored MAC and the header MAC both, before branching.
    - Never compare MACs as strings.
    - The reference is `examples/01-approve-gate/job-mac.ts`. Ward reviews the real `jobs.mts`/`agent-run.mts` against it in the build phase. No unit test can show timing.
  - A record that is correctly MACed but has a role other than `super_admin` is still refused.
  - A running job can outlive a sign-out or demotion by ≤ ~15 minutes. That is accepted, because a job can only produce a proposal and Approve re-checks everything.

## 5. Functions import only types from `src/**` **(any auth)**
- `src/**` is agent-editable. A runtime import from it into `netlify/functions/**` would run an approved agent change next to `ANTHROPIC_API_KEY`, `GITHUB_TOKEN` and `JOB_HMAC_KEY`.
- Only `import type`, `export type`, or `{ type A }` imports may point into `src/**`. No side-effect, dynamic or `require` imports.
- Enforced in CI with `check-imports.ts` (example 03, SEC-03). If the build adds path aliases, extend the check or ban aliases in Functions.

## 6. Environment variables and secrets **(Free plan: every variable is visible to builds and Functions)**
| Variable | Class | Used by |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | **public by design** (`sb_publishable_…`) | browser bundle and Functions |
| `ANTHROPIC_API_KEY` | secret | chat, agent-run ([D-006](../decisions.md): `ANTHROPIC_BASE_URL` must be unset) |
| `GITHUB_TOKEN` | secret | approve only |
| `GITHUB_READ_TOKEN` | secret | agent-run only |
| `JOB_HMAC_KEY` | secret | jobs, agent-run |
| `CONSOLE_COMMITS_ENABLED`, `AGENT_DAILY_TOKEN_BUDGET`, `GITHUB_OWNER`, `GITHUB_REPO` | config | Functions |
| `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET` | **removed** with D-007 | — |
| Any name or value matching the **canonical forbidden rule** below (`SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_KEY`, `SUPABASE_JWT_SECRET`, …) | **forbidden** | Every Function fails closed with `500 misconfigured`, and the build's `dist/` scan fails. The lead deletes Supabase secret keys and disables the legacy `anon`/`service_role` keys |

### 6.1 The canonical forbidden-secret rule (review F-03, one rule for every implementation)
- **Name:** a variable whose name matches
  `/(^|_)SERVICE_(ROLE|KEY)|^(VITE_|NEXT_PUBLIC_)?SUPABASE_.*(SECRET|JWT|SERVICE)/i`
  is forbidden **even when its value is empty**. Being set is the misconfiguration.
- **Value:** any variable whose value **contains** `sb_secret_`, or contains a JWT whose payload says `"role":"service_role"`, is forbidden. The test is a substring search, not `startsWith`, so a quoted or prefixed value still fails.
- **Public pair:** `VITE_SUPABASE_URL` missing, or `VITE_SUPABASE_PUBLISHABLE_KEY` missing or not starting with `sb_publishable_`, is also `500 misconfigured`.
- **Response:** one code, `500 misconfigured`, for every env-guard failure (review D2), so a response never tells an attacker which secret exists. The log names the offending **variable names**, never a value (AUTH-ENV-07).
- **One implementation:** `netlify/functions/_lib/supabase-auth.ts` (Juno) exports it, and every Function calls it first. Penny's `knowledge/netlify-engineer/examples/02-function-guards`, Juno's `knowledge/supabase-auth-engineer/examples/02-function-guard-jwt` and doc 05 AUTH-ENV-01/02 follow this text. The build-time reference is `forbiddenEnv()` in `examples/03-path-allowlist-and-secret-scan/scan-dist.ts`, with tests. Changing the rule is a security change: Ward reviews it.

- Build scripts never print or embed env values. No secret gets a `VITE_` prefix.
- **The public "sign-up closed" flag is not a `VITE_*` variable** (review D9). It is a committed constant in `src/auth/` (for example `SIGN_UP_OPEN` in `src/auth/config.ts`), owned by Juno and changed through git. `src/auth/**` is deny-listed, so no agent can flip it. It is **UX only**. The control is the Supabase setting "Allow new users to sign up", and the two must match (SEC-18). Widening the public `VITE_*` pair needs Ward's review.
- **`dist/` scan** (last build step, example 03). It **fails** on:
  - any variable caught by the canonical forbidden rule (§6.1), set in the build environment;
  - the values of `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `GITHUB_READ_TOKEN` and `JOB_HMAC_KEY`, and of any other non-`VITE_` variable whose name looks secret;
  - `sk-ant-`, `github_pat_`, `gh?_`, private keys and `sb_secret_`;
  - any service_role JWT;
  - **any `VITE_*` variable other than the public pair** (Penny's rule: Vite embeds every `VITE_*` value).
- It **passes** the URL and `sb_publishable_…`.

## 7. Logging, audit and browser storage **(any auth)**
- Logs redact `authorization`, `apikey`, cookies and any JWT-shaped string. Never log a token, a PKCE code, a `token_hash` or an email OTP. Failure logs carry the code (`invalid_token`, …), not the token or upstream body.
- The audit log (Blobs `audit`) records approve and reject decisions with the user id, `session_id`, proposal id, diff hash and outcome.
- **Chat drafts stay in memory only** (Wren's question in `auth-flows.md` §4.7). Nothing from the console goes into `localStorage`, `sessionStorage` or IndexedDB. Supabase's own session key is the only exception.
- **Sunlight preference (decided 2026-12-15, wave 3):** the console and `/auth/` pages **may read** Sable's Sunlight flag (`src/ui/appearance.ts`), on these conditions:
  - read-only, with a strict `=== "sun"` comparison (no parsing, never rendered, never used in a URL);
  - those pages never write it, and nothing else is read from web storage there;
  - the reader runs from a deny-listed module (`src/auth/**`, `src/console/**`), not by importing agent-editable `src/ui/**` code into those pages (review F-01).
  - A display preference holds no secret, so reading it is harmless. The risk is the code that reads it, not the value.

## 8. Rate limits (Free plan: 2 code-based rules)
**Confirmed, my security view: doc 04 §5.5 option B.**
- **Rule 1** on `chat.mts` (`/api/chat`): 10 / 60 s per IP. Chat is where spend starts before an exact cap can stop it.
- **Rule 2** on `proposals.mts` (`/api/proposals/*`, including Approve): **20 / 60 s** per IP. This is the value for the build. Penny's example uses 30; align it to 20 (Needs → Penny).
- **No third rule.** Free documents 2, and an invalid rule "does not fail the deploy" (Penny), so an extra rule could silently do nothing.
- `jobs.mts` and `agents.mts` have no platform rule. Their limits are Blobs counters keyed by the verified `sub`, plus the negative role cache (§2).
  - Job caps (≤ 2 running, ≤ 10/day, 5/min) are ETag-claimed.
  - App-level Approve limit: 5 per 5 minutes.
- My corrections to the rationale:
  - The Auth server source puts no limiter on `GET /user` (only on `PUT`). Whether hosted Supabase limits it is to verify (SEC-01). It doesn't change the choice.
  - Forged tokens never reach `getUser()` anyway: it runs only at Approve, after local verification and the `super_admin` read.
- Sign-in limits are Supabase's: 30 sign-ins or sign-ups per 5 min per IP, and 150 token requests per 5 min per IP. They replace our lockout.

## 9. Redirects and email links (D-007)
- **Supabase Redirect URLs:** exactly `https://<prod>/auth/callback` and `https://<prod>/auth/confirm`. Site URL = the production origin.
  - Localhost is allowed only in a separate development project, or removed before launch.
  - **No wildcard of any kind, and no Deploy Preview entry.** Juno's `lint-allowlist.ts` must pass on the exported list (AUTH-RED-04).
- **Answer to Ellis:** yes, `https://**--<site>.netlify.app/**` is an **open redirect to any host**. Supabase matches the glob against the whole URL, and `**` crosses `.` and `/`. With the real matcher, `https://evil.example/x--<site>.netlify.app/` matches (server facts §4). A single `*` stays inside one label but still admits every branch-deploy host.
- Supabase accepts **any path** on the Site URL's own host, whatever the exact entries say (server facts §4). So:
  - no page on our origin may redirect to a URL taken from input;
  - `next` values go through `safeNext` (same-origin paths only);
  - `/auth/*` sends `Referrer-Policy: no-referrer` and `Cache-Control: no-store`.
- `flowType: 'pkce'` is set explicitly and unit-tested (SEC-05). Email confirmation and reset are code-first (`verifyOtp`).
- **`/auth/confirm` doesn't leave a session behind (review D7).** The link opens in whatever browser the mail app picked, sometimes on a device that isn't the person's, and on Free sessions never time out (auth.md §6), so a session left there is a standing refresh token.
  - `type=email`: call `signOut({ scope: 'local' })` right after `verifyOtp` succeeds. The page already tells the person to sign in, and the copy is unchanged.
  - `type=recovery`: keep the session only for the new-password form. After `updateUser` succeeds, call `signOut({ scope: 'global' })` and show "Password changed. Sign in with your new password." (OWASP Forgot Password: "Ask the user if they want to invalidate all of their existing sessions, or invalidate the sessions automatically", <https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html>.) The fresh sign-in also gives a `password` `amr`.
  - The in-app **code** path (no route) is unchanged: `others` scope after a reset, and that device stays signed in.
  - Residual: an abandoned recovery form leaves a `recovery` session in that browser. `recovery` never passes Approve (§1.1).
- The service worker never touches `*.supabase.co`, `/api/*`, or `/auth/*` URLs with `code` or `token_hash` (Pip, AUTH-SW-01).
- Callback error text (`error_description`) is shown only as our own copy, never as HTML.

## 10. Same-origin code and the lead's session (answer to Otto's question b)
- **The risk:** every allowed path that ships script (`src/**` except the denied folders, `index.html`, `public/**`) runs on the same origin as `/console/`. Same-origin code can:
  - read `sb-<ref>-auth-token` (access **and refresh** token);
  - call `/api/*` as the lead, including Approve right after the lead re-authenticates.
- **What D-007 changes:** the old cookie design had the same-origin problem for calls (the cookie was sent to `/api/*` from any same-origin script). It was `HttpOnly`, though, so it couldn't be **taken away**. D-007 adds token theft (the refresh token keeps working off-device).
  - Re-auth (§1.1) stops a stolen token from approving later.
  - It can't stop script running **inside** the lead's browser at the moment they approve.
- **Is the narrowed allow-list plus CSP enough?** It is enough for the design phase. It is **not** enough on its own for enabling commits:
  - CSP can't stop a top-level navigation that carries the token away.
  - The narrowed list keeps the console's own code out of agents' reach, but not the public app's code, and the public app shares the origin.
- **Recommendation (High, TH-11):**
  - Serve the console from **its own origin**, for example a second Netlify project (or subdomain) built from the same repo that publishes only `console/**`, `src/console/**`, `src/auth/**` and types. Then nothing agent-editable ever runs where the lead's console session lives. OWASP: "Avoid hosting multiple applications on the same origin … use different subdomains instead."
  - Costs: another project's production deploys (15 credits each, but it changes only through git), one more Redirect URL, and the console isn't part of the installed PWA.
  - That is an architecture change: Needs → Ellis, then a lead decision.
- **If the lead keeps one origin:**
  - The human diff review of every browser-code proposal is the control, helped by the red-flag badge and MFA.
  - The lead records it as an accepted risk under L3 (auth.md §15) before commits are enabled. Accepting D-007 did not decide it.

## 11. Preconditions before `CONSOLE_COMMITS_ENABLED` is first set to `"true"` (release gate)
1. D-007 accepted by the lead: **met on 2026-12-14** ([decision log](../decisions.md#d-007-supabase-auth-replaces-the-console-password-gate)).
2. Every test id mapped in `threat-model.md` §3 passes in CI, and doc 05 §1.7 live checks 1–3 plus SEC-01 and SEC-02 have been run (on a throwaway project, then the real JWKS check).
3. The asymmetric ES256 signing key is active and the JWKS lists it. JWT expiry is 900 s. Confirm email is on. Custom SMTP is set up. No secret or legacy key is enabled. The Redirect URLs pass the lint. The "Allow new users to sign up" setting matches the `SIGN_UP_OPEN` constant (SEC-18).
4. Decisions recorded: MFA for `super_admin` (§1.2) and the console origin (§10), each either done or accepted as a risk.
5. Ward's go in `docs/security/reviews/`.
