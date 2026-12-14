# Netlify Functions: limits, config and the Context object

Sources:
- Configuration for functions: <https://docs.netlify.com/build/functions/configuration/>
- Functions API reference: <https://docs.netlify.com/build/functions/api/>
- Background Functions: <https://docs.netlify.com/build/functions/background-functions/>
- Scheduled Functions: <https://docs.netlify.com/build/functions/scheduled-functions/>

## Default limits (configuration page table)
| Setting | Default | Configurable? |
|---|---|---|
| Region | `cmh` (US East, Ohio) | yes |
| Memory | 1024 MB | yes (1024–4096 MB, "billing scales linearly") |
| Synchronous execution limit | **60 seconds** | no |
| Scheduled execution limit | **30 seconds** | no |
| Background execution limit | **15 minutes** | no |
| Buffered request/response payload | 6 MB (binary ≈ 4.5 MB after Base64) | no |
| Streamed response payload | **20 MB** | no |
| Background request/response payload | **256 KB** | no |
API reference: "Streaming functions have a 60-second execution limit and a 20 MB response size limit."

## Background functions (quotes)
- "There is an initial `202` success response… The function will run separately in the background until it completes or it reaches the 15 minute execution limit. **If function invocation returns an error, a retry happens after one minute. If it fails again, another retry happens two minutes later.**" → jobs must be idempotent.
- Enable with `export const config = { background: true, path: "/api/jobs/run" }`. The `-background` filename suffix "is still fully supported", but new functions should use `config.background`.
- "Background functions don't support response streaming because they don't return responses."

## Function shape (modern API)
```ts
import type { Config, Context } from "@netlify/functions";
export default async (req: Request, context: Context) => new Response("ok");
export const config: Config = { path: "/api/agents", method: ["GET"] };
```
- `path` takes URLPattern syntax (`/api/proposals/:id/approve`) and an array. With a custom `path`, the default `/.netlify/functions/<name>` URL stops working.
- `method` restricts HTTP methods. `excludedPath`, `preferStatic`, `memory`, `region`, `schedule`, `background`, `rateLimit` are also config keys.
- `context.deploy.context` is "the context of the deploy that the function belongs to" (`production`, `deploy-preview`, `branch-deploy`, `dev`). The approve Function checks it (D-003).
- Also: `context.cookies.get/set/delete`, `context.ip`, `context.params`, `context.requestId`, `context.site.url`, and `context.waitUntil(promise)` to finish work after responding (counts toward duration and billing).
- `.mts`/`.mjs` files run as ES modules. The runtime uses the build's Node version, with a fallback default of Node 24.

## Bundling extra files
`netlify.toml`: `[functions] included_files = [".claude/agents/*.md"]` ships the agent definitions with the Functions.

## Rate limits and paths (pointer)
`config.rateLimit` is per Function file, and the Free plan allows 2 rules. A `path` array is accepted (Functions API), but whether one file with several paths is one rule is not documented. Allocation for Beach Day and what to verify on a Deploy Preview: `headers-redirects-and-netlify-toml.md`, "Rate-limit rules with Supabase Auth". Example: `../examples/02-function-guards/approve.ts`.
