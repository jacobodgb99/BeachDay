# 04 · End-to-end sign-in with Supabase mocked at the network layer

Part of the D-007 design (Supabase Auth, **Accepted 2026-12-14**; the lead's open questions on MFA, a console origin and sign-up stay open). Nothing here talks to a real Supabase project, Google, Claude or GitHub.

**What good looks like:** the real `@supabase/supabase-js` (2.120.0, bundled for the browser) runs in a tiny stand-in app (`site/`, not the production UI). Playwright answers every request to `https://abcdefghijklmnop.supabase.co/**` and `/api/agents` from route mocks, and aborts and records any other off-origin request. The suite asserts the acceptance criteria of `docs/design/ux/auth-flows.md` §8 against the real copy deck (`../../../ux-designer-apple-hig/examples/02-copy-deck-lint/copy.auth.en.json`, so a reworded or renamed string fails here).

Sources: Playwright mocking <https://playwright.dev/docs/mock>, Playwright authentication ("We strongly discourage checking [browser state files] into private or public repositories", <https://playwright.dev/docs/auth>), axe <https://playwright.dev/docs/accessibility-testing>, WCAG 2.2 SC 3.3.8 <https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html>, PKCE flow <https://supabase.com/docs/guides/auth/sessions/pkce-flow>, RFC 7636 (S256) <https://www.rfc-editor.org/rfc/rfc7636#section-4.2>.

## Files
- `build.mjs`: bundles supabase-js into `node_modules/.vendor/supabase.js` (git-ignored, about 220 KB). Run by the webServer command.
- `server.mjs`: static server. `BROKEN=paste|autocomplete|1` injects the classic 3.3.8 mistakes.
- `site/`: stand-in for `src/auth` plus screens (`app.js` account sheet with the code form, `agents.js`, `callback.js`, `confirm.js`). It uses `flowType: 'pkce'` and `textContent` only. **Routes follow `docs/architecture/auth.md` §7:** `/auth/callback` is the Google (PKCE) return only; `/auth/confirm?token_hash=…&type=email|recovery` is every email link and verifies with `verifyOtp({ token_hash, type })` only after a Continue tap. Emails are **code-first**: the 6-digit code is typed in the sheet (`autocomplete="one-time-code"`, `verifyOtp({ email, token, type })`).
- `tests/supabase-mock.ts`: the fixture (Supabase routes, `/api/agents` route, catch-all abort, pinned clock, axe helper).
- `tests/auth.spec.ts`: 34 test runs: 28 behaviour tests plus 3 axe tests (sheet states, signed-in and Agents states, `/auth/confirm` states) that each run in light and dark.
- `playwright.config.ts`: built to be stable under load (a free random port per run, `reuseExistingServer: false`, one worker, 60 s test and 15 s expect/action timeouts, no retries). See "The flake" below.

## Run
From `knowledge/`:
```bash
npx playwright test -c qa-engineer/examples/04-e2e-auth-mocked-supabase/playwright.config.ts --trace off
BROKEN=1 npx playwright test -c qa-engineer/examples/04-e2e-auth-mocked-supabase/playwright.config.ts --trace off   # must FAIL (exit 1)
```
Result (2026-12-15, Playwright 1.63, Chromium, Pixel 7 profile, security-review fix round): **34 passed** (about 45 s); with `BROKEN=1`: **4 failed, 30 passed**, exit 1 (AC-A2, AC-A10b, and the two tests that paste into the new-password field, one in the sheet and one on `/auth/confirm`). Earlier, on 2026-12-11, the first version had 21 runs and `BROKEN=1` failed 1. WebKit (the iPhone project) is not run: the container has no WebKit.

Suggested rows for `knowledge/run-all-examples.sh` (Kit owns the runner):
```
run "qa 04 e2e auth, supabase mocked"        ok   . $PW -c qa-engineer/examples/04-e2e-auth-mocked-supabase/playwright.config.ts
run "qa 04 broken 3.3.8 must fail"           fail . env BROKEN=1 $PW -c qa-engineer/examples/04-e2e-auth-mocked-supabase/playwright.config.ts
```

## The flake (2026-12-14) and the fix
In the full runner 8 of 33 cases failed on the `android` project; alone, 33 of 33 passed. The tests share no state, so the cause was the run, not the suite. Changes (all in `playwright.config.ts` and `server.mjs`):
1. **A free random port per run** (`QA04_PORT`, set once in the config so the workers inherit it; `PORT` overrides it). It was a fixed 4175, shared with the frontend example. Two runners at once, or a leftover server, then answered for each other, and the `BROKEN=1` server (`autocomplete="off"`, paste blocked) could serve a normal run: that is how AC-A2 failed in Ward's full runner (2026-12-15) while it passed alone.
2. **`reuseExistingServer: false`:** a leftover server (for example the `BROKEN=1` one) can no longer serve the next run; a busy port fails loudly.
3. **One worker, `timeout` 60 s, `expect` 15 s, action 15 s, navigation 30 s, no retries.** Chromium plus axe on a loaded machine overran the 5 s `expect` default. Retries stay off because they would hide the next real flake.
The exact cause of the 2026-12-14 failure was not reproduced (it needs the load of the whole runner), so the evidence is the runner run twice, below.

## Mutation checks (each one broke the stand-in on purpose; the named test failed, then the file was restored)
| Mutation | Test that failed |
|---|---|
| `BROKEN=paste` (paste blocked) | AC-A2 |
| `BROKEN=autocomplete` (`autocomplete="off"`) | AC-A2 |
| `flowType: 'implicit'` | "redirect uses the exact allow-listed URL and a real S256 challenge" |
| Agents page sends no `Authorization` header | AC-A8 |
| "Sign out" uses scope `global` | "log out sends scope local" |
| A per-address email limit shown as an error | AC-A3 |
| `/auth/callback` leaves `?code=` in the URL | AC-A10 and the PKCE test |
| Sign-up `emailRedirectTo` points at `/auth/callback` instead of `/auth/confirm` | "sign-up code" |
| `/auth/confirm` calls `verifyOtp` on page load instead of after Continue | AC-A10 (good sign-up link) |
| The sheet's new-password step (typed code) drops `signOut({ scope: 'others' })` | "reset code" |
| `/auth/confirm` (`type=email`) skips `signOut({ scope: 'local' })` after `verifyOtp` (2026-12-15) | AC-A10 (good sign-up link) |
| `/auth/confirm` (`type=recovery`) ends with `others` instead of `global` (2026-12-15) | "a recovery link: the session lives only for the form…" |
| `/auth/confirm` (`type=recovery`) signs out before `updateUser` or when the password is refused | "a recovery link whose new password is refused…" |
| A wrong code shows a different message for one address | AC-A10b |
| The code field gets `autocomplete="off"` | AC-A10b |
| Sign-in alert says a different thing for `invalid_credentials` | AC-A4 |

A first attempt at the AC-A3 mutation **survived** (only the app's condition was changed, and a second guard in `classify()` still hid the error). It only failed once both were changed. Lesson: a mutation that survives may mean the code has two guards, not that the test is weak. Check which.

## Not covered here
- The 60-second resend cool-down (the stand-in's **Send again** only repeats the request and says "Sent again."). Build phase.
- AC-A5 (focus trap, Esc, focus back to Account) lives in `ux-designer-apple-hig/examples/03-targets-focus-and-sheet`, and AC-A9 (expired refresh token) in the build phase.
- Decided (security review D7, 2026-12-14, now asserted here): `/auth/confirm` signs out right after `verifyOtp` for `type=email` (`local`), and for `type=recovery` keeps the session only for the form, then signs out `global` after `updateUser` (copy `auth.recovery.doneLink`). The typed-code path in the sheet is unchanged (`others`, copy `auth.recovery.done`). What the **real** Auth server does with those sign-outs is on the live-check list (doc 05 §1.7 check 11). `PASSWORD_RECOVERY` after `verifyOtp` is still **to verify**; the stand-in does not wait for it.
- The page removes `token_hash` from the address bar on load, so a reload shows the expired screen. Stand-in choice; Wren's text says "once handled".

## What the mocks assume (not recorded from a live project)
- Request shapes (`POST /auth/v1/token?grant_type=password`, `…/recover`, `…/signup`, `…/logout?scope=…`, `GET …/authorize`, `POST …/token?grant_type=pkce` with `auth_code` and `code_verifier`) were read off the supabase-js and auth-js 2.120.0 behaviour in the browser, not from a live project.
- `POST /auth/v1/verify` answers 403 `otp_expired` for a wrong, expired or reused code or hash (Wren's table says `otp_expired`; the status code is a guess), and a typed code only works for an address that was sent one (reset: accounts only; sign-up: new addresses only), so a test cannot tell the cases apart from the screen. `PUT /auth/v1/user` also carries `code_challenge: null` in the body (supabase-js, PKCE client); only `password` is asserted.
- Error bodies use the fields auth-js parses (`code`, `error_code`, `msg`). **Record one real response of each kind from a throwaway project by hand** before relying on the exact shape (same rule as the Open-Meteo fixtures).
- What `signUp` returns for an address that already has an account is not documented on the pages read (Wren's verify list). The mock's `existing` mode is a guess; the test only proves **our screen** is identical for both.

## Lessons
- **A fixed clock keeps tokens valid.** `page.clock.setFixedTime` pins `Date.now()`, so a seeded session with `expires_at = now + 900 s` never triggers a refresh and no refresh call needs mocking.
- **Seed a session with `context.addInitScript`** writing `sb-<ref>-auth-token` to `localStorage`; never save a real `storageState` file (it would hold a real token).
- **CORS preflight:** the browser sends `OPTIONS` to `*.supabase.co` for the `apikey` and `authorization` headers. The mock answers it and echoes `access-control-request-headers`.
- **The library hides a missing verifier.** A `?code=` with no stored verifier makes no network call and, with `detectSessionInUrl: false`, no error; only an explicit `exchangeCodeForSession` throws `AuthPKCECodeVerifierMissingError`. The callback test asserts that no `/token` request is made.
- **PKCE is provable in a test:** SHA-256 of the `code_verifier` sent at exchange, base64url-encoded, must equal the `code_challenge` sent at `/authorize`.
- **Redundant entry works against a naive test:** the email typed earlier is kept (WCAG 3.3.7), so a test that expects an empty field after switching views is wrong.
