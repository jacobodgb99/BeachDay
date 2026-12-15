# Supabase Auth on Netlify Free: build checklist, smoke test, credits

Status: **D-007 is Accepted (2026-12-14).** Nothing here is built yet (design phase). Everything below is for the build phase, which still waits for the security expert's gates (console commits stay off until the release gate passes). Facts come from the notes next to this one and from `docs/architecture/auth.md`; each links its source.

Sources: Netlify rate limiting <https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/> · How credits work <https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/> · Environment variables in Functions <https://docs.netlify.com/build/functions/environment-variables/> · Deploys <https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/> · Supabase API keys <https://supabase.com/docs/guides/api/api-keys> · JWKS and JWTs <https://supabase.com/docs/guides/auth/jwts>

## Build-phase order for Penny (step 7 of the plan), one batched production deploy
1. `public/_headers` from `examples/04-headers-and-csp/_headers.template`, `scripts/build-headers.mjs`, and no `[[headers]]` in `netlify.toml`.
2. `netlify.toml`: `ignore` command that also skips `knowledge/**` and `supabase/**` (example 01), the `/auth/*` rewrite, and the build command with the headers step.
3. `npm run build` order: vite build, render `dist/_headers`, write `dist/version.json`, scan `dist/`. The build fails on any `VITE_*` variable other than the two public ones.
4. Netlify UI (lead): add `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `JOB_HMAC_KEY`, `GITHUB_READ_TOKEN`; delete `CONSOLE_PASSWORD_HASH` and `SESSION_SECRET` **after** the new build is live (deleting first breaks the old gate).
5. Functions use the guards in `examples/02-function-guards` (secret-key refusal for every Function, public-pair check for auth Functions).
6. Rate-limit rules as in the headers note. Read the post-processing log of the Deploy Preview first.
7. Deploy Preview checks (0 credits): `curl -sI` header table, `GET /api/agents` without a token gives 401 and `no-store`, and the post-processing log shows exactly 2 rules.

## Smoke test after the production deploy (replaces "login works")
No script holds the lead's password, Google account or a token. Automated, anonymous, free:
1. `/version.json` shows the expected `COMMIT_REF`; home page and a forecast render.
2. `GET /api/agents` with no token returns **401** with `cache-control: no-store`. A **500 `misconfigured`** means a forbidden Supabase variable or a wrong public pair (the guard runs before the token check). A **503** means Supabase is unreachable or paused.
3. `GET /api/agents` with a malformed token returns 401 (no network call).
4. `curl -sI` on `/auth/callback?code=x`: CSP, `no-store`, `no-referrer`. On `/sw.js`: `no-cache`.
5. Service worker updates (new shell cache name).
Manual, by the lead, only if the change touched auth or the console: sign in, the Agents page loads, sign out.

## Rollback
"Publish deploy" on the previous deploy is instant and free. If the D-007 build ships and sign-in breaks, rolling back brings back the old gate **only while its variables still exist**, so keep `CONSOLE_PASSWORD_HASH` and `SESSION_SECRET` until the new build has passed the smoke test, then delete them. Remember auto publishing: the next Git-triggered production deploy overwrites a rolled-back version.

## Credits (D-004)
- Design phase: docs, agents, knowledge and `supabase/**` commits don't build (`ignore`), and `[skip netlify]` covers the gap while `netlify.toml` doesn't exist yet. **0 credits.**
- Build phase: one batched production deploy, **15 credits**. Deploy Previews, failed deploys and rollbacks are 0.
- Running cost: about 0.5 credits per 1,000 console requests (one extra Supabase round trip each). Supabase Free is billed separately: nothing in Netlify credits.
- Risks to the 300 cap: request floods on any route, not auth itself. Rules are per IP and cover two routes only.
