# 04 — Agent Console: chat with the agents, approve their code changes

> Audience: the agents building `/console/` and `netlify/functions/*`, and the security reviewer. Owner: agent-console-engineer (Otto).
> Researched 2026-12-10 from the Claude API docs (platform.claude.com: models, Messages API, streaming, tool use, errors, rate limits), Claude Code subagent docs (code.claude.com), the GitHub REST docs (contents, git data, fine-grained PATs, rate limits, rulesets) and the Netlify docs (Functions limits, Background Functions, Blobs, rate limiting, env vars, Secrets Controller, password protection).
> Updated 2026-12-11 for **Supabase Auth**, which the lead **accepted on 2026-12-14 ([D-007](decisions.md#d-007-supabase-auth-replaces-the-console-password-gate))**. Sign-in, the route guards (§5.2), the rate-limit rules (§5.5) and the build order (§7) are the accepted design; the password gate in §5.2.1 is superseded. Accepting D-007 didn't answer the lead's open questions (MFA for `super_admin`, a separate console origin, sign-up on or off), which stay open, and **commits stay off until the security expert's release gate passes** (§7 step 9). Full auth design: [`architecture/auth.md`](architecture/auth.md). Security rules: [`security/console-rules.md`](security/console-rules.md) (security-expert); threat model: [`security/threat-model.md`](security/threat-model.md).
> Updated 2026-12-14 to match the security expert's console rules: Approve checks and their order (§4), re-auth (§4.1), the guard order and failure codes (§5.2), the allow-list (§5.4) and the rate-limit rules (§5.5). **Where this doc and [`console-rules.md`](security/console-rules.md) differ, the console rules win**; raise the difference with the orchestrator.
> Updated 2026-12-15 (build wave 1, Otto): the built routes and SSE format (§3.1, §5.2 route table), the six route codes confirmed in console rules §2.1 (§5.2), the credit-estimate source for check #8 (§4.2), `baseSha` read by `agent-run` (§3.2) and §5.4 matched to console rules §3. Code: `netlify/functions/**`; tests: `tests/unit/functions/**`.
> Updated 2026-12-15 for the security expert's design review ([`security/reviews/2026-12-11-supabase-auth-design.md`](security/reviews/2026-12-11-supabase-auth-design.md) §2–3): the claim after check #11 with a refusal at #10/#11 leaving the proposal `pending` (D4, §4), the Approve contract order (D6, §4 and §5.2), failure codes in bodies (D1, D2, §5.2), `x-job-mac` refused on every browser route (D3, confirmed), the canonical env-guard rule (F-03) and `auth/**` on DENY (D5, §5.4). Checked against console rules §1–§3 and §6 as the security expert updated them for F-11 (2026-12-15), including the request-guard codes.

## 1. What it does

A page in the deployed app, `/console/`, that:

1. **Lists every agent** in `.claude/agents/*.md` with its **name**, **model** and **personality**.
2. Lets the **`super_admin`** (the project lead) **chat** with any agent. Claude is called **only from a Netlify Function**, with the key in an environment variable.
3. Lets an agent **propose code changes** (files plus a rationale). Nothing touches GitHub until the `super_admin` reviews the diff and clicks **Approve**; the Function then commits to GitHub, and **Netlify redeploys** automatically from the new commit (doc 03 §6).

Only a signed-in account whose `public.profiles.role` is `super_admin` can use any of this. Every Function checks the access token **and** the role on every request (§5.2).

```text
[Browser: app or /console/]
  │ 1. sign in (email + password, or Continue with Google) ──▶ https://<ref>.supabase.co/auth/v1  (publishable key, PKCE)
  │    ◀── access token (JWT, ES256, ~15 min) + refresh token, kept and refreshed by supabase-js
  │
  │ 2. every /api/* call: same origin, header  Authorization: Bearer <access token>
  ▼
env guard ─▶ request guard ─▶ requireSuperAdmin(req, level[, { deployContext }])  ── every Function except agent-run (§5.2)
  ├─ env:     no Supabase secret / service_role key, ANTHROPIC_BASE_URL unset    ─▶ 500 misconfigured
  ├─ request: method, no x-job-mac, no token in the URL, Sec-Fetch-Site / Origin ─▶ 405 / 403 / 400 / 403
  ├─ approve only, before the token: production context, kill switch (local)     ─▶ 403
  ├─ token:   ES256 + kid, JWKS signature, exp, iss, aud, role, not anonymous,
  │           UUID sub, UUID session_id that isn't the nil UUID                  ─▶ 401
  ├─ role:    GET /rest/v1/profiles?select=role&id=eq.<sub> with the caller's token ─▶ 403 unless super_admin (503 if Supabase is down)
  └─ approve only: real session_id, sign-in ≤ 600 s (amr), aal2 if MFA,
                   GET /auth/v1/user, credits, diff hash, re-validation (§4)     ─▶ 401 / 503 / 409 / 422
        │
        ├─▶ GET  /api/agents ─▶ list
        ├─▶ POST /api/chat (stream, ≤ 60 s) ─▶ Claude
        ├─▶ POST /api/jobs (enqueue, MACed job identity) ─▶ /api/agent-run (background, ≤ 15 min, job MAC only)
        │                                                     ─▶ Claude + read-only repo tools (GITHUB_READ_TOKEN)
        │                                                     └─▶ Blobs: jobs/{id}, proposals/{id}
        ├─▶ GET  /api/jobs/{id} ─▶ progress
        └─▶ review diff ─▶ POST /api/proposals/{id}/approve ─▶ production context + kill switch + credits
                              ─▶ re-validate ─▶ GitHub Git Data API commit (GITHUB_TOKEN) ─▶ Netlify deploy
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

**Parsing in the console:** use a real YAML parser (e.g. `yaml` or `gray-matter`) server-side; never `eval`. Output `{ id: filename, name, description, model, modelId, effort, personality, color }`. The list reaches the browser **only through `GET /api/agents`**, behind the `super_admin` guard. It is never a static file under `dist/`, because static files on the Free plan are public to anyone ([D-004](decisions.md): no site password protection). Either:
- **Runtime (recommended):** `netlify.toml` → `[functions] included_files = [".claude/agents/*.md"]` and read them in `agents.mts`, **or**
- **Build time:** a build step writes `agents.json` to a path **bundled with the Function and outside `dist/`**, and `agents.mts` imports it.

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
- Pricing reminder: a long Opus job that reads 200K tokens of repo context costs ≈ $0.80 input before caching. The token budget in §5.5 matters.

### 3.1 Chat (streaming, synchronous function, ≤ 60 s)

```ts
// netlify/functions/chat.mts (sketch)
import Anthropic from "@anthropic-ai/sdk";
import type { Config } from "@netlify/functions";
import { requireSuperAdmin, loadAgent, loadTranscript, checkBudget, recordUsage } from "./_lib/index.ts";

const client = new Anthropic({ timeout: 55_000, maxRetries: 1 });

export default async (req: Request) => {
  const caller = await requireSuperAdmin(req, "standard"); // VerifiedCaller, or a ready JSON refusal (§5.2); Origin check too
  if (caller instanceof Response) return caller;            // 400 / 401 / 403 / 405 / 500 / 503, code-only body
  const { agentId, conversationId, text } = await req.json(); // validate: schema, size caps
  const agent = await loadAgent(agentId);                   // from the bundled definitions; 404 if unknown
  const messages = await loadTranscript(caller.userId, conversationId, text); // server-side history; 404 if not this user's
  await checkBudget(caller.userId);                         // 429 if the daily token budget is used up

  const stream = client.beta.messages.stream({
    model: agent.modelId,
    max_tokens: 8000,
    output_config: { effort: "low" },                       // chat: fast; jobs use "high"
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [
      { type: "text", text: CONSOLE_CONTRACT },             // shared rules (read-only in chat, how to request a job)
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
        await recordUsage(caller.userId, final.usage);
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
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"] },   // platform rule 1 of 2 (§5.5)
};
```

The token and role are checked **once, at stream start**. A stream lasts at most 60 s, so it can outlive a sign-out by at most that long; the next message is checked again.

**Built wire format** (contract `ChatStreamEvent` in `src/types/console.ts`; the sketch above predates it). Request `POST /api/chat {agentId, conversationId: string | null, text}` (1–8000 characters; `null` starts a conversation). Response `200 text/event-stream`, one frame per event, `event: <name>\ndata: <JSON>\n\n`:
- `delta {"text": "…"}`, zero or more;
- then exactly one of `done {"conversationId": "<uuid>", "stopReason": "end_turn" | "max_tokens" | "refusal" | "other"}` or `error {"error": "agent_busy" | "agent_failed"}` (Claude 429/529 → `agent_busy`; anything else, including the 50 s deadline → `agent_failed`, and the message is not saved);
- lines starting with `:` (`: ping` every 15 s) are keep-alive comments.
Refusals before the stream starts are ordinary JSON `{"error": code}` responses (§5.2). The transcript is stored **text-only** (no thinking blocks), so trimming old turns never edits a thinking block that the API would check. Chat uses `effort: "low"`, `max_tokens` 8000, the server-side refusal fallback, and the cached system prompt `[console contract, agent instructions + skills + knowledge notes (cache_control)]`.

The browser reads it with `fetch()` + `response.body.getReader()` (POST with a JSON body and the `Authorization` header; `EventSource` can do neither). Chat history lives **on the server** (Blobs, `conversations/{id}`, tied to the caller's user id, `sub`). The browser sends only `{conversationId, text}`, and the Function rebuilds the message list from the stored transcript, capped (e.g. the last 30 messages / 100 KB). OWASP: "Conversation history received from the client is untrusted input" (<https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html>). Working code: `knowledge/agent-console-engineer/examples/01-sse-chat-relay`. Chat **has no write tools**: to change code, the agent tells the user to "start a change job" (or the UI offers a button).

### 3.2 Change jobs (tool loop, background function, ≤ 15 min)

Proposing code means reading files, thinking and producing full new file contents, which often takes longer than 60 s with Opus at high effort. So it runs in a **background function**. A background run can outlive the access token, and Netlify retries a failed run after 1 min and again after 2 more (doc 03 §4), so the run **never uses the token**. It trusts a job identity that `/api/jobs` verified and MACed ([`architecture/auth.md`](architecture/auth.md) §8):

1. `POST /api/jobs {agentId, instruction}` (sync): `requireSuperAdmin(req, "standard")`; the job caps in §5.5 (Blobs counters); then it creates `jobs/{id}` in Blobs with `onlyIfNew` (`status: "queued"`, and a `JobIdentity` `{ jobId, userId, role: "super_admin", verifiedAt }` with `mac = HMAC-SHA256(JOB_HMAC_KEY, canonical JSON of those four fields)`). It then calls the background function `POST /api/agent-run` with **only the job id** (background payload limit 256 KB) and the MAC in a header, and returns `202 {jobId}`. The address is built from Netlify's read-only **`URL`** variable, never from the request's host (security review F-04; `URL`, `SITE_NAME` and `SITE_ID` are the only read-only variables Functions get at runtime: <https://docs.netlify.com/build/functions/environment-variables/>); https only, plain http only on localhost for `netlify dev`. Missing or malformed: no call, the job is `failed` (`agent_failed`). **`baseSha`** (current `main` HEAD) is read by `agent-run` at its first claim with `GITHUB_READ_TOKEN`, not by `jobs.mts`, so each GitHub token stays in exactly one Function (console rules §4). Built body: `{agentId, instruction, continueJobId?, revisesProposalId?}` (`JobRequest`); Continue resumes the saved messages of a `needs_continue` job on the same `baseSha`; revise starts a fresh job that sees the earlier proposal as data and produces a **new** proposal id (the old one stays `pending` until the lead rejects it).
2. `agent-run.mts` (`config.background = true`) does **not** call `requireSuperAdmin` and ignores any `Authorization` header. It recomputes the MAC from the stored record (`timingSafeEqual`), compares it with the header, and refuses if `now − verifiedAt > 300 s` (enough for Netlify's two retries). A refusal returns normally, without throwing, so Netlify doesn't retry it. Then it sets `status: "running"` with a **conditional write** (`onlyIfMatch` ETag), so retries never run a job twice. Then it runs a **manual tool-use loop** (manual, not the SDK tool runner, so every tool call goes through our checks). The repo tools use **`GITHUB_READ_TOKEN`** (a fine-grained PAT with Contents **Read** only), never the write token, so a prompt-injected job can't write to GitHub even through a bug:

| Tool | Does | Guard |
|---|---|---|
| `list_files(path_prefix)` | lists repo paths at `baseSha` (GitHub `GET /repos/{o}/{r}/git/trees/{sha}?recursive=1`, cached per job) | read-only |
| `read_file(path)` | file content at `baseSha` (`GET /repos/{o}/{r}/contents/{path}?ref={sha}`) | read-only; **deny-list** (`.env*`, anything secret-looking); size cap 200 KB; content wrapped as untrusted data |
| `propose_change({summary, files:[{path, action:"create"|"update"|"delete", content?}]})` | stores the proposal in Blobs | **allow-list** check (§5.4), size/count caps, secret scan, `strict: true` schema; **never commits** |

   Tool definitions use `strict: true` and `additionalProperties: false`. Requests use `client.beta.messages.stream(...)` + `.finalMessage()` (avoids HTTP timeouts with large `max_tokens`), `output_config: { effort: "high" }`, `max_tokens` ≈ 32K, and `eager_input_streaming: true` on `propose_change` (large inputs). **Validate every parsed tool input against the schema** before acting, and return failures as `tool_result` with `is_error: true`. Return all `tool_result` blocks of one turn in a single user message.
3. After each turn, append a progress event to Blobs (`jobs/{id}` → `events[]`: "read src/score/score.ts", "proposed 2 files"), check a **cancel flag**, and check the job's **token budget** and the wall-clock guard (≈ 10 min, [D-004](decisions.md)). If it's near the limit, save the conversation (`jobs/{id}/messages`) and stop with `status: "needs_continue"`. The lead clicks Continue, which is a **new** `POST /api/jobs` call (full guard, fresh `JobIdentity`); a run never re-invokes itself with an old MAC.
4. The UI polls `GET /api/jobs/{id}` every 2–3 s (strong-consistency read, `requireSuperAdmin(req, "standard")`), showing progress, then the proposal.

Because of the MAC window and the run cap, the identity behind a running job can be **up to about 15 minutes stale**: a `super_admin` who is demoted or signs out mid-job doesn't stop that job. That is accepted, because a job can only produce a proposal, and Approve re-checks everything (§4). A job MAC is **never** accepted as authority anywhere else: every route the browser calls refuses a request that carries an `x-job-mac` header (`403 job_mac_not_accepted`, §5.2), and Approve checks it again as its first step (§4).

If jobs regularly exceed one background run, evaluate **Netlify Async Workloads** (durable multi-step workloads with retries, listed in Netlify's docs) before building our own chaining. Anthropic **Managed Agents** (hosted agent loop and sandbox) is another option, but the brief requires the Claude API to be called from our Netlify Function with approval-gated commits, so we own the loop.

## 4. Proposal → review → Approve → commit → redeploy

**Proposal record** (`proposals/{id}`): `{ id, jobId, agent, summary, baseSha, files: [{path, action, content, oldSha}], diffHash, status: "pending"|"approving"|"approved"|"rejected"|"stale"|"committed"|"failed", createdAt, createdFor: userId, commitSha? }`.

**Review UI:** a unified diff per file (computed server-side against `baseSha`), the agent's summary, file count, a **"touches sensitive paths: none"** badge and the CI hint "Netlify will redeploy production". Buttons: **Approve & deploy**, **Reject**, **Ask agent to revise** (new job with feedback).

**`POST /api/proposals/{id}/approve`** (served by `proposals.mts`, platform rule 2 of 2, §5.5). Commits go **straight to `main`** ([D-003](decisions.md)). Only the lead approves, by clicking **Approve**; no tool, job or agent can reach this route. **The checks and their order are the security expert's** ([`console-rules.md`](security/console-rules.md) §1; contract order decided in review D6): cheap local refusals first, then Supabase, then Blobs. Each refusal answers with its code only and makes **no** GitHub call. In code:

1. Env guard, then the request guard (§5.2 steps 1–2.4; step 2.2 already refuses `x-job-mac`).
2. `requireSuperAdmin(req, "approve", { deployContext: context.deploy.context })` in `_lib/auth.ts` runs **#1–#3 first**. They are local (request, env, deploy context), so a refusal there makes **zero** Data API, Auth-server and GitHub calls (AUTH-APR-05/06). Only then does it read the bearer header (§5.2 step 2.5): a Deploy Preview request with **no token** gets `403 not_production`, not `401`.
3. It then calls `verifyAccessToken(token, "approve")` in `_lib/supabase-auth.ts`, which runs, in order: the local token verification (§5.2 step 3), the profile read (step 4), #4 `session_id`, #5 re-auth, #6 `aal2` and #7 `getUser`. #4 is also part of the step-3 verification, so a nil `session_id` is refused before the profile read.
4. Route logic in `proposals.mts`: #8 credits, #9 strong read, #10 diff hash, #11 re-validation, then the **claim** below.

| # | Check | Refusal |
|---|---|---|
| 1 | The request carries no `x-job-mac` header (a job MAC is never authority here) | `403 job_mac_not_accepted` |
| 2 | `context.deploy.context === "production"` ([D-003](decisions.md); Deploy Previews see the same env vars on Free, [D-004](decisions.md)) | `403 not_production` |
| 3 | `CONSOLE_COMMITS_ENABLED === "true"`, exactly (unset, `"TRUE"` or `"1"` all mean off) | `403 commits_disabled` |
| 4 | `session_id` is a UUID and **not the nil UUID** (`00000000-0000-0000-0000-000000000000`). Checked before any re-auth or Auth-server work, because the Auth server checks the session only when one is present | `401 invalid_token` |
| 5 | **Recent sign-in** from `amr` (§4.1) | `401 reauth_required` |
| 6 | `aal === "aal2"`, if the lead turns MFA on for `super_admin` (console rules §1.2) | `401 mfa_required` |
| 7 | **Auth server:** `getUser(jwt)` (`GET /auth/v1/user`) with the same token returns 200 and `id === sub` | 4xx: `401 invalid_token` (a signed-out session gives `session_not_found`). 429, 5xx or no answer: `503 auth_unavailable` |
| 8 | **Credit estimate ≥ 30** ([D-004](decisions.md)), from `GET /api/budget` (§4.2). **An unknown estimate counts as too low** (missing, `null` or not a number), so it fails closed. Between 30 and ~60 the console asks for a second confirmation first | `409 credit_budget_low` |
| 9 | Proposal **strong read** is `pending`. Keep the read's **ETag** for the claim; nothing is written yet | `409 not_pending` |
| 10 | **Diff-hash binding:** the request carries the `diffHash` the review screen showed; the server **recomputes** it from the stored proposal (never reads a stored hash back) and compares with `timingSafeEqual`. Hash recipe: console rules §1.3 | `409 proposal_changed` |
| 11 | **Re-validate** the stored files: allow-list, deny-list, path rules, sizes, content scan (§5.4). Never trust the proposal-time check or the browser. Defence in depth after the claim, before any write: `_lib/github.ts` refuses a path that is an existing folder or submodule in `main`'s tree, or sits under an existing file, and a truncated tree listing (fail closed); the proposal becomes `failed` | `422 proposal_invalid` |

**Claim (after #11).** An **ETag-conditional** write (`onlyIfMatch`) of `approving`, using the ETag from the #9 read, so nothing can change between the checks and the claim. A failed claim (`412`: another approve won, or the record changed) gives `409 not_pending`. That makes a double approve commit at most once.

**A refusal at #10 or #11 writes nothing to the proposal.** #10 and #11 are pure computations on the record #9 just read, so they need no claim. The proposal stays `pending`, and an audit entry records the refusal (user `sub`, `session_id`, proposal id, code; never a token). A stale review screen doesn't kill a valid proposal: the lead reloads it and approves again. `failed` is only for errors **after** the claim (GitHub errors); a moved `main` gives `stale` (commit step 1). Proposals are immutable: "Ask agent to revise" creates a new proposal id.

Then the commit:

1. **Staleness:** get `main` HEAD. If it moved past `baseSha` and any proposed path changed since `baseSha` (compare commits), mark `stale` and ask the agent to rebase (new job). If unrelated paths changed, commit on top of the new HEAD.
2. Commit **atomically with the Git Data API** (several files in one commit), with **`GITHUB_TOKEN`** (the only write token, [D-005](decisions.md)):
   - `GET /repos/{o}/{r}/git/ref/heads/main` → head SHA → `GET …/git/commits/{sha}` → base tree
   - `POST …/git/trees` with `base_tree` and entries `{path, mode: "100644", type: "blob", content}` (or `sha: null` to delete)
   - `POST …/git/commits` with `message`, `tree` and `parents: [head]`
   - `PATCH …/git/refs/heads/main` with `{sha: newCommit, force: false}` → a fast-forward only; if it fails, someone pushed in between: retry from step 1 once, else mark `stale`.
   - For a single-file change, `PUT /repos/{o}/{r}/contents/{path}` (`message`, base64 `content`, `sha` of the replaced blob, `branch`) also works. GitHub warns not to run create/update and delete **in parallel** (conflicts), so keep calls **serial**.
3. Commit message: `agent(<name>): <summary>\n\nProposal: <id>\nApproved-via: Beach Day Agent Console`. No `[skip ci]`.
4. Store `commitSha`, set `committed`, and write an audit entry: the approver's `sub` and `session_id`, proposal id, diff hash, sign-in method and time from `amr`, and commit SHA (console rules §1, §7). Never a token. Netlify's continuous deployment builds the commit.
5. **Deploy status:** the build writes `dist/version.json` with `COMMIT_REF`; the console polls `/version.json` until it equals `commitSha`, then shows "Live ✅" (no Netlify API token needed). Offer **Revert** (same flow, a proposal that restores the previous content, also needing approval) and point to Netlify's instant rollback. *Build status:* Revert is **not built** in wave 1; until it is, the lead uses Netlify's instant rollback, or a change job whose instruction is "revert commit <sha>".

`GET /api/proposals/{id}` and `POST /api/proposals/{id}/reject` use the `standard` guard and need `super_admin` too.

### 4.2 Credit estimate (check #8): source and formula (decided 2026-12-15, build wave 1)

Netlify offers no credit API we can call without another secret, so the estimate is a **baseline plus a ledger**, both in Blobs (`_lib/credits.ts`):
- **Baseline:** the lead reads "credits used" on Netlify's usage page and enters it in the console: `POST /api/budget {creditsUsed: 0–300}` (**`approve`-level guard**: production, kill switch, a sign-in within 600 s and `getUser()`, because the baseline feeds check #8; Juno's review 2026-12-15; `super_admin`, audited). `GET` stays `standard`. It takes effect at once. An env var was rejected: a changed Netlify env var reaches Functions only after a new deploy, which itself costs 15 credits.
- **Ledger:** the console records what it spends after the baseline: **15 per approved commit** (one production deploy) and **2 per change-job run** (≈ 1.7 credits per 10-minute background run).
- `estimate = 300 − creditsUsed − 15 × deploys since − 2 × jobs since`, with `deploys since = max(console commits in the ledger, all commits on main since the baseline)`.
- **Git pushes count too (security review F-02, 2026-12-16):** at check #8 Approve reads `GET /repos/{o}/{r}/commits?sha=main&since=<baseline.setAt>&per_page=100` with the token it already holds. Every console commit is also on main, so the max never counts one twice; counting commits rather than pushes, and docs-only commits, over-counts (the safe error). If that read fails the estimate is **unknown** and Approve refuses. `GET /api/budget` holds no GitHub token (SEC-04), so it shows the ledger-only figure; Approve may refuse below it.
- **Unknown** when there is no baseline, or it is older than **7 days** or dated in the future, or the main read fails: Approve answers `409 credit_budget_low` until the lead enters a fresh number, which always unblocks it. The expiry stays because other compute is still unseen.
- `GET /api/budget` → `{monthlyCredits, baseline: {creditsUsed, setAt} | null, baselineExpiresAt, commitsSince, jobsSince, estimateLeft: number | null, state: "ok" | "confirm" | "refuse" | "unknown", minCredits: 30, confirmBelow: 60}`. The Approve screen shows it and asks for a second confirmation when `state` is `confirm`.

### 4.1 Re-auth at Approve (decided by the security expert)

Rule source: [`console-rules.md`](security/console-rules.md) §1.1. Check #5 above passes only if:
- the latest `amr[].timestamp` whose `method` is `password`, `oauth`, `totp`, `mfa/phone`, `mfa/webauthn` or `passkey` is **at most `REAUTH_WINDOW_S = 600` seconds old**, and no more than `SKEW_S = 30` s in the future;
- refresh, recovery link and email codes **never count**: `token_refresh`, `recovery`, `otp`, `magiclink`, `email/signup`, `invite`, `email_change`, `anonymous`, `mfa/recovery_code`. A legacy string-only `amr` without timestamps doesn't count either.

Why `amr` and not `iat`: `iat` changes at every refresh, while the `amr` timestamps are written only by a sign-in or an MFA verification. A stolen refresh token can mint fresh access tokens, but never one that passes this check.

**Not `reauthenticate()`.** Supabase documents it for password changes, treats a session from "the last 24 hours" as recent, and emails a nonce, so Approve would depend on SMTP ([`architecture/auth.md`](architecture/auth.md) §6).

The constants `REAUTH_WINDOW_S`, `REAUTH_METHODS` and `SKEW_S` live in one place: exported from `netlify/functions/_lib/supabase-auth.ts` (supabase-auth-engineer) in the build; today in `knowledge/security-expert/examples/01-approve-gate/approve-gate.ts`. Changing them is a security change (Ward reviews). On `401 reauth_required` the console opens Wren's "Confirm it's you" dialog (`docs/design/ux/auth-flows.md` §4.7). Signing in again creates a new session that passes; with MFA, a TOTP step-up in the current session also passes. The proposal stays stored, and the console retries the same proposal with the same `diffHash`. Tests: AUTH-APR-03 and AUTH-APR-04 (doc 05).

## 5. Security design

### 5.1 Threat model (what we defend against)

The full threat model, with test ids, is the security expert's ([`security/threat-model.md`](security/threat-model.md)). The rows below are the console's share of it.

| Threat | Mitigation |
|---|---|
| Stranger, or a signed-up `user`, finds `/console/` and burns the Claude budget or pushes code | Every Function verifies the access token **and** reads the role from `public.profiles` on **every** request (§5.2), not just the page; only `super_admin` passes. The role is never read from the token, `user_metadata` or the browser. The Agents page shows nothing until `/api/agents` succeeds. Supabase's Auth rate limits on sign-in; the 2 Netlify rules and Blobs counters (§5.5); the daily token budget |
| Forged or confused tokens (`alg: none`, HS256 with the public key, another project's token, the legacy `anon` / `service_role` JWT) | The guard rejects any header that isn't `alg: ES256` with a `kid` **before** any crypto or network call, then checks `iss`, `aud`, `role`, `exp` and `is_anonymous` explicitly. `getClaims()` alone isn't enough: it doesn't check `iss`, `aud` or `role`, and for HS256 it calls the Auth server, whose per-IP limit forged tokens could use up (auth.md §5). Tested in `knowledge/supabase-auth-engineer/examples/02-function-guard-jwt` |
| Token replay after sign-out | Access tokens can't be revoked before `exp`, so the JWT expiry is set to 15 min (console rules §1.4). Approve also asks the Auth server and requires a recent sign-in (§4). A stolen token still works on the `standard` routes until it expires, which can at most start a job or a chat |
| API key, GitHub token or a Supabase secret key leaks to the browser or the repo | Keys only in Netlify env vars (on Free they're visible to builds too, [D-004](decisions.md)); **our own post-build secret scan** fails builds whose `dist/` contains them, `sb_secret_` values or a `service_role` JWT; CSP `connect-src` excludes Anthropic/GitHub; errors never echo upstream bodies; tokens never logged. A Supabase secret or `service_role` key is never set: every Function fails closed (`500 misconfigured`) if one is (§5.2) |
| Token theft by script on our origin (XSS, or a malicious approved change to `src/**` or `index.html`) | supabase-js keeps the session in `localStorage`, which any script on our origin can read. That is new: the old session cookie was `HttpOnly`. Controls: strict CSP (`script-src 'self'`, no third-party scripts, narrow `connect-src`), `textContent`-only rendering of model and API text, the allow-list denies `console/**`, `src/console/**`, `src/auth/**` and `src/pwa/**` (§5.4), the content rule that refuses the Supabase session key outside `src/auth/**`, and red-flag badges on storage access, navigation and new hosts (§5.4). Re-auth at Approve (§4.1) stops a stolen token from approving later, but not script running in the lead's browser at the moment of approval. The security expert rates this **High (TH-11)** and recommends serving the console from **its own origin**; that is an architecture change and still an **open lead decision, L3** ([`architecture/auth.md`](architecture/auth.md) §15; [`console-rules.md`](security/console-rules.md) §10). Accepting D-007 did not accept this risk: it counts as accepted only if the lead records that choice under L3 |
| **Prompt injection** (in repo files, user text or tool output) makes an agent write malicious code (e.g. exfiltrate data, edit a Function to dump env vars) | The model **can't commit**; the job's read tools use a **read-only** token; the **path allow-list** forbids server, config, auth and console paths (§5.4); the human reviews the full diff; server-side re-validation and the diff-hash binding at approve time |
| Compromised or over-broad GitHub token | **Fine-grained PATs**: the write token (`GITHUB_TOKEN`) only in the approve path, the read token (`GITHUB_READ_TOKEN`) for jobs; only this repo, Contents only, short expiry; optional push ruleset restricting paths |
| CSRF (another site makes the signed-in browser call `/api/*`) | The access token travels in the `Authorization` header, which the browser never adds by itself, so a forged cross-site request arrives without it and gets `401`. A cross-origin `fetch` that sets the header needs a CORS preflight ("A CORS non-wildcard request-header name is … `Authorization`", and the header isn't CORS-safelisted, Fetch standard), and `/api/*` never sends CORS headers. Defence in depth stays: on POST, `Sec-Fetch-Site: same-origin`, or `Origin` equal to the site origin when that header is missing, else `403` (§5.2, before the token check). Credentials in a cookie, the query or the body are never accepted. The old `X-Console: 1` header is no longer needed |
| Double commits / races | ETag-conditional writes in Blobs (strong consistency), fast-forward-only ref update |
| Agent approves its own work | Approve exists only as a signed-in **UI action** by a `super_admin`; no tool or job can call it; every browser route rejects an `x-job-mac` header, and Approve needs a sign-in within the last 600 s (§4.1) |
| Approve from a Deploy Preview, or while commits are switched off | `context.deploy.context === "production"` and `CONSOLE_COMMITS_ENABLED === "true"`, checked before any GitHub call ([D-003](decisions.md)) |
| Supabase paused or down | Fail closed: the guard answers `503 auth_unavailable`, and there is no fallback password. The console shows "Sign-in unavailable" and nothing else. The public forecast app doesn't depend on Supabase (auth.md §12) |

### 5.2 Sign-in and roles

> **Accepted ([D-007](decisions.md#d-007-supabase-auth-replaces-the-console-password-gate), 2026-12-14).** This is the design; it supersedes the password gate in §5.2.1. The lead's open questions in D-007 (MFA for `super_admin`, a separate console origin, sign-up on or off) are still open, and commits stay off until the security expert's release gate passes (§7 step 9).

**Why not Netlify's own site protection.** We're on the **Netlify Free plan** ([D-004](decisions.md)), so the built-in options don't apply. Netlify's built-in **Password Protection** (shared password / team login) is a Pro/Enterprise feature; on Credit-based Free/Personal/Pro plans the UI replaces it with **Project visibility** (private = Netlify team login). It protects pages, but we **still need our own check in every Function**, because Functions must reject unauthenticated calls themselves. And the beach app is public, so site-wide protection isn't an option anyway. That reasoning hasn't changed; what changes is who signs people in.

**Sign-in happens at Supabase, in the browser.** The browser client in `src/auth/**` (supabase-auth-engineer) uses only `VITE_SUPABASE_URL` and the publishable key (`sb_publishable_…`), with `flowType: 'pkce'` set explicitly (supabase-js defaults to the implicit flow). Email and password, Continue with Google, sign-up, forgot password and sign-out are all Supabase calls; no Function takes part. The Redirect URLs allow-list is exactly `https://<prod>/auth/callback` and `https://<prod>/auth/confirm`, and the Site URL is the production origin. No wildcard of any kind and no Deploy Preview entry. Localhost appears only in a **separate development Supabase project**, never in the production project's list ([`console-rules.md`](security/console-rules.md) §9, auth.md §7). Our service worker never handles requests to `*.supabase.co`, `/api/*` or `/auth/*` URLs carrying a code (Pip, `knowledge/mobile-pwa-expert/docs/auth-in-installed-pwas.md` §5). Details: [`architecture/auth.md`](architecture/auth.md) §7.

**The console uses the same session.** `/console/` loads the shared `src/auth` client. Before each `/api/*` call it takes the current access token from supabase-js (which refreshes it on its own) and sends it as `Authorization: Bearer <token>`. Reading the session in the browser is fine for **attaching** the token. Only the server decides.

**The guard on every Function.** `netlify/functions/_lib/auth.ts` (Otto, reviewed by Ward) exports one function with two overloads (auth.md §2): `requireSuperAdmin(req, "standard")` and `requireSuperAdmin(req, "approve", { deployContext })`, where the third argument is the required `ApproveGuardOptions` (the Function passes `context.deploy.context`). Both return `Promise<VerifiedCaller | Response>`: the caller on success, otherwise a ready JSON refusal. It is built on `verifyAccessToken(token, level): Promise<AuthResult>` in `_lib/supabase-auth.ts` (supabase-auth-engineer, reviewed by Ward). At `approve` it runs §4 checks #1–#3 itself (their codes are the contract's `GateFailureCode`: `job_mac_not_accepted`, `not_production`, `commits_disabled`) **before** it reads the bearer header or calls `verifyAccessToken(token, "approve")` (review D6, §4). Contract types: `AuthResult`, `AuthFailureCode`, `GateFailureCode`, `ApproveGuardOptions`, `VerifiedCaller`, `GuardLevel` (auth.md §2). The order is the security expert's ([`console-rules.md`](security/console-rules.md) §2): **env guard → request guard → token → role → route logic**. The first failing step answers, and nothing after it runs:
1. **Env guard:** fail closed with `500 misconfigured` on **every** env-guard failure (review D2), **even when the variable is empty**: a name matching `(^|_)SERVICE_(ROLE|KEY)` or `^(VITE_|NEXT_PUBLIC_)?SUPABASE_.*(SECRET|JWT|SERVICE)` (case-insensitive; covers `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_KEY`, `SUPABASE_JWT_SECRET`), a value that **contains** `sb_secret_` or is a JWT whose payload says `service_role`, or a missing or wrong public pair (the publishable key must start `sb_publishable_`). The canonical rule is console rules §6 (review F-03), with one implementation in `_lib/supabase-auth.ts`. The body never says which check failed; the log records the variable **names** only, never values (AUTH-ENV-07). Claude-calling Functions also refuse a set `ANTHROPIC_BASE_URL` ([D-006](decisions.md)), with the same `500 misconfigured`.
2. **Request guard** (local only, no network call; `knowledge/security-expert/examples/02-request-guard-csrf-origin`):
   1. `OPTIONS` or a method the route doesn't serve: `405 method_not_allowed`, with no `Access-Control-Allow-*` header (no CORS anywhere on `/api/*`).
   2. An `x-job-mac` header on any route the browser calls (every route except `agent-run`): `403 job_mac_not_accepted`. A job MAC is authority only inside `agent-run` (§3.2). Confirmed by the security expert (review D3): no route accepts mixed authority, and Approve keeps check #1 as a second line.
   3. A credential in the URL (`access_token`, `refresh_token`, `token`, `jwt`, `apikey`, `code` or `token_hash` query parameter): `400 credentials_in_url`.
   4. **CSRF defence in depth** on POST: `Sec-Fetch-Site` must be `same-origin`; if that header is missing, `Origin` must equal the site origin. Otherwise `403 cross_site`.
   5. Exactly one `Authorization: Bearer <JWT>` header, else `401 no_token` with `WWW-Authenticate: Bearer`. Credentials come only from this header, never a cookie, the query or the body; `/api/*` sets no cookies. **Exception, Approve only** (review D6): the request guard hands a missing token on, and `requireSuperAdmin` answers `401 no_token` only after §4 checks #1–#3, so a Deploy Preview with no token gets `403 not_production` first.
3. **Token:** the header must say `alg: "ES256"` with a `kid`, else `401` with no key lookup or network call. Then the signature against the project JWKS (cached ≤ 10 min), `exp`, `iss === "https://<ref>.supabase.co/auth/v1"`, `aud` includes `authenticated` (string or array), `role === "authenticated"`, `is_anonymous !== true`, a UUID `sub`, and a UUID `session_id` that **isn't the nil UUID** (`00000000-0000-0000-0000-000000000000`). Any failure: `401 invalid_token`. `getClaims()` alone is not acceptable (§5.1).
4. **Role:** read `public.profiles.role` through the Data API **with the caller's own token** and the publishable key (RLS: own row only). Exactly one row with `super_admin`, else `403 not_super_admin`, body `{"error":"not_super_admin"}`. A zero-row or two-row answer gets the same code; there is no separate `no_profile` (review D1). JWKS, Data API or Auth server unreachable or answering 5xx: `503 auth_unavailable`. A warm instance may cache "this `sub` is **not** `super_admin`" for ≤ 60 s; it never caches an allow, so a demotion takes effect on the next request (console rules §2).
5. **Approve route only:** the checks in §4, in that order. #1–#3 (job MAC, production, kill switch) run in `requireSuperAdmin` before step 2.5 and step 3; #4–#7 run inside `verifyAccessToken(token, "approve")` after the role read; #8–#11 and the claim are route logic (§4, review D6).

**Order confirmed for Tess (doc 05 AUTH-API-19).** Yes: env guard, then Origin, then token. A state-changing request with a wrong or missing `Origin` and **no** token gets `403`, because step 2.4 runs before step 2.5. Checked on 2026-12-14 against the security expert's request-guard example (a scratch test of six cases, all passing). Three precisions for the test:
- **`Sec-Fetch-Site` wins when present.** A request with `Sec-Fetch-Site: same-origin` is not Origin-checked, so AUTH-API-19 must send **no** `Sec-Fetch-Site` header (Node's `Request` adds none). Add cases with `Sec-Fetch-Site: cross-site` and `same-site`, which get `403` whatever the `Origin`. Pages can't forge it: names starting `Sec-` are forbidden request headers in the [Fetch standard](https://fetch.spec.whatwg.org/#forbidden-request-header).
- Earlier steps answer first: a misconfigured environment gives `500`, an `x-job-mac` header `403 job_mac_not_accepted`, a token in the URL `400`, each before the Origin check.
- `GET` routes are not Origin-checked, so a `GET` with a bad `Origin` and no token gets `401`.

**Failure codes** (JSON body `{"error": "<code>"}` only, `Cache-Control: no-store`, no upstream detail): `400 credentials_in_url` · `401 no_token`, `invalid_token`, `reauth_required`, `mfa_required` · `403 cross_site`, `job_mac_not_accepted`, `not_super_admin`, `not_production`, `commits_disabled` · `405 method_not_allowed` · `409 credit_budget_low`, `not_pending`, `proposal_changed` · `422 proposal_invalid` · `500 misconfigured` · `503 auth_unavailable`, plus the **route codes** confirmed in [console rules §2.1](security/console-rules.md) (2026-12-15): `400 invalid_request` (body not JSON, fails the schema or a size cap; only after the guard, never echoing the input) · `404 not_found` (unknown agent, job, proposal or conversation, **or one that isn't the caller's**: one code, so ids can't be probed) · `429 rate_limited` (an app-level Blobs counter; Netlify's own two rules answer 429 without our body, which the console treats the same) · `429 budget_exhausted` (`AGENT_DAILY_TOKEN_BUDGET`, checked before any Claude call; not the credit budget) · `409 proposal_stale` (after the claim, a proposed path changed on `main` since `baseSha`; the proposal becomes `stale`, nothing is written to `main`) · `502 commit_failed` (after the claim GitHub refused or failed; the proposal becomes `failed`, but only after `main` was re-read for a commit carrying `Proposal: <id>`, which means `committed`). The full list with statuses is `API_ERROR_STATUS` in `src/types/console.ts`. **Bodies carry only these codes, the contract's `AuthFailureCode`s and `GateFailureCode`s** (auth.md §2), never prose, internal sub-codes or the name of a variable (review D2). Finer reasons go to the log only. The console maps each code to Wren's copy.

**Route table.** One owner for the checks: this table. Tess's 401/403 matrix (doc 05) runs against every row. Every row except `agent-run` refuses an `x-job-mac` header (step 2.2).

| Route | Function | Guard | Role | Extra checks |
|---|---|---|---|---|
| `GET /api/agents` | `agents.mts` | `standard` | `super_admin` | The Agents page renders **nothing** from the console until this returns 200 |
| `POST /api/chat` | `chat.mts` | `standard`, once at stream start | `super_admin` | Origin; no job MAC; daily token budget; transcript owned by the caller; platform rule 1 |
| `POST /api/jobs` | `jobs.mts` | `standard` | `super_admin` | Origin; no job MAC; job caps (§5.5); writes the MACed `JobIdentity` (§3.2) |
| `GET /api/jobs[?agentId=]` | `jobs.mts` | `standard` | `super_admin` | the caller's 20 most recent jobs (`JobStatus[]`), newest first; Blobs counter 60/min |
| `GET /api/jobs/{id}` | `jobs.mts` | `standard` | `super_admin` | Blobs counter 60/min |
| `GET /api/budget`, `POST /api/budget {creditsUsed}` | `budget.mts` | GET `standard`, POST `approve` | `super_admin` | Origin on POST; credit estimate (§4.2); Blobs counter 30/min; POST audited |
| `POST /api/agent-run` (background) | `agent-run-background.mts` | **job MAC only**, never a bearer token | (`super_admin` at enqueue) | MAC valid and `verifiedAt` ≤ 300 s old; ETag claim; read-only GitHub token |
| `GET /api/proposals/{id}` | `proposals.mts` | `standard` | `super_admin` | Platform rule 2 |
| `POST /api/proposals/{id}/reject` | `proposals.mts` | `standard` | `super_admin` | Origin; no job MAC; platform rule 2 |
| `POST /api/proposals/{id}/approve` | `proposals.mts` | **`approve`** | `super_admin` | Origin; then §4 checks #1–#11 in order: no job MAC, production context, `CONSOLE_COMMITS_ENABLED` (these three before the token is read), real `session_id`, sign-in ≤ 600 s (§4.1), `aal2` if MFA, Auth server, credits (unknown = too low), strong read `pending` (keep the ETag), diff hash, re-validation; **then** the ETag claim to `approving` with the #9 ETag (412 → `409 not_pending`). A refusal at #10/#11 leaves the proposal `pending`; platform rule 2 |

**Console states** (copy and focus order: Wren, `docs/design/ux/auth-flows.md` §4.7–4.9). The page shell is static and public; what it shows depends only on what the server says:

| Server says | Console shows |
|---|---|
| No session in the browser, or `401` after supabase-js tried a refresh | The sign-in view inline |
| `403 not_super_admin` | "Not authorised" only. No agent list, no role, no hint of what's behind it. If the role is removed while the page is open, the next call returns 403 and this screen replaces the console |
| `503 auth_unavailable`, or offline | "Sign-in isn't available right now" (or the offline message) only |
| `401 reauth_required` (Approve) | The "Confirm it's you" dialog; the proposal stays stored on the server |
| `401 mfa_required` (Approve, only if the lead turns MFA on) | A step-up prompt for the authenticator (TOTP) code in the current session, which raises the session to `aal2` (console rules §1.1–1.2); the proposal stays stored, and the console retries the same proposal with the same `diffHash`. Copy and focus order: **not designed yet** (Wren) |
| `200` from `/api/agents` | The console |

**Sign-out.** "Log out" calls `signOut({ scope: 'local' })` and "Log out everywhere" `signOut({ scope: 'global' })`; always pass the scope, because the default is `global`. Neither revokes an issued access token, which stays valid until `exp` (auth.md §6). There is nothing to delete on our side: no `sessions` store in Blobs.

**Who becomes `super_admin`.** Only the lead, once, by SQL in the Supabase dashboard (auth.md §14). No Function, agent or console screen can change a role: there is no write policy or grant on `profiles`, and no Supabase secret key exists.

#### 5.2.1 Superseded: the password gate (superseded by D-007, accepted 2026-12-14)

Kept for history and for rollback until the Supabase build passes its smoke test. **Don't build it.**
- `POST /api/session {password}` → compare against `CONSOLE_PASSWORD_HASH` (scrypt via `node:crypto` `scryptSync` + `timingSafeEqual`; salt stored with the hash) → a random session id in Blobs (`sessions/{id}`, 8–12 h) → cookie `bd_session=<id>.<HMAC(SESSION_SECRET)>; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=43200`.
- Login throttling: a Netlify `rateLimit` rule on `/api/session` (5 / 60 s per IP) plus a Blobs lockout (15 min after 10 failures), because Netlify's enforcement can lag up to 10 s.
- Logout deletes the Blobs session. Paste and password managers allowed (WCAG 2.2 SC 3.3.8).
- With D-007, `/api/session`, `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`, the `sessions` store and the lockout all go away. Its rate-limit rule is reassigned (§5.5).

### 5.3 GitHub tokens: fine-grained PATs, one repo

**Decision [D-005](decisions.md): use a fine-grained personal access token** (not a GitHub App). D-007 (accepted 2026-12-14) adds a second, read-only one for jobs; D-005 itself is unchanged (D-007 consequences).

Create at GitHub → Settings → Developer settings → **Fine-grained tokens**:
- **Resource owner:** the account that owns `BeachDay`. **Repository access: "Only select repositories" → `BeachDay`** (GitHub: "choose the minimal repository access that meets your needs").
- **Permissions:** Repository → **Contents: Read and write** for `GITHUB_TOKEN` (needed for "create or update file contents", trees, commits and refs), **Contents: Read** for `GITHUB_READ_TOKEN`. **Metadata: Read** is added automatically. Nothing else, and in particular **not Workflows**: GitHub requires the Workflows permission to modify `.github/workflows`, so leaving it off is a second barrier against CI tampering.
- **Where each is used:** `GITHUB_TOKEN` only in the approve path (§4, commit step 2). `GITHUB_READ_TOKEN` only in `agent-run`'s read tools (§3.2). The rules are in the security expert's console rules.
- **Expiration:** set one (90 days; GitHub "highly recommends" an expiration; the maximum is 366 days or none). Add a calendar reminder to rotate; the console shows a banner when GitHub returns 401.
- Limits: fine-grained PATs are tied to the user and **can't contribute to repos where the user is only an outside collaborator**, so the owner should create them. GitHub recommends **GitHub Apps** for long-lived integrations; that's the upgrade path if D-005 is revisited.
- Rate limits: 5,000 requests/hour for a PAT; **secondary limits**: ≤ 100 concurrent requests, ≤ 80 content-creating requests/minute and ≤ 500/hour; GitHub asks for **serial** mutating requests with ~1 s between them, and honouring `retry-after` (else wait ≥ 1 min, exponential backoff).
- Optional defence in depth: a **push ruleset** on `main` with "Restrict file paths" (fnmatch, e.g. `netlify/functions/**`, `.github/**`), with bypass for the repo admin only. Check that rulesets with push rules are available for this repo's plan before relying on it.

### 5.4 Allow-list of paths agents may change

Enforced in `netlify/functions/_lib/allowlist.ts` (`validateProposalFiles`), at **proposal time and again at approve time** (§4 check #11). Deny wins over allow. **The code is the authority** for the exact list (tested in `tests/unit/security/allowlist.test.ts`); the security expert's rules are in [`console-rules.md`](security/console-rules.md) §3. This copy matches both as of 2026-12-15 (build wave 1):

```ts
export const ALLOW = [
  "src/**", "public/**", "index.html",          // app code & assets
  "tests/**", "docs/**", "README.md",
];
export const DENY = [                           // deny wins over allow; matched case-insensitively
  // server, build and config
  "netlify/**", "netlify.toml", "public/_headers", "public/_redirects",
  ".claude/**", ".github/**", "package.json", "package-lock.json", "pnpm-lock.yaml",
  "vite.config.*", "tsconfig*.json", "**/.env*", "**/*.pem", "**/*.key", "public/sw.js",
  // the console can't rewrite its own diff view or Approve button
  "console/**", "src/console/**",
  // install and update code persists on phones
  "src/pwa/**",
  // sign-in code and pages, migrations, RLS (D-007), and the guard's contract
  "src/auth/**", "auth/**", "public/auth/**", "supabase/**", "src/types/auth.ts",
  // the rules and the tests that enforce them
  "docs/decisions.md", "docs/security/**", "tests/security/**",
  // added in build wave 1 (2026-12-15): config files at any depth, build scripts
  "**/netlify.toml", "**/_headers", "**/_redirects", "**/package.json", "**/package-lock.json", "**/pnpm-lock.yaml",
  "**/yarn.lock", "**/.npmrc", "**/.nvmrc", "**/vite.config.*", "**/vitest.config.*", "**/vitest.workspace.*",
  "**/playwright.config.*", "**/postcss.config.*", "**/tsconfig*.json", "scripts/**",
  // git and editor metadata
  "**/.git", "**/.git/**", "**/.gitattributes", "**/.gitmodules", "**/.vscode/**", "**/.idea/**", "**/.husky/**", "**/.devcontainer/**",
  // more key material
  "**/*.p12", "**/*.pfx", "**/id_rsa*", "**/id_ed25519*", "**/.netrc",
  // install metadata, and files that would shadow the console, /auth/, /api/ or app links
  "public/manifest.webmanifest",
  "public/console/**", "public/console.*", "public/auth.*", "public/api/**", "public/.well-known/**",
  // the Functions' compile-time contract and the tests that hold these rules
  "src/types/console.ts", "tests/unit/security/**", "tests/auth/**",
];
```

The root entries (`package.json`, `netlify.toml`, …) are kept here for readability; the code folds them into the `**/` patterns, which also match at the root. DENY is matched **case-insensitively** (so `Src/Auth/x.ts` or `.GIT/config` can't slip through on a case-insensitive checkout); ALLOW stays case-sensitive.

**Path rules.** Reject absolute paths, `..` and `.` segments, backslashes, NUL, drive letters, non-normalised paths and paths over 200 characters; at most 10 files per proposal and 200 KB per file; no binary or non-UTF-8 content. The action is `create`, `update` or `delete` only.
- A path may contain only ASCII letters, digits, `.`, `_`, `-` and `/` (no `%`-encoding, spaces, Unicode look-alikes, invisible characters, `:` or `~`). No segment may end in `.` or be a Windows device name (`con`, `nul`, …).
- No path twice in one proposal (ignoring case), and no path that is a directory of another.
- A file object has only `path`, `action`, `content` and (stored proposals) `oldContent`; anything else (`mode`, `sha`, …) is rejected. The commit writes tree entries with mode `100644` only (no symlinks, submodules or executables).

**Content rejected:**
- `sk-ant-`, `github_pat_`, `gh[pousr]_`, private keys (`BEGIN … PRIVATE KEY`), `sb_secret_`, and any JWT whose payload says `"role":"service_role"`.
- `process.env` and `Netlify.env` in all browser code (`src/**`, `public/**`, `index.html`).
- **The Supabase session storage key** (`sb-<ref>-auth-token`, and its `…-code-verifier`) anywhere outside `src/auth/**`; in code files (not `.md`/`.txt`) any `auth-token` or `code-verifier` fragment, so the key can't be assembled from pieces. Only the sign-in client may name where the lead's tokens live.
- NUL and other control characters (except tab, LF, CR, FF), lone surrogates, and **Trojan Source** bidi controls and invisible characters (U+202A–202E, U+2066–2069, U+200B, U+2060, U+FEFF after the start, Hangul fillers): they make the diff the lead reviews differ from the code that runs (CVE-2021-42574).

**Red flags (shown, not blocking; `RedFlagKind`):** `storage` (storage, cookies, Cache API, `navigator.storage`), `supabase` (the word, `getSession()`, token fields, imports from an `/auth/` module), `navigation` (navigation, `sendBeacon`, `postMessage`, meta refresh, forms), `dynamic_code` (`eval`/`new Function`, HTML sinks, non-literal `import()`, `javascript:`, obfuscation helpers), `new_script` (new `<script>`, frames, objects, workers, `serviceWorker.register`, `modulepreload`) and `external_host` (absolute URLs to hosts other than Open-Meteo, `weather.gov` and `www.w3.org`, including protocol-relative and userinfo forms). `new_script` and `external_host` count only what the old file didn't have: the console passes `oldContent` when it stores the proposal and at Approve, and stores the flags computed that way. Flags are computed for every created or updated file except `.md` and `.txt`. The review screen shows a "touches sensitive APIs" badge, and the Approve confirmation names each flag. Why: the lead's tokens live in `localStorage` on the same origin as every allowed file (console rules §10).

A runnable regex copy of these rules, with tests: `knowledge/agent-console-engineer/examples/02-tool-loop-propose-change`. The full glob matcher and scans: `knowledge/security-expert/examples/03-path-allowlist-and-secret-scan`.

Rationale: anything that runs **server-side or at build time** (Functions, `netlify.toml`, `package.json` scripts and dependencies, Vite config) could read secrets or change security headers, so **humans change those through normal git**, never through the console. `public/sw.js` is denied because a malicious service worker persists on users' phones. Changes to agent definitions (`.claude/**`) also go through git, so an agent can't rewrite its own instructions.

What's new, and why:
- **`console/**`, `src/console/**`:** the console must not be able to rewrite its own UI, for example to hide a file from the diff or to auto-click Approve. `console/index.html` was on the old ALLOW list; it is now denied.
- **`src/auth/**`, `supabase/**`:** the sign-in client, the migrations and RLS policies decide who is `super_admin`. They change only through git, with the supabase-auth-engineer and Ward.
- **`src/pwa/**`:** registers and updates the service worker, which persists on phones, like `public/sw.js`.
- **`docs/decisions.md`, `docs/security/**`:** an agent must not be able to rewrite the rules it is judged by.
- **`src/types/auth.ts`:** denied (security expert's decision). Functions import only types from `src/**`, so a change there can't alter runtime behaviour, but it could loosen the compile-time checks on the guard.
- **`auth/**`, `public/auth/**`:** anything the build would serve under `/auth/` runs on our origin and receives `?code=` or `token_hash` (review D5). The landing's HTML is the Vite entry **`auth/index.html`** (repo root, like `console/index.html`), with its logic in `src/auth/**`; today nothing lives in `public/auth/`. Root `auth/` isn't on ALLOW either, but the explicit deny keeps a future ALLOW change from opening it.
- **`tests/security/**`:** an agent mustn't be able to weaken the tests that hold these rules.
- **Build wave 1 additions** (config at any depth, `scripts/**`, git/editor metadata, `public/manifest.webmanifest`, the `public/console*`, `public/auth.*`, `public/api/**` and `public/.well-known/**` shadows, `src/types/console.ts`, `tests/unit/security/**`, `tests/auth/**`): the reasons are in console rules §3 "Additions in build wave 1".
- **`tests/**` stays allowed only while the Netlify build runs no tests.** If the build ever runs tests, `tests/**` moves to DENY, because test code would run with every env var visible (Free plan, [D-004](decisions.md)). Whoever adds tests to the build (netlify-engineer) changes the allow-list in the same change, with Ward.
- **Functions import only types from `src/**`** (`import type` / `export type` / `{ type A }`), so an approved agent change never runs next to the secrets. Enforced in CI (console rules §5).

### 5.5 Rate limits and spend control

**The two Netlify rules.** The Free plan allows **2 code-based rate-limit rules per project** ([D-004](decisions.md)). A code-based rule lives in one Function's `config.rateLimit`, and "rate limits for functions cannot be defined in the `netlify.toml` configuration file". On Free, aggregation is per IP and domain only, the window is at most 180 s, a blocked request gets `429`, and enforcement can lag up to 10 s. The old plan used rule 1 on `/api/session` (login) and rule 2 on one Function serving `/api/chat` and `/api/jobs`. `/api/session` is gone with Supabase Auth, so one rule is free.

Options weighed:

| Option | Rule 1 | Rule 2 | For | Against |
|---|---|---|---|---|
| A. Earlier plan, freed rule unused or split | `/api/chat` + `/api/jobs` | (spare, or `jobs` on its own) | Both Claude-spending routes behind the platform | `jobs.mts` also serves the 2–3 s poll (`GET /api/jobs/{id}`, 20–30 requests a minute), so a 20/min rule on it would block the lead's own polling. One rule can't span `chat.mts` and `jobs.mts`: it lives in one Function's config. Job enqueue already has exact caps (≤ 2 running, ≤ 10 a day) that must be ETag-claimed in Blobs anyway |
| B. **Ellis's proposal, adapted (chosen)** | `/api/chat` (`chat.mts`) | `/api/proposals/*` (`proposals.mts`, incl. Approve) | Chat is the one route where expensive work (a Claude stream up to 60 s) starts before any exact cap can stop it: the token-budget check is a read and usage is recorded only at the end, so parallel bursts could overshoot. Approve is where a mistake costs most (15 credits, a commit to `main`), and each attempt calls Supabase's Auth server (`/auth/v1/user`, per-IP limited, from Netlify's shared egress IPs) and GitHub (secondary limits); a platform rule stops repeats before any of that runs | Job enqueue gets only Blobs counters (fine: they're exact) |
| C. A catch-all `/api/*` redirect rule in `netlify.toml` | chat | `/api/*` flood cap | One rule over every route | Whether a `netlify.toml` redirect rule applies before Functions routed by `config.path` is **to verify**; untested routing tricks don't belong in the security path |

**Decision: B**, confirmed by the security expert ([`console-rules.md`](security/console-rules.md) §8). Rule 1 on `chat.mts` (`/api/chat`, 10 requests / 60 s per IP). Rule 2 on `proposals.mts` (`/api/proposals/*`, including Approve) at **20 / 60 s per IP**: Ward's decision, and the value for the build (Penny's platform example uses 30 and is being aligned to 20). **No third rule:** Free documents 2, and an invalid rule doesn't fail the deploy, so an extra one could silently do nothing. `jobs.mts` and `agents.mts` get **no** platform rule. It differs from Ellis's doc 03 wording in one point: rule 1 covers **chat only**, not "chat and jobs", for the polling and one-Function reasons above.

| Layer | Limit (starting values) |
|---|---|
| Netlify `rateLimit` (per IP+domain, window ≤ 180 s; **Free plan: 2 rules**, [D-004](decisions.md)) | rule 1 `chat.mts` 10 / 60 s · rule 2 `proposals.mts` 20 / 60 s |
| Supabase Auth (their limits, not ours; [rate limits](https://supabase.com/docs/guides/auth/rate-limits)) | Sign-ups and sign-ins 30 / 5 min per IP; token endpoint (password, refresh, PKCE) 150 / 5 min per IP; verify 30 / 5 min per IP; emails 2 / hour on the built-in sender (custom SMTP required). They replace our login lockout |
| App-level (Blobs counters, strong consistency, keyed by the caller's `sub`, after the guard) | `POST /api/jobs` 5/min, ≤ 2 running jobs per user, ≤ 10 jobs a day (ETag-claimed) · `GET /api/jobs/{id}` 60/min · `/api/agents` 60/min · Approve 5 per 5 min · daily token budget `AGENT_DAILY_TOKEN_BUDGET` from `usage.input_tokens + output_tokens` |
| **Netlify credits** (Free: 300/month, hard limit; the whole team's sites pause at 0) | Each Approve = 1 production deploy = **15 credits**; background job ≈ 1.7 credits per 10 min. The console shows estimated credits used and deploys this month, double-confirms below ~60 credits left, and refuses to approve below 30 **or when the estimate is unknown** (`409 credit_budget_low`, §4 check #8, [D-004](decisions.md)). Sign-in and sign-up never touch a Function, so they cost no credits |
| Claude API | per-request `max_tokens`; org spend limits in the Claude Console; handle 429 / 529 gracefully |
| GitHub | serial writes; backoff on 403/429 secondary limits |

Unauthenticated requests to the other routes are rejected by the guard's first local checks (no header, or not ES256 with a `kid`) with no network call. A signed-up `user` holds a validly signed token, though, so each of their requests costs one Function invocation and one Data API read before the `403`. That is bounded by Supabase's sign-up limits and email confirmation, and by the negative role cache the security expert approved: a warm instance may remember "this `sub` is not `super_admin`" for ≤ 60 s, and never caches an allow (§5.2 step 4, console rules §2).

### 5.6 No secrets in the browser: checklist

- [ ] The browser only talks to our origin (`/api/*`), Open-Meteo and exactly one Supabase host (CSP `connect-src` adds `https://<project-ref>.supabase.co`, no wildcard). Google sign-in is a top-level navigation and needs no `connect-src` entry.
- [ ] No env var is read in `src/**` (lint rule plus a secret-pattern test); Vite's `import.meta.env` only exposes `VITE_*`, and **no secret may start with `VITE_`**. `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are public by design and are the only `VITE_*` values.
- [ ] No Supabase secret key, `service_role` key or JWT secret is set anywhere; every Function fails closed if one is (§5.2).
- [ ] Functions return sanitised errors; logs **redact `authorization`**, `apikey`, cookies and any JWT-shaped string, never log access or refresh tokens, codes (`code`, `token_hash`) or email OTPs, and record only the caller's `sub` and the route, status and duration.
- [ ] The agent list has no secrets and is served only by `/api/agents` behind the guard, never as a static file (§2).
- [ ] Proposal content is rendered as **text** in the diff view (never `innerHTML`), because agent output is untrusted. The same for chat text.
- [ ] Nothing from the console goes into `localStorage`, `sessionStorage` or IndexedDB; chat drafts stay in memory. Supabase's own session key is the only stored item (console rules §7).
- [ ] Our post-build secret scan runs in `npm run build` (Netlify secret scanning isn't available on Free, [D-004](decisions.md)). It fails on `sb_secret_`, a `service_role` JWT and the values of `JOB_HMAC_KEY`, `GITHUB_TOKEN` and `GITHUB_READ_TOKEN`, and passes `sb_publishable_…` and the project URL.

## 6. Handling long agent jobs within Netlify's limits (summary)

| Work | Where | Limit | Pattern |
|---|---|---|---|
| Sign-in, sign-up, refresh, sign-out | browser → Supabase | — | no Function involved |
| Token and role check | inside every sync Function | adds one Data API read (and one Auth-server call at Approve) | set a timeout (≤ 5 s) on Supabase calls; fail closed with 503 |
| List agents, poll job, approve/commit | sync function | 60 s | fast I/O only; set SDK/GitHub timeouts < 50 s |
| Chat answer | **streaming** function | 60 s, 20 MB | `effort: "low"`, `max_tokens` ~8K; if it approaches 55 s, end with "(continued…)" and let the user ask to continue |
| Read repo + propose change | **background** function | 15 min, 256 KB request | 202 + job id; MACed job identity, not the token; progress and results in Blobs; client polls; idempotent on Netlify retries; Continue is a new job |
| Scheduled housekeeping (prune old jobs, transcripts, counters) | scheduled function | 30 s | at most once a day; no sessions to expire |
| Bigger multi-step pipelines | Netlify Async Workloads (evaluate) | — | durable steps with retries |

## 7. Build order for the agent team

D-007 was accepted on 2026-12-14. The build starts once the security expert's build-phase conditions hold (review §4.1: the fix round closed, D1–D9 in the owning docs). Each step ships with its tests and a security review.

1. **Supabase migration** (`supabase/`, supabase-auth-engineer, through git): `profiles`, the trigger, RLS and the revokes, tested like `knowledge/supabase-auth-engineer/examples/01-profiles-rls-pglite`. The lead does the dashboard setup (auth.md §14), including the ES256 signing key.
2. **`_lib/supabase-auth.ts`** (supabase-auth-engineer, reviewed by Ward): `verifyAccessToken(token, level)`, with the env guard and the tests from `examples/02-function-guard-jwt`.
3. **`_lib/auth.ts` `requireSuperAdmin`** (Otto, reviewed by Ward), with the auth.md §2 overloads (`"standard"`, or `"approve"` with `ApproveGuardOptions`; #1–#3 before `verifyAccessToken`), built on step 2: the request guard in the §5.2 order (method, `x-job-mac`, URL credentials, `Sec-Fetch-Site`/Origin, bearer header), response mapping, `super_admin`, the negative role cache; the 401/403 matrix for every route in the table in §5.2.
4. `/api/agents` (agent definitions bundled with the Function, not in `dist/`) + the console list UI with every state in §5.2.
5. `/api/chat` streaming + chat UI (a11y: live region, see doc 05).
6. GitHub read tools (`GITHUB_READ_TOKEN`) + `/api/jobs` with the MACed `JobIdentity` + `agent-run` background loop + polling UI.
7. Proposal store + diff view + allow-list (§5.4) + `/approve` with checks #1–#11 in the order of §4 (re-auth per §4.1, `REAUTH_WINDOW_S` from `_lib/supabase-auth.ts`), then the Git Data API commit.
8. `version.json` deploy detection, revert, audit log, budgets.
9. Security review against §5 and [`console-rules.md`](security/console-rules.md), and the release preconditions in its §11 (including the lead's MFA and console-origin decisions), before enabling the commit path in production. Until then, `GITHUB_TOKEN` is unset in production and `CONSOLE_COMMITS_ENABLED` is not `"true"`.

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
- Netlify: Functions configuration/limits <https://docs.netlify.com/build/functions/configuration/> · Functions API (streaming, rateLimit, `context.deploy.context`) <https://docs.netlify.com/build/functions/api/> · Background Functions <https://docs.netlify.com/build/functions/background-functions/> · Blobs <https://docs.netlify.com/build/data-and-storage/netlify-blobs/> · Rate limiting (2 code-based rules on Free, per IP+domain, window ≤ 180 s, up to 10 s lag, no function rules in `netlify.toml`; checked 2026-12-11) <https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/> · Password protection <https://docs.netlify.com/manage/security/secure-access-to-sites/password-protection/> · Secrets Controller <https://docs.netlify.com/build/environment-variables/secrets-controller/> · Env vars in Functions <https://docs.netlify.com/build/functions/environment-variables/> · Async Workloads <https://docs.netlify.com/build/async-workloads/get-started/>
- Supabase (D-007, accepted 2026-12-14): JWTs and JWKS <https://supabase.com/docs/guides/auth/jwts> · JWT claims <https://supabase.com/docs/guides/auth/jwt-fields> · Signing keys <https://supabase.com/docs/guides/auth/signing-keys> · Sessions <https://supabase.com/docs/guides/auth/sessions> · PKCE flow <https://supabase.com/docs/guides/auth/sessions/pkce-flow> · Redirect URLs <https://supabase.com/docs/guides/auth/redirect-urls> · Auth rate limits <https://supabase.com/docs/guides/auth/rate-limits> · API keys <https://supabase.com/docs/guides/api/api-keys> · Managing user data <https://supabase.com/docs/guides/auth/managing-user-data> · Row Level Security <https://supabase.com/docs/guides/database/postgres/row-level-security> · supabase-js `getClaims` / `getUser` / `signOut` / `reauthenticate` <https://supabase.com/docs/reference/javascript/auth-getclaims> · Auth error codes <https://supabase.com/docs/guides/auth/debugging/error-codes>. Everything else is cited in [`architecture/auth.md`](architecture/auth.md).
- Fetch standard (CORS-safelisted request-headers; `Authorization` is a "CORS non-wildcard request-header name"): <https://fetch.spec.whatwg.org/#cors-safelisted-request-header>
- OWASP LLM Prompt Injection Prevention Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html>
