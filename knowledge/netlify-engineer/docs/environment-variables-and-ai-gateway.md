# Environment variables (and the AI Gateway trap on credit-based plans)

Sources:
- Environment variables and serverless functions: <https://docs.netlify.com/build/functions/environment-variables/>
- Environment variables overview: <https://docs.netlify.com/build/environment-variables/overview/>
- AI Gateway overview: <https://docs.netlify.com/build/ai-gateway/overview/>
- How credits work: <https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/>

## Facts (quotes)
- "On the Pro plan and above, you can set specific scopes for your environment variables." On Free, every variable reaches builds **and** Functions (D-004).
- "**Environment variables declared in a Netlify configuration file (`netlify.toml`) are not available to serverless functions.**" Set them in the UI, CLI or API.
- Read-only variables available to Functions at runtime: only `URL`, `SITE_NAME`, `SITE_ID`. Build-time values like `COMMIT_REF` must be baked into the build (e.g. `version.json`).
- You can set different values per deploy context.

## AI Gateway: important for Beach Day
- "In credit-based plans, the environment variables necessary to use common AI model providers are automatically set without any further configuration, unless you want to provide your own API keys." For Anthropic these are `ANTHROPIC_API_KEY` and `ANTHROPIC_BASE_URL`, which `new Anthropic()` picks up automatically.
- The gateway "bills your Netlify account by converting the actual token usage… into credits". The credits page: **"180 credits per USD of AI model usage."**
- **On the Free plan (300 credits/month), about $1.67 of Claude usage would use the whole month's credits and pause every site** (credits page: "all of your web projects… are paused").
- Free plan gateway rate limit: 90 credits per minute.
- Other gateway limits: input "limited to 200k tokens"; Claude prompt cache "only the default 5-minute ephemeral cache"; it "does not pass through any request headers", so beta headers (e.g. server-side fallback) don't work.
- "You have set your own API keys for AI providers via environment variables. **Netlify does not override these keys.**"

**Rule:** set our own `ANTHROPIC_API_KEY` in the Netlify UI, which disables the gateway for Anthropic. **Do not set `ANTHROPIC_BASE_URL`**, and assert at startup that it's unset, so calls go straight to `api.anthropic.com` and are billed by Anthropic, not in Netlify credits. Alternatively, turn off Netlify AI features for the team. See `examples/02-function-guards`.

## Beach Day variables
Supabase Auth (D-007) is **Accepted (2026-12-14)**. It replaces the console password gate, so `CONSOLE_PASSWORD_HASH` and `SESSION_SECRET` are removed from the design. The rows below are the set to use.

| Name | Secret | Set where | Used by |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | yes | Netlify UI (our own key, disables the gateway) | chat and job Functions |
| `GITHUB_TOKEN` | yes | Netlify UI | approve Function only (write PAT, D-005) |
| `GITHUB_READ_TOKEN` | yes | Netlify UI | `agent-run` read tools only (fine-grained PAT, Contents **Read**, 90-day expiry like D-005) |
| `JOB_HMAC_KEY` | yes | Netlify UI (at least 32 random bytes) | `jobs` and `agent-run` (MAC of the job identity) |
| `VITE_SUPABASE_URL` | **no, public by design** | Netlify UI | the build (bundled into the browser) **and** Functions (`process.env`): `https://<ref>.supabase.co` exactly |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | **no, public by design** | Netlify UI | the build and Functions: must start `sb_publishable_` |
| `GITHUB_OWNER`, `GITHUB_REPO`, `AGENT_DAILY_TOKEN_BUDGET`, `CONSOLE_COMMITS_ENABLED` | no | Netlify UI (not `netlify.toml`: Functions can't see those) | Functions. `CONSOLE_COMMITS_ENABLED` is the Approve kill switch: commits only when exactly `"true"` (doc 03 §7 lists `GITHUB_REPO` as `owner/repo` and `GITHUB_BRANCH` instead of `GITHUB_OWNER`; pick one) |
| ~~`CONSOLE_PASSWORD_HASH`~~, ~~`SESSION_SECRET`~~ | | | **Removed** by D-007 (Accepted). Delete them in the Netlify UI only after the new build has passed its smoke test, so a rollback still works |
| `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_KEY`, `SUPABASE_JWT_SECRET`, any name matching `/(^\|_)SERVICE_(ROLE\|KEY)\|^(VITE_\|NEXT_PUBLIC_)?SUPABASE_.*(SECRET\|JWT\|SERVICE)/i` (**even when empty**), any value containing `sb_secret_`, any JWT whose payload says `"role":"service_role"` | | | **Must never be set, under any name.** Every Function fails closed (500 `misconfigured`); canonical rule from `docs/security/reviews/2026-12-11-supabase-auth-design.md` F-03; `examples/02-function-guards` |

## Supabase rules on the Free plan
Sources: Supabase API keys <https://supabase.com/docs/guides/api/api-keys> (the publishable key is "Safe to expose online" and only reaches what RLS allows; secret keys and the legacy `service_role` JWT bypass RLS; legacy keys are deprecated "in early 2027"). Vite env <https://vite.dev/guide/env-and-mode>: "Variables prefixed with `VITE_` will be exposed in client-side source code after Vite bundling."
- **Why the public pair is fine unscoped.** On Free every variable reaches the build, so a `VITE_` value is in `dist/`. That is intended for these two only. Anything else starting with `VITE_` is published, so the build must **fail if any other `VITE_*` variable exists** and if either value fails its pattern (`https://<ref>.supabase.co`, `sb_publishable_…`).
- **The `dist/` scan** (security-expert owns the patterns, we run it): fail on `sb_secret_`, on a JWT whose payload has `"role":"service_role"`, and on the **values of an explicit named list** of secrets (`ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `GITHUB_READ_TOKEN`, `JOB_HMAC_KEY`). Free has no "secret" flag, so there is no way to say "every secret"; the list is the control. Pass `sb_publishable_…` and the project URL.
- **Runtime guard, not only a build check.** A secret key can be added in the UI after a build. So `examples/02-function-guards` refuses on every request, by name and by value, and logs only the variable names.
- **Deploy Previews see the same values.** Previews can sign in by password (the Auth API accepts any origin), but their origins are not on the redirect allow-list, so OAuth and email links bounce to the Site URL. Approve is refused outside `production` (D-003). Tests mock Supabase.
- **Rotation.** Add `GITHUB_READ_TOKEN` to the 90-day PAT reminder. Rotating `JOB_HMAC_KEY` only fails jobs queued in the last few minutes. There is nothing to rotate for the Supabase pair unless the lead regenerates the publishable key.
- **A paused Supabase project** returns errors from the Auth and Data API, so the guard answers 503 and the console shows "Sign-in unavailable". It costs no Netlify credits and the forecast app is unaffected.
- **Credits.** Supabase is billed separately. Each console request adds one Supabase round trip (about 0.1 s): at 10 credits per GB-hour that is about 0.0003 credits plus 0.0002 for the request, so roughly 0.5 credits per 1,000 console requests (Netlify credits page: web requests 2 per 10,000; compute 10 per GB-hour, <https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/>). Sign-up and sign-in never reach a Function.
