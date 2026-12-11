# 04 — Agent Console: chat with the agents, approve their code changes

> Audience: the agents building `/console/` and `netlify/functions/*`, and the security reviewer.
> Researched 2026-12-10 from the Claude API docs (platform.claude.com: models, Messages API, streaming, tool use, errors, rate limits), Claude Code subagent docs (code.claude.com), the GitHub REST docs (contents, git data, fine-grained PATs, rate limits, rulesets) and the Netlify docs (Functions limits, Background Functions, Blobs, rate limiting, env vars, Secrets Controller, password protection).

## 1. What it does

A page in the deployed app, `/console/`, that:

1. **Lists every agent** in `.claude/agents/*.md` with its **name**, **model** and **personality**.
2. Lets the user **chat** with any agent. Claude is called **only from a Netlify Function**, with the key in an environment variable.
3. Lets an agent **propose code changes** (files plus a rationale). Nothing touches GitHub until the user reviews the diff and clicks **Approve**; the function then commits to GitHub, and **Netlify redeploys** automatically from the new commit (doc 03 §6).

```text
[Console UI] ─login─▶ /api/session ──(cookie)──▶ /api/agents ─▶ list
     │                                            /api/chat (stream, ≤60 s) ─▶ Claude
     │                                            /api/jobs (enqueue) ─▶ agent-run (background, ≤15 min) ─▶ Claude + read-only repo tools
     │                                                                        └─▶ Blobs: jobs/{id}, proposals/{id}
     └─ review diff ─▶ /api/proposals/{id}/approve ─▶ re-validate ─▶ GitHub API commit ─▶ Netlify deploy
```

## 2. Agent definitions (`.claude/agents/*.md`)

These are Claude Code **subagent files**: Markdown with YAML frontmatter, and the body is the system prompt. From the Claude Code docs:

- Only **`name`** and **`description`** are required. `name` ≤ 256 characters, can't start with `-` or contain `:`.
- Optional fields include `tools`, `disallowedTools`, **`model`** (`sonnet`, `opus`, `haiku`, `fable`, a full model ID such as `claude-opus-5-5`, or `inherit`), `permissionMode`, `effort` (`low`…`max`), `maxTurns`, `skills`, `mcpServers`, `hooks`, `memory`, `color`, `isolation`, `background`, `initialPrompt`, `omitClaudeMd`, `experimental`.
- Claude Code **skips** a file with no `name`, with a `name` but no `description`, or with YAML that doesn't parse. It scans `.claude/agents/` recursively.
- **There is no `personality` field.** The docs don't say how unknown keys are treated, so don't invent frontmatter keys. **Convention for this project:** every agent body starts with a `## Personality` section (one or two sentences). The console shows that section; the rest of the body is the system prompt.

```markdown
---
name: scoring-scientist
description: Owns the beach-day scoring model in src/score. Use for threshold tuning and score explanations.
model: opus
effort: high
tools: Read, Grep, Glob, Edit
color: cyan
---
## Personality
Careful, evidence-first meteorologist who cites sources and explains trade-offs in plain language.

## Role
You own src/score/** and its tests…
```

**Parsing in the console:** use a real YAML parser (e.g. `yaml` or `gray-matter`) server-side; never `eval`. Output `{ id: filename, name, description, model, modelId, effort, personality, color }`. Either:
- **Build time (recommended):** a build step writes `dist/console/agents.json` (no secrets in it, safe to serve to logged-in users), **or**
- **Runtime:** `netlify.toml` → `[functions] included_files = [".claude/agents/*.md"]` and read them in `agents.mts`.

Both reflect the definitions **of the deployed commit**, which is what we want: a newly approved agent file appears after the redeploy.

**Alias → Claude API model ID** (Claude Code aliases aren't API IDs; keep this map in one config file and review it when models change):

| Frontmatter `model` | API model ID (2026-12) |
|---|---|
| `opus` / omitted / `inherit` | `claude-opus-5-5` (default; Opus 5.5: $4/$20 per MTok, 1M context, 128K output, default effort `medium`) |
| `sonnet` | `claude-sonnet-5-5` ($2/$10, default effort `high`) |
| `haiku` | `claude-haiku-5-5` (from $0.10/$0.50) |
| `fable` | `claude-fable-5-2` ($8/$40, most capable) |
| full ID (`claude-…`) | passed through if it's on an **allow-list** of known IDs |

## 3. Calling Claude from Functions

Use the official TypeScript SDK `@anthropic-ai/sdk` (`new Anthropic()` reads `ANTHROPIC_API_KEY`, and `ANTHROPIC_BASE_URL` if set). Per **D-006**, we set our own key and never set `ANTHROPIC_BASE_URL`. Otherwise Netlify AI Gateway would bill usage in Netlify credits. Every Claude-calling Function asserts this at startup (`knowledge/netlify-engineer/examples/02-function-guards`). The SDK sets the `anthropic-version` header (the docs' examples now use `2026-10-21`).

Model behaviour that matters here (from the models overview and docs):

- **Opus 5.5 / Fable 5.2:** thinking is **always adaptive**. Omit `thinking`; `{type: "disabled"}` or `budget_tokens` return **400**. Control depth and latency with `output_config: { effort }`. Opus 5.5 defaults to `medium`, so **set it explicitly** (`low` for chat, `high` for coding jobs).
- **Forced tool choice** (`tool_choice: {type: "any" | "tool"}`) returns **400** on Opus 5.5, Sonnet 5.5 and Fable 5.2. Use `auto`, `strict: true` tool schemas and clear instructions.
- **No assistant prefill** on current models.
- **`stop_reason: "refusal"`:** always check `stop_reason` before reading content. Opt into the **server-side fallback** (`betas: ["server-side-fallback-2026-07-01"]`, `fallbacks: "default"`) on the beta Messages endpoint so a declined request is retried on a fallback model inside the same call. (Enabled in the sketches below; drop it if the team prefers hard failures.)
- **Streaming:** SSE events `message_start` → `content_block_start` / `content_block_delta` (`text_delta`, `input_json_delta`, `thinking_delta`) / `content_block_stop` → `message_delta` → `message_stop`, plus `ping`, and possibly an in-stream `error` (e.g. `overloaded_error`).
- **Errors:** 400 invalid_request, 401 authentication, 403 permission, 413 request_too_large, **429 rate_limit_error** (honour `retry-after`; a spend-cap 429 has none), 500 api_error, 504 timeout_error, **529 overloaded_error**. The SDK retries twice by default. In 60 s functions, lower `maxRetries` and set `timeout` so the function can still answer the browser.
- **Rate limits** are RPM / ITPM / OTPM per model class; **cached input tokens don't count toward ITPM**, so prompt-cache the agent's system prompt and repo context (`cache_control: {type: "ephemeral"}` on the last stable block).
- Pricing reminder: a long Opus job that reads 200K tokens of repo context costs ≈ $0.80 input before caching. The token budget in §6.5 matters.

### 3.1 Chat (streaming, synchronous function, ≤ 60 s)

```ts
// netlify/functions/chat.mts (sketch)
import Anthropic from "@anthropic-ai/sdk";
import type { Config } from "@netlify/functions";
import { requireSession, loadAgent, checkBudget, recordUsage } from "./_lib/index.ts";

const client = new Anthropic({ timeout: 55_000, maxRetries: 1 });

export default async (req: Request) => {
  const session = await requireSession(req);            // 401 if missing/expired; checks Origin too
  const { agentId, messages } = await req.json();        // validate: array of {role, content:string}, size caps
  const agent = await loadAgent(agentId);                // from agents.json; 404 if unknown
  await checkBudget(session);                            // 429 if daily token budget exhausted

  const stream = client.beta.messages.stream({
    model: agent.modelId,
    max_tokens: 8000,
    output_config: { effort: "low" },                    // chat: fast; jobs use "high"
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [
      { type: "text", text: CONSOLE_CONTRACT },          // shared rules (read-only in chat, how to request a job)
      { type: "text", text: agent.systemPrompt, cache_control: { type: "ephemeral" } },
    ],
    messages,
  });

  const body = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) =>
        controller.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      try {
        for await (const ev of stream) {
          if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") send("text", ev.delta.text);
        }
        const final = await stream.finalMessage();
        if (final.stop_reason === "refusal") send("refusal", {});
        await recordUsage(session, final.usage);
        send("done", { stop_reason: final.stop_reason });
      } catch (err) {
        send("error", { message: "The agent is unavailable, try again." });   // never echo raw errors/keys
      } finally { controller.close(); }
    },
  });
  return new Response(body, { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } });
};

export const config: Config = {
  path: "/api/chat", method: "POST",
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
```

The browser reads it with `fetch()` + `response.body.getReader()` (POST with a JSON body; `EventSource` only does GET). Chat history lives **on the server** (Blobs, `conversations/{id}`, tied to the session). The browser sends only `{conversationId, text}`, and the Function rebuilds the message list from the stored transcript, capped (e.g. the last 30 messages / 100 KB). OWASP: "Conversation history received from the client is untrusted input" (<https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html>). Working code: `knowledge/agent-console-engineer/examples/01-sse-chat-relay`. Chat **has no write tools**: to change code, the agent tells the user to "start a change job" (or the UI offers a button).

### 3.2 Change jobs (tool loop, background function, ≤ 15 min)

Proposing code means reading files, thinking and producing full new file contents, which often takes longer than 60 s with Opus at high effort. So it runs in a **background function**:

1. `POST /api/jobs {agentId, instruction}` (sync, auth'd, rate-limited): creates `jobs/{id}` in Blobs (`status: "queued"`, `baseSha` = current `main` HEAD, `owner` = session), then calls the background function `POST /api/agent-run` with **only the job id** (background payload limit 256 KB) and an internal HMAC header, and returns `202 {jobId}`.
2. `agent-run.mts` (`config.background = true`): loads the job and sets `status: "running"` with a **conditional write** (`onlyIfMatch` ETag), so Netlify's automatic retries (after 1 min, then 2 min) never run a job twice. Then it runs a **manual tool-use loop** (manual, not the SDK tool runner, so every tool call goes through our checks):

| Tool | Does | Guard |
|---|---|---|
| `list_files(path_prefix)` | lists repo paths at `baseSha` (GitHub `GET /repos/{o}/{r}/git/trees/{sha}?recursive=1`, cached per job) | read-only |
| `read_file(path)` | file content at `baseSha` (`GET /repos/{o}/{r}/contents/{path}?ref={sha}`) | read-only; **deny-list** (`.env*`, anything secret-looking); size cap 200 KB; content wrapped as untrusted data |
| `propose_change({summary, files:[{path, action:"create"|"update"|"delete", content?}]})` | stores the proposal in Blobs | **allow-list** check (§6.3), size/count caps, secret scan, `strict: true` schema; **never commits** |

   Tool definitions use `strict: true` and `additionalProperties: false`. Requests use `client.beta.messages.stream(...)` + `.finalMessage()` (avoids HTTP timeouts with large `max_tokens`), `output_config: { effort: "high" }`, `max_tokens` ≈ 32K, and `eager_input_streaming: true` on `propose_change` (large inputs). **Validate every parsed tool input against the schema** before acting, and return failures as `tool_result` with `is_error: true`. Return all `tool_result` blocks of one turn in a single user message.
3. After each turn, append a progress event to Blobs (`jobs/{id}` → `events[]`: "read src/score/score.ts", "proposed 2 files"), check a **cancel flag**, and check the job's **token budget** and the **13-minute wall-clock** guard. If it's near the limit, save the conversation (`jobs/{id}/messages`) and either stop with `status: "needs_continue"` (the user clicks Continue → a new background run resumes from the checkpoint) or re-invoke itself.
4. The UI polls `GET /api/jobs/{id}` every 2–3 s (strong-consistency read), showing progress, then the proposal.

If jobs regularly exceed one background run, evaluate **Netlify Async Workloads** (durable multi-step workloads with retries, listed in Netlify's docs) before building our own chaining. Anthropic **Managed Agents** (hosted agent loop and sandbox) is another option, but the brief requires the Claude API to be called from our Netlify Function with approval-gated commits, so we own the loop.

## 4. Proposal → review → Approve → commit → redeploy

**Proposal record** (`proposals/{id}`): `{ id, jobId, agent, summary, baseSha, files: [{path, action, content, oldSha}], status: "pending"|"approved"|"rejected"|"stale"|"committed"|"failed", createdAt, commitSha? }`.

**Review UI:** a unified diff per file (computed server-side against `baseSha`), the agent's summary, file count, a **"touches sensitive paths: none"** badge and the CI hint "Netlify will redeploy production". Buttons: **Approve & deploy**, **Reject**, **Ask agent to revise** (new job with feedback).

**`POST /api/proposals/{id}/approve`** (auth + CSRF + rate limit). Commits go **straight to `main`** ([D-003](decisions.md)). The Function refuses unless `context.deploy.context === "production"`, so Deploy Previews never commit, and it checks the credit budget first ([D-004](decisions.md)):
1. Load the proposal (strong read); it must be `pending`; set `approving` with an ETag-conditional write (no double approve).
2. **Re-validate everything server-side**: allow-list, deny-list, sizes, secret scan. Never trust the earlier check or the browser.
3. **Staleness:** get `main` HEAD. If it moved past `baseSha` and any proposed path changed since `baseSha` (compare commits), mark `stale` and ask the agent to rebase (new job). If unrelated paths changed, commit on top of the new HEAD.
4. Commit **atomically with the Git Data API** (several files in one commit):
   - `GET /repos/{o}/{r}/git/ref/heads/main` → head SHA → `GET …/git/commits/{sha}` → base tree
   - `POST …/git/trees` with `base_tree` and entries `{path, mode: "100644", type: "blob", content}` (or `sha: null` to delete)
   - `POST …/git/commits` with `message`, `tree` and `parents: [head]`
   - `PATCH …/git/refs/heads/main` with `{sha: newCommit, force: false}` → a fast-forward only; if it fails, someone pushed in between: retry from step 3 once, else mark `stale`.
   - For a single-file change, `PUT /repos/{o}/{r}/contents/{path}` (`message`, base64 `content`, `sha` of the replaced blob, `branch`) also works. GitHub warns not to run create/update and delete **in parallel** (conflicts), so keep calls **serial**.
5. Commit message: `agent(<name>): <summary>\n\nProposal: <id>\nApproved-via: Beach Day Agent Console`. No `[skip ci]`.
6. Store `commitSha`, set `committed`, write an audit entry. Netlify's continuous deployment builds the commit.
7. **Deploy status:** the build writes `dist/version.json` with `COMMIT_REF`; the console polls `/version.json` until it equals `commitSha`, then shows "Live ✅" (no Netlify API token needed). Offer **Revert** (same flow, a proposal that restores the previous content, also needing approval) and point to Netlify's instant rollback.

## 5. Security design

### 5.1 Threat model (what we defend against)

| Threat | Mitigation |
|---|---|
| Stranger finds `/console/` and burns the Claude budget or pushes code | Password gate on **every** `/api/*` endpoint (not just the page), login rate limit and lockout, Netlify rate limits, daily token budget |
| API key or GitHub token leaks to the browser or the repo | Keys only in Netlify env vars (on Free they're visible to builds too, [D-004](decisions.md)); **our own post-build secret scan** fails builds whose `dist/` contains them; CSP `connect-src` excludes Anthropic/GitHub; errors never echo upstream bodies; tokens never logged |
| **Prompt injection** (in repo files, user text or tool output) makes an agent write malicious code (e.g. exfiltrate data, edit a Function to dump env vars) | The model **can't commit**; the **path allow-list** forbids `netlify/functions/**`, `netlify.toml`, `package*.json`, `.github/**`, `.claude/**`, `_headers` and other server/config paths; the human reviews the full diff; server-side re-validation at approve time |
| Compromised or over-broad GitHub token | **Fine-grained PAT**: only this repo, Contents read/write only, short expiry; optional push ruleset restricting paths |
| CSRF (another site makes the logged-in browser approve) | `SameSite=Strict` cookie, `Origin` check on all POSTs, custom header `X-Console: 1` (forces a CORS preflight), no CORS headers on `/api/*` |
| Double commits / races | ETag-conditional writes in Blobs (strong consistency), fast-forward-only ref update |
| Agent approves its own work | Approve exists only as an authenticated **UI action**; no tool or job can call it; the approve endpoint rejects the internal job HMAC |

### 5.2 Password gate

- We're on the **Netlify Free plan** ([D-004](decisions.md)), so the built-in options don't apply. Netlify's built-in **Password Protection** (shared password / team login) is a Pro/Enterprise feature; on Credit-based Free/Personal/Pro plans the UI replaces it with **Project visibility** (private = Netlify team login). It protects pages, but we **still need our own check in every Function**, because Functions must reject unauthenticated calls themselves. If the whole site should stay public (the beach app is public!), site-wide protection isn't an option anyway.
- Our gate: `POST /api/session {password}` → compare against `CONSOLE_PASSWORD_HASH` (scrypt via `node:crypto` `scryptSync` + `timingSafeEqual`; store the salt with the hash) → create a random session id in Blobs (`sessions/{id}`, expiry 8–12 h) → cookie `bd_session=<id>.<HMAC(SESSION_SECRET)>; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=43200`.
- Login throttling: Netlify `rateLimit` (5 requests / 60 s per IP on `/api/session`; this is one of the Free plan's two rules) **plus** a failed-attempt counter in Blobs (lock out for 15 min after 10 failures) because Netlify's enforcement can lag up to 10 s.
- Logout deletes the Blobs session. Password: ≥ 16 random characters, stored only in the user's password manager. Accessibility: allow paste and password managers (WCAG 2.2 SC 3.3.8 Accessible Authentication).
- Upgrade path if more people need access: OAuth (e.g. GitHub login restricted to an allow-list of usernames).

### 5.3 GitHub token: fine-grained PAT, one repo

**Decision [D-005](decisions.md): use a fine-grained personal access token** (not a GitHub App).

Create at GitHub → Settings → Developer settings → **Fine-grained tokens**:
- **Resource owner:** the account that owns `BeachDay`. **Repository access: "Only select repositories" → `BeachDay`** (GitHub: "choose the minimal repository access that meets your needs").
- **Permissions:** Repository → **Contents: Read and write** (needed for "create or update file contents", trees, commits and refs). **Metadata: Read** is added automatically. Nothing else, and in particular **not Workflows**: GitHub requires the Workflows permission to modify `.github/workflows`, so leaving it off is a second barrier against CI tampering.
- **Expiration:** set one (90 days; GitHub "highly recommends" an expiration; the maximum is 366 days or none). Add a calendar reminder to rotate; the console shows a banner when GitHub returns 401.
- Limits: fine-grained PATs are tied to the user and **can't contribute to repos where the user is only an outside collaborator**, so the owner should create it. GitHub recommends **GitHub Apps** for long-lived integrations; that's the upgrade path if D-005 is revisited.
- Rate limits: 5,000 requests/hour for a PAT; **secondary limits**: ≤ 100 concurrent requests, ≤ 80 content-creating requests/minute and ≤ 500/hour; GitHub asks for **serial** mutating requests with ~1 s between them, and honouring `retry-after` (else wait ≥ 1 min, exponential backoff).
- Optional defence in depth: a **push ruleset** on `main` with "Restrict file paths" (fnmatch, e.g. `netlify/functions/**`, `.github/**`), with bypass for the repo admin only. Check that rulesets with push rules are available for this repo's plan before relying on it.

### 5.4 Allow-list of paths agents may change

Enforced in `_lib/allowlist.ts`, at **proposal time and again at approve time**:

```ts
export const ALLOW = [
  "src/**", "public/**", "index.html", "console/index.html",   // app code & assets
  "tests/**", "docs/**", "README.md",
];
export const DENY = [                       // deny wins over allow
  "netlify/**", "netlify.toml", "public/_headers", "public/_redirects",
  ".claude/**", ".github/**", "package.json", "package-lock.json", "pnpm-lock.yaml",
  "vite.config.*", "tsconfig*.json", "**/.env*", "**/*.pem", "**/*.key", "public/sw.js",
];
// Also reject: absolute paths, "..", backslashes, NUL, paths > 200 chars, > 10 files per proposal,
// > 200 KB per file, non-UTF-8, binary; scan content for secret patterns
// (sk-ant-…, github_pat_…, ghp_…, "BEGIN PRIVATE KEY") and for references to process.env in src/**.
```

Rationale: anything that runs **server-side or at build time** (Functions, `netlify.toml`, `package.json` scripts and dependencies, Vite config) could read secrets or change security headers, so **humans change those through normal git**, never through the console. `public/sw.js` is denied because a malicious service worker persists on users' phones. Changes to agent definitions (`.claude/**`) also go through git, so an agent can't rewrite its own instructions.

### 5.5 Rate limits and spend control

| Layer | Limit (starting values) |
|---|---|
| Netlify `rateLimit` (per IP+domain, window ≤ 180 s; **Free plan: 2 rules**, [D-004](decisions.md)) | `/api/session` 5/min · one Function serving `/api/chat` + `/api/jobs` 20/min |
| App-level (Blobs counters, strong consistency) | `/api/jobs` 5/min · `/api/proposals/*` 20/min · `/api/agents` 60/min; per session ≤ 2 running jobs; ≤ 10 jobs/day; daily token budget `AGENT_DAILY_TOKEN_BUDGET` from `usage.input_tokens + output_tokens` |
| **Netlify credits** (Free: 300/month, hard limit; the whole team's sites pause at 0) | Each Approve = 1 production deploy = **15 credits**; background job ≈ 1.7 credits per 10 min. The console shows estimated credits used and deploys this month, double-confirms below ~60 credits left, and refuses to approve below 30 ([D-004](decisions.md)) |
| Claude API | per-request `max_tokens`; org spend limits in the Claude Console; handle 429 / 529 gracefully |
| GitHub | serial writes; backoff on 403/429 secondary limits |

### 5.6 No secrets in the browser: checklist

- [ ] The browser only talks to our origin (`/api/*`) and Open-Meteo (CSP `connect-src`).
- [ ] No env var is read in `src/**` (lint rule plus a secret-pattern test); Vite's `import.meta.env` only exposes `VITE_*`, and **no secret may start with `VITE_`**.
- [ ] Functions return sanitised errors; logs redact `authorization`, `x-api-key`, cookies.
- [ ] `agents.json` has no secrets (the system prompts are fine to show logged-in users; don't put secrets in agent files).
- [ ] Proposal content is rendered as **text** in the diff view (never `innerHTML`), because agent output is untrusted.
- [ ] Our post-build secret scan runs in `npm run build` (Netlify secret scanning isn't available on Free, [D-004](decisions.md)).

## 6. Handling long agent jobs within Netlify's limits (summary)

| Work | Where | Limit | Pattern |
|---|---|---|---|
| Login, list agents, poll job, approve/commit | sync function | 60 s | fast I/O only; set SDK/GitHub timeouts < 50 s |
| Chat answer | **streaming** function | 60 s, 20 MB | `effort: "low"`, `max_tokens` ~8K; if it approaches 55 s, end with "(continued…)" and let the user ask to continue |
| Read repo + propose change | **background** function | 15 min, 256 KB request | 202 + job id; progress and results in Blobs; client polls; idempotent on Netlify retries; checkpoint/continue past ~13 min |
| Scheduled housekeeping (expire sessions, prune Blobs) | scheduled function | 30 s | daily cron |
| Bigger multi-step pipelines | Netlify Async Workloads (evaluate) | — | durable steps with retries |

## 7. Build order for the agent team

1. `_lib/auth.ts` + `/api/session` + tests (hash, cookie, lockout).
2. `/api/agents` + the `.claude/agents` parser + console list UI.
3. `/api/chat` streaming + chat UI (a11y: live region, see doc 05).
4. GitHub read tools + `/api/jobs` + `agent-run` background loop + polling UI.
5. Proposal store + diff view + allow-list + `/approve` with Git Data API commit.
6. `version.json` deploy detection, revert, audit log, budgets.
7. Security review against §5 before enabling the commit path in production (until then, `GITHUB_TOKEN` is unset in production and Approve is disabled).

## Sources

- Claude models overview: <https://platform.claude.com/docs/en/models/overview>
- Messages API (create): <https://platform.claude.com/docs/en/api/messages/create> · Streaming: <https://platform.claude.com/docs/en/build-with-claude/streaming>
- Tool use overview: <https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview> · Structured outputs / strict tools: <https://platform.claude.com/docs/en/build-with-claude/structured-outputs>
- Effort: <https://platform.claude.com/docs/en/build-with-claude/effort> · Prompt caching: <https://platform.claude.com/docs/en/build-with-claude/prompt-caching>
- Errors: <https://platform.claude.com/docs/en/api/errors> · Rate limits: <https://platform.claude.com/docs/en/api/rate-limits> · Refusals and fallback: <https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback>
- TypeScript SDK: <https://github.com/anthropics/anthropic-sdk-typescript>
- Claude Code subagents (frontmatter reference): <https://code.claude.com/docs/en/sub-agents>
- GitHub REST, repository contents: <https://docs.github.com/en/rest/repos/contents> · Git trees: <https://docs.github.com/en/rest/git/trees> · Git commits: <https://docs.github.com/en/rest/git/commits> · Git refs: <https://docs.github.com/en/rest/git/refs>
- GitHub, managing personal access tokens: <https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens> · Permissions for fine-grained PATs: <https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens>
- GitHub REST rate limits: <https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api> · Best practices: <https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api> · Rulesets: <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets>
- Netlify: Functions configuration/limits <https://docs.netlify.com/build/functions/configuration/> · Functions API (streaming, rateLimit) <https://docs.netlify.com/build/functions/api/> · Background Functions <https://docs.netlify.com/build/functions/background-functions/> · Blobs <https://docs.netlify.com/build/data-and-storage/netlify-blobs/> · Rate limiting <https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/> · Password protection <https://docs.netlify.com/manage/security/secure-access-to-sites/password-protection/> · Secrets Controller <https://docs.netlify.com/build/environment-variables/secrets-controller/> · Env vars in Functions <https://docs.netlify.com/build/functions/environment-variables/> · Async Workloads <https://docs.netlify.com/build/async-workloads/get-started/>
