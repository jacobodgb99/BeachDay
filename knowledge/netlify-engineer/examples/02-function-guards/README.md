# 02 · Function guards: production-only approve, AI Gateway off, no Supabase secret key, no-store, rate limit

**What good looks like:** every console Function has its routing and rate limit in `config` and runs guards before any work. It fails closed and returns `Cache-Control: no-store`. Unexpected errors return a generic 500 with the request id, and the stack goes to the Function log only. With Supabase Auth (D-007, **Accepted 2026-12-14**) the guards also refuse to run if a Supabase secret key exists anywhere in the environment.

Sources:
- Functions API (`Config`, `context.deploy.context`, `context.requestId`): <https://docs.netlify.com/build/functions/api/>. "`context`: the context of the deploy that the function belongs to."
- Rate limiting: <https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/>. `windowSize` "in seconds. Maximum is 180." "rate limits for functions cannot be defined in the `netlify.toml` configuration file." Free plan: 2 code-based rules per project. "a rule that does not pass validation does not fail the deploy", so read the deploy log.
- AI Gateway: <https://docs.netlify.com/build/ai-gateway/overview/>. On credit-based plans Netlify sets `ANTHROPIC_API_KEY` and `ANTHROPIC_BASE_URL` for you, unless you provide your own keys. See `../../docs/environment-variables-and-ai-gateway.md`.
- Supabase API keys: <https://supabase.com/docs/guides/api/api-keys>. The publishable key (`sb_publishable_…`) is "Safe to expose online" and only reaches what RLS allows. Secret keys (`sb_secret_…`) and the legacy `service_role` JWT bypass RLS, so we never set one.

## Files
- `guards.ts`:
  - `assertNoSupabaseSecrets(env)` runs for **every** Function. It refuses (HTTP 500, body `{"error":"misconfigured"}`) if a variable name matches the canonical rule `/(^|_)SERVICE_(ROLE|KEY)|^(VITE_|NEXT_PUBLIC_)?SUPABASE_.*(SECRET|JWT|SERVICE)/i` (security review F-03; it catches `SUPABASE_SERVICE_KEY`) even if the value is empty, if any value contains `sb_secret_`, or if any value is a JWT whose payload says `"role":"service_role"`. The Function log gets the variable **names**, never the values.
  - `assertSupabasePublicPair(env)` runs for auth Functions (`auth: true`). `VITE_SUPABASE_URL` must be exactly `https://<ref>.supabase.co` and `VITE_SUPABASE_PUBLISHABLE_KEY` must start `sb_publishable_`. That catches a pasted legacy JWT or secret key.
  - `supabaseProjectOrigin(raw)` is the shared URL check. Example 04 uses the same function at build time.
  - `assertDirectAnthropic(env)` (refuse when `ANTHROPIC_BASE_URL` is set or our key is missing), `assertProduction(context)` (D-003), `json()` and the `guarded()` wrapper. Order: forbidden secrets, public pair, Anthropic, production, handler. The token and role check (`requireSuperAdmin`, agent-console-engineer) runs inside the handler, after these.
- `approve.ts`: the shape of `netlify/functions/proposals.mts`. One file serves `GET /api/proposals/:id`, `…/approve` and `…/reject`, so it uses **one** rate-limit rule: `rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip","domain"] }`.
- `guards.test.ts`: 12 tests with a fake `Context` and clearly fake keys.

## Run
From `knowledge/` (where `node_modules` resolves):
```bash
node --test netlify-engineer/examples/02-function-guards/guards.test.ts
```
```bash
npx tsc --noEmit --strict --allowImportingTsExtensions --module nodenext --target es2022 --skipLibCheck --types node netlify-engineer/examples/02-function-guards/*.ts
```
Result when written (2026-12-11): 10 pass, 0 fail; `tsc` exit 0 against `@netlify/functions` types. Mutation check: with the `assertNoSupabaseSecrets` call removed 3 tests fail, and with the name check disabled 2 fail, so the tests bite.

## Notes
- Node's type stripping doesn't support TypeScript parameter properties (`constructor(public status…)`): it fails with `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`. Declare fields explicitly.
- **Rate-limit rules (Free plan: 2).** `/api/session` is gone with Supabase Auth, since Supabase's own Auth limits cover sign-in. Recommended: rule 1 on the one Function that serves `POST /api/chat` and `POST /api/jobs`, rule 2 on `proposals.mts` (this file). Keep `GET /api/jobs/:id` (polled every 2 to 3 s) in a **separate** Function with no rule, or it eats the chat budget. Reasons and the checks to run on a Deploy Preview are in `../../docs/headers-redirects-and-netlify-toml.md`. Add per-user limits in Blobs counters, keyed by the verified user id.
- The guard does not cache its result. `process.env` is small, so scanning it per request is cheap. Memoising per warm instance is safe, because a Function's environment doesn't change while it runs.
- The checks use the **names** of variables only in logs. Never put a value into an error, a log line or a response.
