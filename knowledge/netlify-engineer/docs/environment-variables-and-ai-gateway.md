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
| Name | Secret | Set where | Used by |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | yes | Netlify UI (our own key, disables the gateway) | chat and job Functions |
| `GITHUB_TOKEN` | yes | Netlify UI | approve Function |
| `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET` | yes | Netlify UI | session Function, guard |
| `GITHUB_OWNER`, `GITHUB_REPO`, `AGENT_DAILY_TOKEN_BUDGET`, `CONSOLE_COMMITS_ENABLED` | no | Netlify UI (not `netlify.toml`: Functions can't see those) | Functions |
