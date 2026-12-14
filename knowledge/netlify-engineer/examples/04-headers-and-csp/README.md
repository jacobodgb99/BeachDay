# 04 · Headers and CSP with Supabase Auth: one source, rendered at build, tested in Chromium

**What good looks like:** `public/_headers` is the only place headers live. It is a template, the build fills in `https://<project-ref>.supabase.co` from `VITE_SUPABASE_URL`, and the build fails if the URL isn't exactly that, or if the lint finds a weaker CSP. Every block repeats the full security set, because Netlify doesn't document how overlapping blocks (`/*` and `/auth/*`) combine. A real browser test proves sign-up, sign-in, reset, OTP, sign-out and Continue with Google (PKCE) work under that CSP, and that the callback page is `no-store` with no `Referer`. D-007 (Supabase Auth) is **Proposed**, not accepted.

Sources:
- Netlify headers: <https://docs.netlify.com/manage/routing/headers/>. Quotes: values of the same field name in one block "will be collapsed into one header"; headers "apply only to files Netlify serves from our own backing store" (so `/api/*` Functions set `no-store` in code, see example 02). The page says nothing on how two matching blocks combine.
- Netlify redirects keep the query: "our service automatically passes on all query string parameters to destination paths for redirects with `200`, `301`, and `302`" (<https://docs.netlify.com/manage/routing/redirects/redirect-options/#query-parameters>), so `/auth/callback?code=…` survives a rewrite.
- Referrer Policy: the last recognised token in the header wins: "if token is a referrer policy and token is not the empty string, then set policy to token" (<https://www.w3.org/TR/referrer-policy/>).
- Supabase redirect URLs, PKCE and Login with Google: <https://supabase.com/docs/guides/auth/redirect-urls> · <https://supabase.com/docs/guides/auth/sessions/pkce-flow> · <https://supabase.com/docs/guides/auth/social-login/auth-google>

## Files
- `_headers.template`: the proposed `public/_headers`. Placeholder `__SUPABASE_ORIGIN__`. Blocks: `/*`, `/assets/*` (immutable), `/sw.js` and `/manifest.webmanifest` (`no-cache`), `/auth/*` (`no-store`, `Referrer-Policy: no-referrer`, kept **after** `/*`). `/*` itself sets no `Cache-Control`.
- `build-headers.mjs`: `supabaseOrigin()` (same rule as `../02-function-guards/guards.ts`), `renderHeaders()`, `lintHeaders()`, `resolveHeaders()` (simulates four ways Netlify might combine blocks), `effectiveReferrerPolicy()`, and a CLI: `node build-headers.mjs <template> <out>` reading `VITE_SUPABASE_URL`.
- `headers.test.mjs`: 9 unit tests, including 10 mutations the lint must reject and a check that build and runtime URL rules agree.
- `csp-browser.test.mjs` with `entry-auth-js.mjs` and `entry-supabase-js.mjs`: bundles each client with rolldown, serves it under the rendered CSP and runs the flows against a local fake of `https://<ref>.supabase.co`, in all four combine modes (40 checks plus a control).

## Run
From `knowledge/`:
```bash
node --test netlify-engineer/examples/04-headers-and-csp/headers.test.mjs
( cd netlify-engineer/examples/04-headers-and-csp && node csp-browser.test.mjs )
( cd netlify-engineer/examples/04-headers-and-csp && node csp-browser.test.mjs --broken )   # must exit non-zero
```
Needs `playwright` with Chromium, `rolldown` (installed with `vitest`/`vite`), `@supabase/auth-js` and `@supabase/supabase-js` in `knowledge/node_modules`. Result when written (2026-12-14): 9 unit tests pass; 41 browser checks pass; `--broken` (a CSP without the Supabase origin) exits 1.

## What it found
- **`connect-src https://<ref>.supabase.co` is the only addition.** Sign-up, password sign-in, reset email, OTP verify, sign-out, the PKCE code exchange and `getSession` all passed with `script-src 'self'`, no `unsafe-*`, `form-action 'self'`, `frame-ancestors 'none'` and nothing for Google. Both `@supabase/auth-js` and the full `@supabase/supabase-js` client passed (2.120.0). The packages contain no `eval` or `new Function` (grep). Chromium here is not Safari: re-check on an iPhone in the device pass.
- **Continue with Google is a top-level navigation** (`location.assign` to `/auth/v1/authorize`, then back with `?code=`). The CSP did not need any entry for it. The authorize request carried `provider=google`, a `code_challenge` and `code_challenge_method=s256`, and the exchange carried a `code_verifier`.
- **Referer:** from `/`, the cross-origin Referer was the bare origin. From `/auth/callback`, it was absent whenever the `/auth/*` block applied (merge, collapse, last) and the bare origin when only `/*` applied (first-match-only). In no case did a path or a `code` leave.
- **Size (measured with rolldown, minified, gzip):** `@supabase/auth-js` alone ≈ 23 kB, full `@supabase/supabase-js` ≈ 56 kB. The forecast app budget is 60 kB gzip, so either must be loaded by dynamic `import()` only when someone opens sign-in or the console, and never precached by the service worker. Auth-only is the cheaper pick.
- **Not covered:** how real Netlify combines blocks (only a Deploy Preview shows that), and the avatar. `img-src 'self' data:` would block a Google profile picture (`user_metadata.avatar_url`, a `googleusercontent.com` host, to verify), so the UI must not show it.

## Deploy Preview check (0 credits)
After the first build with this file, run `curl -sI` on `/`, `/sw.js`, `/assets/<file>`, `/manifest.webmanifest`, `/auth/callback?code=x` and `/api/agents`. Expect the full CSP, `nosniff` and `Permissions-Policy` on every static one; `Cache-Control` as in the template; `no-store` and `no-referrer` on `/auth/callback` (the file lists how a collapsed header would read); and `no-store` plus `401` on `/api/agents` without a token (a `500 misconfigured` means a forbidden Supabase variable or a wrong public pair). Record the result in `docs/headers-redirects-and-netlify-toml.md`.
