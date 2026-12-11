# 02 · Function guards: production-only approve, AI Gateway off, no-store, rate limit

**What good looks like:** every console Function has its routing and rate limit in `config` and runs guards before any work. It fails closed and returns `Cache-Control: no-store`. Unexpected errors return a generic 500 with the request id, and the stack goes to the Function log only.

Sources:
- Functions API (`Config`, `context.deploy.context`, `context.requestId`): <https://docs.netlify.com/build/functions/api/>. "`context`: the context of the deploy that the function belongs to."
- Rate limiting: <https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/>. `windowSize` "in seconds. Maximum is 180." "rate limits for functions cannot be defined in the `netlify.toml` configuration file." Free plan: 2 code-based rules per project.
- AI Gateway: <https://docs.netlify.com/build/ai-gateway/overview/>. On credit-based plans Netlify sets `ANTHROPIC_API_KEY` and `ANTHROPIC_BASE_URL` for you, unless you provide your own keys. See `../../docs/environment-variables-and-ai-gateway.md`.

## Files
- `guards.ts`: `assertDirectAnthropic(env)` (refuse when `ANTHROPIC_BASE_URL` is set or our key is missing), `assertProduction(context)` (D-003), `json()`, and the `guarded()` wrapper.
- `approve.ts`: the shape of `netlify/functions/approve.mts`, with `config = { path: "/api/approve", method: ["POST"], rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ["ip","domain"] } }`.
- `guards.test.ts`: 4 tests with a fake `Context`.

## Run
From `knowledge/` (where `node_modules` resolves):
```bash
node --test netlify-engineer/examples/02-function-guards/guards.test.ts
```
```bash
npx tsc --noEmit --strict --allowImportingTsExtensions --module nodenext --target es2022 --skipLibCheck --types node netlify-engineer/examples/02-function-guards/*.ts
```
Result when written (2026-12-11): 4 pass, 0 fail; `tsc` exit 0 against `@netlify/functions` types.

## Notes
- Node's type stripping doesn't support TypeScript parameter properties (`constructor(public status…)`): it fails with `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`. Declare fields explicitly.
- Use the 2 Free-plan rate-limit rules on `/api/login` and `/api/chat`+`/api/approve` (or a shared `/api/*` rule). Add per-session limits in Blobs counters in code.
