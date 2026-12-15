# Headers, `netlify.toml`, deploys and ignore builds

Sources:
- Custom headers: <https://docs.netlify.com/manage/routing/headers/>
- File-based configuration: <https://docs.netlify.com/build/configure-builds/file-based-configuration/>
- Ignore builds: <https://docs.netlify.com/build/configure-builds/ignore-builds/>
- Manage deploys: <https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/>
- Rate limiting: <https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/>
- Redirect options (query strings): <https://docs.netlify.com/manage/routing/redirects/redirect-options/>
- Referrer Policy: <https://www.w3.org/TR/referrer-policy/>
- Supabase redirect URLs: <https://supabase.com/docs/guides/auth/redirect-urls>
- How credits work: <https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/>

## Headers (quotes)
- Either a `_headers` file "to the publish directory" or `[[headers]]` in `netlify.toml` (`for = "/*"`), with wildcards.
- "Custom headers apply only to files Netlify serves from our own backing store." Proxied URLs and Function responses set their own headers, so `/api/*` Functions set `cache-control: no-store` in code.
- Headers "are global for all builds and cannot be scoped for specific branches or deploy contexts".

## Ignore builds (quotes)
- "An exit code of `1` indicates the contents have changed and the build process continues as usual. An exit code of `0` indicates that there are no changes and the build should stop."
- "The `ignore` command won't cancel a build triggered by a build hook, regardless of exit code."
- Default-like example: `ignore = "git diff --quiet $CACHED_COMMIT_REF $COMMIT_REF"`.

## Skipping and rolling back deploys (quotes)
- "Add `[skip ci]` or `[skip netlify]` anywhere in the Git commit message." For several commits pushed together, put it in the most recent one. "The next commit pushed without one of those messages will trigger a new… production deploy, including all changes from the skipped commits."
- Rollback: "publish one of the previous deploys… as the live version". But "if your Netlify site is connected to a Git repository and has auto publishing turned on, **any new Git-triggered production deploys will overwrite the previously rolled back version**". After a rollback, the next approved commit goes live, so fix forward or revert first.

## Rate limiting (quotes)
- Plan table: Free / Personal: **2 code-based rules per project**; Pro: 5.
- Rule fields: `windowLimit`, `windowSize` ("Maximum is 180" seconds), `aggregateBy: ["ip", "domain"]`, `action: "rate_limit"` (HTTP 429) or `"rewrite"`.
- "Netlify reads and validates code-based rate limit rules at the end of each deploy."

## Credits (Free plan, D-004)
300 credits/month · production deploy 15 · Deploy Previews and branch deploys 0 · compute 10 per GB-hour · web requests 2 per 10,000 · bandwidth 20 per GB · AI inference 180 per USD. "Once your credit balance is completely used up, all of your web projects… are paused."

## Headers with Supabase Auth (D-007, Accepted 2026-12-14). Tested in `examples/04-headers-and-csp`
- **Overlapping blocks are undocumented.** The headers page only covers repeated names inside one block ("collapsed into one header"). It doesn't say what `/*` plus `/auth/*` produce. It also says nothing about `_headers` plus `[[headers]]` together. Beach Day therefore (1) keeps headers in `public/_headers` only, and (2) repeats the whole security set in every block, so first-match, last-match, override and collapse all still deliver the CSP, `nosniff` and `Permissions-Policy`. Keep `/auth/*` after `/*`, and give `/*` no `Cache-Control`. Confirm the real behaviour with `curl -sI` on a Deploy Preview (0 credits) and record it here.
- **`Referrer-Policy` on `/auth/*`.** The Referrer Policy spec says the **last** recognised token wins. So a collapsed `strict-origin-when-cross-origin, no-referrer` reads as `no-referrer`, and the reverse order reads as the site default. No outcome is weaker than the site default, which already sends only the bare origin cross-origin. Chromium test: never a path or `code` in any case.
- **Project ref in the CSP.** `_headers` can't read env vars, so `public/_headers` holds `__SUPABASE_ORIGIN__` and the build writes `dist/_headers` after checking `VITE_SUPABASE_URL` is exactly `https://<ref>.supabase.co`. No wildcard (`*.supabase.co` would allow any Supabase project, including an attacker's, as a place to send data). A custom domain would be a new decision.
- **`connect-src https://<ref>.supabase.co` is the only CSP change.** Auth, the JWKS and the Data API share that host. Continue with Google is a top-level navigation, which `connect-src`, `form-action` and `default-src` don't govern, and it passed under the strict CSP. No CAPTCHA script, no Google script, our own button with a self-hosted logo. Forms must be handled in JavaScript (`form-action 'self'`).
- **`img-src 'self' data:`** blocks a Google profile picture. Don't show the avatar (host to verify: `googleusercontent.com`).
- **`/api/*` headers.** Custom headers apply only to files served from Netlify's store, so a `[[headers]] for = "/api/*"` block does nothing for Function responses. Functions set `Cache-Control: no-store` themselves on every response, including 401, 403, 500 and 503. Don't add CORS headers: an `Authorization` header forces a preflight, and with no `Access-Control-Allow-*` answer the browser blocks other sites. Test it.
- **`/auth/*` pages** (`/auth/callback`, `/auth/confirm`) are static. Serve them from one entry with `[[redirects]] from = "/auth/*" to = "/auth/index.html" status = 200`; Netlify passes the query string through 200 rewrites, so `?code=` and `?token_hash=` arrive. Whether `/auth/*` headers apply to a rewritten request is **to verify** on a Deploy Preview.
- **Size.** Measured with rolldown (2.120.0, minified, gzip): `@supabase/auth-js` alone ≈ 23 kB, `@supabase/supabase-js` ≈ 56 kB. Load by dynamic `import()` only for sign-in or console, and don't precache it (JS budget 60 kB gzip). Auth-only is cheaper.
- **Rate-limit allocation and a third rule** are in the next section.

## Rate-limit rules with Supabase Auth (Free: 2)
Facts (<https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/>): a function's rule lives in that Function's `config` and needs a `path`; Free aggregates per IP and domain only; a blocked request gets `429`; counting is separate from the request path, so "it can take up to 10 seconds" before blocking starts; only requests that passed DDoS protection, firewall and WAF are counted; rules are read "at the end of each deploy, during the post-processing stage", and **"a rule that does not pass validation does not fail the deploy"**, so read the deploy log. The page also shows rate limits on `netlify.toml` redirects, including `/*`.
- **Not documented:** what happens to a third rule on Free (ignored, error in the log, or accepted), whether redirect-based rules share the 2-rule cap, whether a function with a `path` array counts as one rule, and whether 429-blocked requests still count as billed web requests. **To verify at no cost:** push a branch whose Functions declare 3 rules, open its Deploy Preview, and read the post-processing section of the deploy log. Preview deploys cost 0 credits. Don't plan around a third rule until it is read.
- **Beach Day allocation (agrees with doc 04 §5.5, option B):** rule 1 on `chat.mts` (`POST /api/chat`, 10 per 60 s per IP), rule 2 on `proposals.mts` (`/api/proposals/*` including Approve, 20 per 60 s per IP). `jobs.mts` and `agents.mts` get none: `jobs.mts` also serves the 2 to 3 s poll (20 to 30 requests a minute), and enqueue has exact Blobs caps (≤ 2 running, ≤ 10 a day).
- **Why chat and Approve.** A chat stream (up to 60 s) starts costly work before any usage counter is written, so a burst can overshoot a token budget. Approve costs 15 credits and writes `main`, and each attempt calls Supabase's Auth server (30 requests per 5 minutes per IP, from our shared egress IP) and GitHub. A platform rule stops repeats before any of that. Approve already has six or seven independent guards, so its rule is a backstop.
- **What these rules can't do.** They are per IP and per route. They don't stop a distributed flood, or a flood on a route without a rule. Cheap anonymous floods end at the guard's local checks (no token, or not ES256 with a `kid`: no network call). The real "pause all sites" risk is raw request volume (2 credits per 10,000 requests plus compute): watch the Netlify usage page, and keep `CONSOLE_COMMITS_ENABLED=false` ready.
- **Don't spend a rule on a whole-site `/*` redirect rule.** It would be per IP only, shared NATs at a beach could block real users, and it uses a slot the console needs.
