# Sign-in in an installed PWA (iPhone Home Screen app, Android WebAPK)

Status: researched 2026-12-11 for the Supabase Auth design phase. Supabase Auth is the **proposed** design (D-007, not accepted); nothing here changes the Accepted decisions.

How to read the evidence tags:
- **[sourced]** a quote or fact from an official page, with its link.
- **[tested]** run by me on 2026-12-11 in Chromium 158 (Playwright 1.63.0) on Linux, or read from the `@supabase/auth-js` / `@supabase/supabase-js` 2.120.0 npm packages. Library behaviour can change, so re-check at build time.
- **[to verify]** not confirmed by an official page or a test. **No iPhone or Android phone was available in this session, so no iOS or Android runtime behaviour below is device-tested.** The device matrix in section 8 is how we close that.

Sources:
- W3C, Web Application Manifest (Working Draft 4 December 2026), navigation scope and security considerations: <https://www.w3.org/TR/appmanifest/>
- MDN, manifest `scope`: <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/scope>
- web.dev, Learn PWA, web app manifest: <https://web.dev/learn/pwa/web-app-manifest>
- web.dev, WebAPKs (page last updated 2017-05-21, so dated): <https://web.dev/articles/webapks>
- WebKit, Full Third-Party Cookie Blocking and More (ITP, Home Screen web apps): <https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/>
- WebKit, WebKit Features in Safari 17.0 (web apps on Mac copy cookies only): <https://webkit.org/blog/14445/webkit-features-in-safari-17-0/>
- WebKit, Web Push for Web Apps on iOS and iPadOS: <https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/>
- WebKit, Updates to Storage Policy: <https://webkit.org/blog/14403/updates-to-storage-policy/>
- Google, OAuth 2.0 policies ("Use secure browsers"): <https://developers.google.com/identity/protocols/oauth2/policies>
- Supabase, PKCE flow: <https://supabase.com/docs/guides/auth/sessions/pkce-flow>
- Supabase, Login with Google: <https://supabase.com/docs/guides/auth/social-login/auth-google>
- Supabase, Redirect URLs: <https://supabase.com/docs/guides/auth/redirect-urls>
- Supabase, Email templates (variables, "Email prefetching"): <https://supabase.com/docs/guides/auth/auth-email-templates>
- Supabase, Password-based auth (flows, default flow per library): <https://supabase.com/docs/guides/auth/passwords>
- Supabase, User sessions: <https://supabase.com/docs/guides/auth/sessions>
- Supabase JS reference, `signInWithOAuth`: <https://supabase.com/docs/reference/javascript/auth-signinwithoauth> · `verifyOtp`: <https://supabase.com/docs/reference/javascript/auth-verifyotp>
- npm packages `@supabase/auth-js` and `@supabase/supabase-js` 2.120.0: <https://www.npmjs.com/package/@supabase/auth-js>, <https://www.npmjs.com/package/@supabase/supabase-js>

## 1. The short version (rules)

1. **Treat every browsing context as its own sign-in.** An installed iPhone app is "not part of Safari" and has its own website data, so a Safari tab and the Home Screen app never share a session or a PKCE verifier. Sign-in must finish in the context that started it.
2. **Set `flowType: 'pkce'` explicitly.** `createClient` defaults to `implicit`.
3. **Email links must not be the only way to finish.** Offer a 6-digit code typed into the app (`{{ .Token }}` + `verifyOtp`), and make any link a "verify only" page, not "sign me in to the app".
4. **If `?code=` arrives without a verifier, the library does nothing visible.** The app must detect that itself and show a recovery state.
5. **Service worker: never touch Supabase, Google, `/api/*`, non-GET requests, or any URL carrying `code`, `token_hash`, `access_token`, `refresh_token`, `error_description`.** Runtime `cache.put` only for the precache list and Open-Meteo.
6. **Navigation fallback must ignore the query string**, or `/?code=…` fails offline.
7. **Google sign-in in a Home Screen app is unconfirmed until a device pass.** Email and password must always work on its own.
8. **Allow-list one exact in-scope callback URL.** No `**`, no Deploy Preview wildcard (the Supabase docs recommend an exact path in production).

## 2. Browsing contexts and what they share

| Context | Storage shared with | Evidence |
|---|---|---|
| Safari tab (iPhone) | Other Safari tabs | |
| iPhone Home Screen app | **Not Safari.** Its own website data and its own ITP counter | [sourced] WebKit: "Web applications added to the home screen are not part of Safari and thus have their own counter of days of use." <https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/> |
| Same site installed twice on iPhone | Each install separate | [sourced] WebKit: iOS "has supported multiple installs of the same web app since the very beginning". <https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/> |
| Cookies copied from Safari at "Add to Home Screen" on iPhone | Unknown. For **Mac** web apps only cookies are copied, and "Safari does not copy over any other kind of local storage". Supabase keeps its session in `localStorage`, so even a copy would not carry it | [sourced, Mac only] <https://webkit.org/blog/14445/webkit-features-in-safari-17-0/> · iPhone: [to verify] |
| Chrome tab (Android) | Other Chrome tabs | |
| Android WebAPK | Probably Chrome's storage, because the WebAPK is rendered by Chrome | [to verify]. I found no official page that says so |

Beach Day: the auth session lives in `localStorage` under `sb-<project-ref>-auth-token`, and the PKCE verifier under `sb-<project-ref>-auth-token-code-verifier` (and a `…-flow-<id>-code-verifier` slot). [tested] names read from `@supabase/supabase-js` 2.120.0 (`index.cjs` line 754) and `@supabase/auth-js` 2.120.0 (`lib/helpers.js`). `/` and `/console/` are one origin, so they share this session.

## 3. "Continue with Google": the round trip

The path is: our origin → `https://<ref>.supabase.co/auth/v1/authorize` → `accounts.google.com` → `https://<ref>.supabase.co/auth/v1/callback` → our `redirectTo` (with `?code=…`). Only the first and last hops are ours, and the middle hops are **out of scope** for the manifest.

What the standards say:
- [sourced] W3C: user agents "are no longer required or allowed to block off-scope navigations, or open them in a new top-level traversable. This practice broke some sites that navigate to an off-scope URL (e.g., to perform third-party authentication)." The agent SHOULD "show a prominent UI element indicating the URL or at least its origin" for out-of-scope pages. <https://www.w3.org/TR/appmanifest/>
- [sourced] MDN: "When users navigate to pages outside the app's scope, they still experience the app-like interface, but browsers display UI elements like the URL bar to indicate the change in context." <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/scope>
- [sourced] web.dev words it differently: a link outside the scope "will be rendered in an in-app browser instead of within your PWA window". <https://web.dev/learn/pwa/web-app-manifest>
- Reading these together: the redirect chain should stay inside the installed app's context, with some origin UI shown on the Supabase and Google pages. **What iOS 16.4+ and current Android Chrome actually do is [to verify].** The two pages disagree on whether it is "the same window with a bar" or "an in-app browser", and an in-app browser (a different storage context) would break the PKCE verifier.
- [sourced] Google requires "Use secure browsers": "A developer must not direct a Google OAuth 2.0 authorization request to an embedded user-agent under the developer's control", and "All browsing environments must allow the user to verify the current connection to the Google OAuth server including the requested URI". <https://developers.google.com/identity/protocols/oauth2/policies>. Whether a Home Screen web app counts as an acceptable browsing environment for Google is [to verify] on a device (Google may refuse with a `disallowed_useragent` error). We do not control the web view, so I expect it to pass, but that is an expectation, not a fact.
- [sourced] The user sees `<project-id>.supabase.co` on Google's consent screen unless there is a custom domain, which Supabase says "does not inspire trust and can make your application more susceptible to successful phishing attempts". <https://supabase.com/docs/guides/auth/social-login/auth-google>. Plan availability of custom domains: [to verify].

Rules for Beach Day:
- Use plain `signInWithOAuth({ provider: 'google', options: { redirectTo } })`: a top-level redirect in the current context. Do **not** open a popup or use `skipBrowserRedirect` in the installed app: that would start the flow in one context and could finish it in another. (`skipBrowserRedirect` exists in the types: "If set to true does not immediately redirect the current browser context" [tested, auth-js 2.120.0].)
- `redirectTo` is one exact in-scope URL, for example `https://<prod-host>/auth/callback`. With manifest `scope: "/"` it stays in the installed app's scope. Do not reuse `start_url` (`/?source=pwa`). Supabase: "If `redirectTo` is missing or Supabase Auth doesn't allow it, Supabase Auth uses a fallback" (the Site URL). <https://supabase.com/docs/guides/auth/redirect-urls>
- The callback page shows a "Signing you in…" state in a polite live region, never a blank page. The return trip can take seconds.
- **Failure signature to design for:** the callback lands in a context without the verifier (for example Safari when we started in the Home Screen app). Section 4 describes it.
- If the device pass shows Google sign-in cannot finish inside the iPhone Home Screen app, the fallback is: hide "Continue with Google" when `navigator.standalone === true` on iOS and show "Use email and password, or open Beach Day in Safari to use Google." That needs the lead's and Wren's agreement. Do not do it before the device pass.

## 4. Email links: confirm sign-up and reset password

### What the library does (PKCE)

- [sourced] "the code has a validity of 5 minutes and can only be exchanged for an access token once", and "the code exchange must be initiated on the same browser and device where the flow was started." <https://supabase.com/docs/guides/auth/sessions/pkce-flow>
- [sourced] Default flow: "The implicit flow is the default in JavaScript and Dart" <https://supabase.com/docs/guides/auth/passwords>, and of `createClient` in `@supabase/supabase-js`: "That client defaults to the implicit flow and stores the session in `localStorage`." <https://supabase.com/docs/guides/auth/social-login/auth-google>. [tested] `flowType: 'implicit'` in `@supabase/auth-js` 2.120.0 `GoTrueClient.js` line 24 and `@supabase/supabase-js` 2.120.0 `index.cjs` line 144. So PKCE needs `createClient(url, key, { auth: { flowType: 'pkce' } })`.
- [tested, auth-js 2.120.0] On page load `_initialize()` treats a URL as a PKCE callback only if `?code=` is present **and** a verifier is in storage (`_isPKCECallback`). With no verifier it is **not** a callback, so the library does nothing: no error, no event, no session, and `?code=…` stays in the address bar. Only an explicit `exchangeCodeForSession(code)` throws `AuthPKCECodeVerifierMissingError` ("PKCE code verifier not found in storage. This can happen if the auth flow was initiated in a different browser or device…", code `pkce_code_verifier_not_found`).
- [tested] After a **successful** exchange the library removes `code` from the URL with `history.replaceState`. On failure it does not, so our code should strip it.
- [tested] `verifyOtp` is a `POST` to `/verify` and needs no verifier. It emits `PASSWORD_RECOVERY` when `type` is `recovery`, otherwise `SIGNED_IN`. It accepts either `{ email, token, type }` (the typed code) or `{ token_hash, type }` (a link). `type` can be `signup`, `recovery`, `email`, `magiclink`, `invite` or `email_change`.

### Why the installed-app split matters

- Email links open in whatever app handles them: the mail app's in-app browser, Safari, or Chrome. The default `{{ .ConfirmationURL }}` points at `https://<ref>.supabase.co/auth/v1/verify…`, which is out of scope for our app.
- **iPhone:** I found no official page saying an https link to our origin opens an installed Home Screen app. Treat the email link as opening in Safari, a different context from the Home Screen app: [to verify] on a device.
- **Android:** [sourced] a WebAPK registers intent filters, "When a user clicks on a link that is within the scope of the app, the app will be opened, rather than opening within a browser tab." <https://web.dev/articles/webapks> (page dated 2017; current Chrome behaviour [to verify]). A link to `https://<ref>.supabase.co/…` is out of scope, so it does not open the app. A link straight to our own origin might.
- So with PKCE and the stock `ConfirmationURL`, signing up in the Home Screen app and tapping the link in Safari lands the `?code=` where there is no verifier.
- **What is lost?** For sign-up, the email is probably already confirmed when Supabase redirects (the user then just signs in with the password) [to verify with a real project]. For password reset, the one-time token is spent at `/verify`, so the user must ask for a new link. Both are bad UX, so avoid depending on them.
- [sourced] Email scanners can also spend the link: "The scan uses up the `{{ .ConfirmationURL }}` link, so the user gets a 'Token has expired or is invalid' error". Supabase's remedies are an OTP, or a button on your own page. <https://supabase.com/docs/guides/auth/auth-email-templates>

### Recommended design (Ellis and Wren decide)

| Flow | Primary path | Fallback |
|---|---|---|
| Confirm sign-up | Email shows a **6-digit code** (`{{ .Token }}`). The "Check your email" screen has a code field. App calls `verifyOtp({ email, token, type: 'signup' })`, which signs the user in right there, in the app they are using | A link `https://<prod-host>/auth/confirm?token_hash={{ .TokenHash }}&type=signup` to a static page that only verifies, then says "Email confirmed. Open Beach Day and sign in." |
| Reset password | Email shows a 6-digit code. The "Reset password" screen has code + new-password fields: `verifyOtp({ email, token, type: 'recovery' })` then `updateUser({ password })` | Same `token_hash` link to `/auth/confirm?type=recovery` that opens a "Set a new password" form, and afterwards says "Password updated. Open Beach Day and sign in." |
| Google | Top-level redirect, section 3 | Email and password |

Why this works:
- The typed code is verified by a `POST` in the app the person is using, so it needs no verifier and no particular browser.
- A page on our own origin that calls `verifyOtp` from JavaScript is not "used up" by a scanner that only fetches the HTML. Supabase's own mitigation list says the same ("Confirm with a button on your own page"). Keep the verify behind a button or an explicit script step. [to verify] against real scanners.
- The link's job is only to verify. It never has to sign the user in to the installed app. Signing in always happens inside the app the person is in.
- Any template or link target is on our origin and exact-match allow-listed: `{{ .SiteURL }}`/`{{ .RedirectTo }}` must be on the Redirect URLs list.
- Cost: the email templates are edited in the Supabase dashboard (the lead's setup list), and a 6-digit code is slower to type than a tap. OTP expiry and length settings: [to verify] in the dashboard.
- Keep PKCE for Google. Do not switch to implicit to dodge the verifier: implicit does not fix the Safari and Home Screen split (it signs in the wrong context instead), and puts tokens in the URL fragment. [tested] In Chromium a service worker sees the fragment in a navigation's `request.url` (`…/?code=abc#access_token=tok`), so a worker that logged or cached URLs could capture a token.

### The "wrong context" state (new screen for Wren)

Detect it in app code: after auth initialisation, if `location.search` has `code` and there is no session, show it, then `history.replaceState` to remove `code`. Copy must not claim the account exists or not. Actions: "Use the code from the email instead", "Send a new email", "Back to sign in". Handle the error `pkce_code_verifier_not_found`, and also `otp_expired` / "Token has expired or is invalid" (scanner or reuse).

## 5. Service worker rules for auth

[tested] results below come from a probe: two local origins, a worker registered on the first, and a controlled page. It ran in Chromium 158 with the worker in two variants (naive and safe).

| Observation | Result |
|---|---|
| Controlled page `fetch()` to another origin (like `https://<ref>.supabase.co/auth/v1/token`) | **Reaches our worker's `fetch` event** (`mode: cors`). The worker must not `respondWith` it |
| Top-level navigation to another origin (like `accounts.google.com`) | **Not seen** by our worker |
| Navigation back to our origin `/?code=abc123&type=recovery#access_token=tok` | Seen. `request.url` includes the query and, in Chromium, the fragment. The page still sees its own `?code=` when the worker answers with a cached shell |
| Offline navigation to `/?code=abc123` with `caches.match(request)` | **Fails** (`net::ERR_FAILED`) because `/?code=abc123` is not a cache key |
| Same with `caches.match("/", { ignoreSearch: true })` | Loads the shell and the page keeps `?code=` |
| Cache keys after all this | Only the precached `/` and `/app.js`, no URL with a code |

Rules for `public/sw.js` (the file is on the console deny-list, so changes go through git, with `security-expert` review):

1. **Early return, no `respondWith`**, for: non-GET requests; any cross-origin request that is not Open-Meteo (this covers `*.supabase.co`, `accounts.google.com` and `www.googleapis.com`); `/api/*`.
2. **Never cache** a request whose URL has `code`, `token_hash`, `access_token`, `refresh_token`, `error`, `error_description` or `type=recovery` in the query or fragment, nor `/auth/*`. Enforce by allow-listing, not deny-listing: runtime `cache.put` is called only from the Open-Meteo network-first handler. Everything else is read-only from the precache.
3. **Shell navigation fallback:** for `request.mode === "navigate"` to `/`, answer from `caches.match("/", { ignoreSearch: true })`, then the network. Never store the navigation response. Do not call `caches.match(request)` with the full URL. `ignoreSearch` is for the shell only.
4. **`/auth/callback` and `/auth/confirm`:** network-first. Offline, answer with the exact `"/"` shell (no `ignoreSearch`) so the app can say "You're offline. Reconnect to finish signing in." The `?code=` lives 5 minutes, so the app should say so. The SW does not retry or store anything.

Runnable version of rules 1 to 5: `examples/03-auth-safe-service-worker` (it also has a deliberately wrong worker that must fail).
5. **No per-user data in Cache Storage.** The only caches are the shell and Open-Meteo forecasts. So logout needs no cache purge, and a test can assert `caches` holds nothing user-specific after sign-in.
6. **Cache name and update flow stay as in `service-worker-lifecycle.md`.** The new worker waits and the person taps Reload; no silent `skipWaiting()`. The update prompt must not appear on top of the "Signing you in…" state, because a tap there would reload the page and lose the `?code=` (it is single-use).
7. **Headers (Penny):** `/auth/*` pages with `Cache-Control: no-store` and `Referrer-Policy: no-referrer`, so a `?code=` never leaves in a referrer. The CSP `connect-src` must include `https://<ref>.supabase.co`. Whether a top-level OAuth redirect needs any other CSP entry is [to verify] in Penny's header test.

## 6. Session lifetime on phones

- [sourced] Access tokens are "short lived, usually between 5 minutes and 1 hour", refresh tokens "can only be used once". "In the browser, auto refresh pauses while the tab is hidden, and resumes with a check of the session when the tab is visible again." <https://supabase.com/docs/guides/auth/sessions>. A Home Screen app that was in the background for hours therefore refreshes when it comes back. If the refresh token was used elsewhere (another context, or a lost response), the session can end: show the "session expired" state, not a crash.
- [sourced] WebKit deletes script-writable storage (`localStorage`, IndexedDB, "Service Worker registrations and cache") "after seven days of Safari use without user interaction on the site", but a Home Screen web app has its own counter, so "We do not expect the first-party in such a web application to have its website data deleted." <https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/>. In a Safari **tab**, the session can vanish after a week away.
- [sourced] WebKit can also evict under storage pressure, least recently used (<https://webkit.org/blog/14403/updates-to-storage-policy/>). `navigator.storage.persist()` helps but is not a promise (`storage-and-eviction.md`). **Never assume the session survives.** Every screen that needs a user must handle "no session".
- Beach Day: the public forecast needs no sign-in, so a lost session never blocks the forecast.

## 7. Recommendations

For Ellis (`docs/architecture/auth.md`, D-007):
1. Write `flowType: 'pkce'` into the client config. `createClient` defaults to implicit.
2. Choose the code-first email templates in section 4 and add them to "Setup the lead does outside the code" (Confirm signup and Reset password templates: `{{ .Token }}` code, and a `token_hash` link to `/auth/confirm`).
3. Allow-list exactly `https://<prod-host>/auth/callback` and `https://<prod-host>/auth/confirm`, plus localhost for dev, and no wildcards.
4. Record that Google sign-in in the iPhone Home Screen app is **unconfirmed** until the device pass. Email and password is the guaranteed path.
5. Add `/auth/*` to the headers list for Penny (`no-store`, `no-referrer`).
6. Ask the lead whether to pay for a Supabase custom domain, to show our own name on Google's consent screen (plan availability: to verify).

For Wren (`docs/design/ux/auth-flows.md`):
1. Add the **"wrong app or browser"** state (section 4) and a **"Signing you in…"** callback state.
2. In "check your email", make the code field the primary control, with "Send a new email" and a visible Back (no browser Back in standalone).
3. After reset or confirm in a different context, end with "Open Beach Day and sign in", not a promise that the app is signed in.
4. Every out-of-scope page (Supabase, Google) is outside our UI. The flow needs a visible way back if the user abandons it. Wording for a cancelled Google sign-in ("Sign-in was cancelled. Try again or use email.").
5. Keep the iPhone Share hint and any install nudge off the auth screens and `/auth/*`.

For Tess (device pass, through the orchestrator): the matrix in section 8.

For Otto and Remy: the callback page and `/auth/confirm` are static pages owned by the front end; the console's `/api/*` calls carry the bearer token and are never cached (already a rule).

## 8. Device matrix (to run; every cell is [to verify] today)

Record device model, OS version and browser version for each row.

| # | Context | Action | Expected | Result |
|---|---|---|---|---|
| 1 | iPhone Safari tab | Email and password sign-in | Signed in | |
| 2 | iPhone Home Screen app | Email and password sign-in | Signed in; session survives app switch and 1 hour in the background | |
| 3 | iPhone Home Screen app | Continue with Google | Chain stays in the app, origin bar shown, returns signed in. Note any "disallowed_useragent" or an in-app browser | |
| 4 | iPhone Safari tab | Continue with Google | Returns signed in | |
| 5 | iPhone Home Screen app | Sign up, then type the emailed code | Signed in inside the app | |
| 6 | iPhone Home Screen app | Sign up, tap the emailed link | Note which app opens (mail's browser, Safari or the Home Screen app) and what the page shows. Expect "Email confirmed, open Beach Day" | |
| 7 | iPhone Home Screen app | Reset password with the code | New password set, then sign in | |
| 8 | iPhone | `?code=` opened with no verifier (open an old link in Safari) | "Wrong app or browser" state, `code` removed from the URL | |
| 9 | Android Chrome tab | 1, 4, 5, 7 as above | As above | |
| 10 | Android WebAPK | 2, 3, 5, 7 as above | As above | |
| 11 | Android WebAPK | Tap the emailed link in Gmail | Note: does the WebAPK open? Is the session shared with Chrome? | |
| 12 | Both | Airplane mode at `/auth/callback?code=…` | Offline message from the shell, no stored URL with `code` | |
| 13 | Both | After sign-in, inspect Cache Storage | Only the shell and forecast caches | |
| 14 | Both | Sign out, then reload offline | Forecast still shows, no user data | |

## 9. Unconfirmed list (do not rely on these)

- iOS 16.4+ Home Screen app: out-of-scope navigation behaviour for OAuth (same window with a bar, or an in-app browser), and whether Google accepts the context.
- iPhone: whether "Add to Home Screen" copies any Safari cookies or `localStorage` (Mac copies cookies only).
- iPhone: whether a link to our origin ever opens the Home Screen app. I found no official statement.
- Android: whether WebAPK storage is shared with Chrome, and current link-capture behaviour (the web.dev page is from 2017).
- Supabase: that sign-up confirmation completes at `/verify` before the PKCE redirect, OTP length and expiry settings, custom-domain plan availability.
- WebKit: whether a service worker sees the URL fragment in `request.url` (Chromium does).
- Email scanners versus our own `/auth/confirm` page.
- `@supabase/auth-js` behaviour is from 2.120.0. Re-check silent-ignore of `?code=` without a verifier when the version changes.
