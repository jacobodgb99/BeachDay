# 04 — Agent Console: chat with the agents, approve their code changes

> Audience: the agents building `/console/` and `netlify/functions/*`, and the security reviewer. Owner: agent-console-engineer (Otto).
> Researched 2026-12-10 from the Claude API docs (platform.claude.com: models, Messages API, streaming, tool use, errors, rate limits), Claude Code subagent docs (code.claude.com), the GitHub REST docs (contents, git data, fine-grained PATs, rate limits, rulesets) and the Netlify docs (Functions limits, Background Functions, Blobs, rate limiting, env vars, Secrets Controller, password protection).
> Updated 2026-12-11 for **Supabase Auth**, which is **Proposed in [D-007](decisions.md#d-007-supabase-auth-replaces-the-console-password-gate) and not accepted yet**. Sign-in, the route guards (§5.2), the rate-limit rules (§5.5) and the build order (§7) describe that proposed design. Until the lead accepts D-007, the password gate in §5.2.1 stays the accepted design. Full auth design: [`architecture/auth.md`](architecture/auth.md). Security rules: [`security/`](security/) (security-expert).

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
requireSuperAdmin(req, level)  ── in every Function except agent-run (§5.2)
  ├─ token: ES256 + kid, JWKS signature, exp, iss, aud, role, not anonymous      ─▶ 401
  ├─ role:  GET /rest/v1/profiles?select=role&id=eq.<sub> with the caller's token ─▶ 403 unless super_admin (503 if Supabase is down)
  └─ approve only: GET /auth/v1/user + recent sign-in (security rules)           ─▶ 401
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
  const auth = await requireSuperAdmin(req, "standard");   // 401 / 403 / 503 / 500 as JSON (§5.2); Origin check too
  if (!auth.ok) return auth.response;
  const { caller } = auth;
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

The browser reads it with `fetch()` + `response.body.getReader()` (POST with a JSON body and the `Authorization` header; `EventSource` can do neither). Chat history lives **on the server** (Blobs, `conversations/{id}`, tied to the caller's user id, `sub`). The browser sends only `{conversationId, text}`, and the Function rebuilds the message list from the stored transcript, capped (e.g. the last 30 messages / 100 KB). OWASP: "Conversation history received from the client is untrusted input" (<https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html>). Working code: `knowledge/agent-console-engineer/examples/01-sse-chat-relay`. Chat **has no write tools**: to change code, the agent tells the user to "start a change job" (or the UI offers a button).

### 3.2 Change jobs (tool loop, background function, ≤ 15 min)

Proposing code means reading files, thinking and producing full new file contents, which often takes longer than 60 s with Opus at high effort. So it runs in a **background function**. A background run can outlive the access token, and Netlify retries a failed run after 1 min and again after 2 more (doc 03 §4), so the run **never uses the token**. It trusts a job identity that `/api/jobs` verified and MACed ([`architecture/auth.md`](architecture/auth.md) §8):

1. `POST /api/jobs {agentId, instruction}` (sync): `requireSuperAdmin(req, "standard")`; the job caps in §5.5 (Blobs counters); then it creates `jobs/{id}` in Blobs with `onlyIfNew` (`status: "queued"`, `baseSha` = current `main` HEAD, and a `JobIdentity` `{ jobId, userId, role: "super_admin", verifiedAt }` with `mac = HMAC-SHA256(JOB_HMAC_KEY, canonical JSON of those four fields)`). It then calls the background function `POST /api/agent-run` with **only the job id** (background payload limit 256 KB) and the MAC in a header, and returns `202 {jobId}`.
2. `agent-run.mts` (`config.background = true`) does **not** call `requireSuperAdmin` and ignores any `Authorization` header. It recomputes the MAC from the stored record (`timingSafeEqual`), compares it with the header, and refuses if `now − verifiedAt > 300 s` (enough for Netlify's two retries). A refusal returns normally, without throwing, so Netlify doesn't retry it. Then it sets `status: "running"` with a **conditional write** (`onlyIfMatch` ETag), so retries never run a job twice. Then it runs a **manual tool-use loop** (manual, not the SDK tool runner, so every tool call goes through our checks). The repo tools use **`GITHUB_READ_TOKEN`** (a fine-grained PAT with Contents **Read** only), never the write token, so a prompt-injected job can't write to GitHub even through a bug:

| Tool | Does | Guard |
|---|---|---|
| `list_files(path_prefix)` | lists repo paths at `baseSha` (GitHub `GET /repos/{o}/{r}/git/trees/{sha}?recursive=1`, cached per job) | read-only |
| `read_file(path)` | file content at `baseSha` (`GET /repos/{o}/{r}/contents/{path}?ref={sha}`) | read-only; **deny-list** (`.env*`, anything secret-looking); size cap 200 KB; content wrapped as untrusted data |
| `propose_change({summary, files:[{path, action:"create"|"update"|"delete", content?}]})` | stores the proposal in Blobs | **allow-list** check (§5.4), size/count caps, secret scan, `strict: true` schema; **never commits** |

   Tool definitions use `strict: true` and `additionalProperties: false`. Requests use `client.beta.messages.stream(...)` + `.finalMessage()` (avoids HTTP timeouts with large `max_tokens`), `output_config: { effort: "high" }`, `max_tokens` ≈ 32K, and `eager_input_streaming: true` on `propose_change` (large inputs). **Validate every parsed tool input against the schema** before acting, and return failures as `tool_result` with `is_error: true`. Return all `tool_result` blocks of one turn in a single user message.
3. After each turn, append a progress event to Blobs (`jobs/{id}` → `events[]`: "read src/score/score.ts", "proposed 2 files"), check a **cancel flag**, and check the job's **token budget** and the wall-clock guard (≈ 10 min, [D-004](decisions.md)). If it's near the limit, save the conversation (`jobs/{id}/messages`) and stop with `status: "needs_continue"`. The lead clicks Continue, which is a **new** `POST /api/jobs` call (full guard, fresh `JobIdentity`); a run never re-invokes itself with an old MAC.
4. The UI polls `GET /api/jobs/{id}` every 2–3 s (strong-consistency read, `requireSuperAdmin(req, "standard")`), showing progress, then the proposal.

Because of the MAC window and the run cap, the identity behind a running job can be **up to about 15 minutes stale**: a `super_admin` who is demoted or signs out mid-job doesn't stop that job. That is accepted, because a job can only produce a proposal, and Approve re-checks everything (§4). A job MAC is **never** accepted as authority anywhere else, and especially not at Approve.

If jobs regularly exceed one background run, evaluate **Netlify Async Workloads** (durable multi-step workloads with retries, listed in Netlify's docs) before building our own chaining. Anthropic **Managed Agents** (hosted agent loop and sandbox) is another option, but the brief requires the Claude API to be called from our Netlify Function with approval-gated commits, so we own the loop.

## 4. Proposal → review → Approve → commit → redeploy

**Proposal record** (`proposals/{id}`): `{ id, jobId, agent, summary, baseSha, files: [{path, action, content, oldSha}], diffHash, status: "pending"|"approving"|"approved"|"rejected"|"stale"|"committed"|"failed", createdAt, createdFor: userId, commitSha? }`.

**Review UI:** a unified diff per file (computed server-side against `baseSha`), the agent's summary, file count, a **"touches sensitive paths: none"** badge and the CI hint "Netlify will redeploy production". Buttons: **Approve & deploy**, **Reject**, **Ask agent to revise** (new job with feedback).

**`POST /api/proposals/{id}/approve`** (served by `proposals.mts`, platform rule 2 of 2, §5.5). Commits go **straight to `main`** ([D-003](decisions.md)). Steps, in this order:
1. **Guard at the `approve` level:** `requireSuperAdmin(req, "approve")`. That is the `standard` checks, plus a check of the token with the Auth server (`GET /auth/v1/user`, which should refuse a token whose session was signed out; **to verify** on a live project) and a **recent sign-in**. The re-auth method and window are **decided by the security expert in [`security/`](security/) (console rules)**, not here. They are **not** `reauthenticate()`: Supabase treats a session created "in the last 24 hours" as recent there, and it emails a nonce ([`architecture/auth.md`](architecture/auth.md) §6). If the sign-in is too old the guard answers `401 reauth_required`, and the console asks the lead to sign in again (Wren's "Confirm it's you" dialog, `docs/design/ux/auth-flows.md` §4.7), then retries the same proposal. A job MAC or an internal header is never accepted here. If the lead enrols MFA, the guard also requires `aal === "aal2"` here (lead's choice, auth.md §6).
2. **Deploy context and kill switch:** refuse unless `context.deploy.context === "production"` **and** `CONSOLE_COMMITS_ENABLED === "true"`. A Deploy Preview or a branch deploy never makes a GitHub call.
3. **Credit budget** ([D-004](decisions.md)): refuse below 30 credits left; ask for a second confirmation below ~60.
4. **Diff binding:** the request carries the `diffHash` of the diff the lead looked at. The Function recomputes it from the stored proposal and refuses on a mismatch (`409`), so a proposal changed in Blobs after review can't be committed. The exact binding is in the security expert's console rules.
5. Load the proposal (strong read); it must be `pending`; set `approving` with an ETag-conditional write (no double approve).
6. **Re-validate everything server-side**: allow-list, deny-list, sizes, secret scan (§5.4). Never trust the earlier check or the browser.
7. **Staleness:** get `main` HEAD. If it moved past `baseSha` and any proposed path changed since `baseSha` (compare commits), mark `stale` and ask the agent to rebase (new job). If unrelated paths changed, commit on top of the new HEAD.
8. Commit **atomically with the Git Data API** (several files in one commit), with **`GITHUB_TOKEN`** (the only write token, [D-005](decisions.md)):
   - `GET /repos/{o}/{r}/git/ref/heads/main` → head SHA → `GET …/git/commits/{sha}` → base tree
   - `POST …/git/trees` with `base_tree` and entries `{path, mode: "100644", type: "blob", content}` (or `sha: null` to delete)
   - `POST …/git/commits` with `message`, `tree` and `parents: [head]`
   - `PATCH …/git/refs/heads/main` with `{sha: newCommit, force: false}` → a fast-forward only; if it fails, someone pushed in between: retry from step 7 once, else mark `stale`.
   - For a single-file change, `PUT /repos/{o}/{r}/contents/{path}` (`message`, base64 `content`, `sha` of the replaced blob, `branch`) also works. GitHub warns not to run create/update and delete **in parallel** (conflicts), so keep calls **serial**.
9. Commit message: `agent(<name>): <summary>\n\nProposal: <id>\nApproved-via: Beach Day Agent Console`. No `[skip ci]`.
10. Store `commitSha`, set `committed`, and write an audit entry: proposal id, commit SHA, the approver's `sub` and `session_id`, the sign-in method and time from `amr`. Never the token. Netlify's continuous deployment builds the commit.
11. **Deploy status:** the build writes `dist/version.json` with `COMMIT_REF`; the console polls `/version.json` until it equals `commitSha`, then shows "Live ✅" (no Netlify API token needed). Offer **Revert** (same flow, a proposal that restores the previous content, also needing approval) and point to Netlify's instant rollback.

`GET /api/proposals/{id}` and `POST /api/proposals/{id}/reject` use the `standard` guard and need `super_admin` too.

## 5. Security design

### 5.1 Threat model (what we defend against)

The full threat model, with test ids, is the security expert's ([`security/`](security/)). The rows below are the console's share of it.

| Threat | Mitigation |
|---|---|
| Stranger, or a signed-up `user`, finds `/console/` and burns the Claude budget or pushes code | Every Function verifies the access token **and** reads the role from `public.profiles` on **every** request (§5.2), not just the page; only `super_admin` passes. The role is never read from the token, `user_metadata` or the browser. The Agents page shows nothing until `/api/agents` succeeds. Supabase's Auth rate limits on sign-in; the 2 Netlify rules and Blobs counters (§5.5); the daily token budget |
| Forged or confused tokens (`alg: none`, HS256 with the public key, another project's token, the legacy `anon` / `service_role` JWT) | The guard rejects any header that isn't `alg: ES256` with a `kid` **before** any crypto or network call, then checks `iss`, `aud`, `role`, `exp` and `is_anonymous` explicitly. `getClaims()` alone isn't enough: it doesn't check `iss`, `aud` or `role`, and for HS256 it calls the Auth server, whose per-IP limit forged tokens could use up (auth.md §5). Tested in `knowledge/supabase-auth-engineer/examples/02-function-guard-jwt` |
| Token replay after sign-out | Access tokens can't be revoked before `exp`, so the proposed JWT expiry is 15 min. Approve also asks the Auth server and requires a recent sign-in (§4). A stolen token still works on the `standard` routes until it expires, which can at most start a job or a chat |
| API key, GitHub token or a Supabase secret key leaks to the browser or the repo | Keys only in Netlify env vars (on Free they're visible to builds too, [D-004](decisions.md)); **our own post-build secret scan** fails builds whose `dist/` contains them, `sb_secret_` values or a `service_role` JWT; CSP `connect-src` excludes Anthropic/GitHub; errors never echo upstream bodies; tokens never logged. A Supabase secret or `service_role` key is never set: every Function fails closed (`500 misconfigured`) if one is (§5.2) |
| Token theft by script on our origin (XSS, or a malicious approved change to `src/**` or `index.html`) | supabase-js keeps the session in `localStorage`, which any script on our origin can read. That is new: the old session cookie was `HttpOnly`. Controls: strict CSP (`script-src 'self'`, no third-party scripts, narrow `connect-src`), `textContent`-only rendering of model and API text, the allow-list denies `console/**`, `src/console/**`, `src/auth/**` and `src/pwa/**` (§5.4), and the reviewer treats any new storage access, network host or navigation to another site in a diff as a red flag. Open question for the security expert: whether that is enough, or whether the console needs its own origin |
| **Prompt injection** (in repo files, user text or tool output) makes an agent write malicious code (e.g. exfiltrate data, edit a Function to dump env vars) | The model **can't commit**; the job's read tools use a **read-only** token; the **path allow-list** forbids server, config, auth and console paths (§5.4); the human reviews the full diff; server-side re-validation and the diff-hash binding at approve time |
| Compromised or over-broad GitHub token | **Fine-grained PATs**: the write token (`GITHUB_TOKEN`) only in the approve path, the read token (`GITHUB_READ_TOKEN`) for jobs; only this repo, Contents only, short expiry; optional push ruleset restricting paths |
| CSRF (another site makes the signed-in browser call `/api/*`) | The access token travels in the `Authorization` header, which the browser never adds by itself, so a forged cross-site request arrives without it and gets `401`. A cross-origin `fetch` that sets the header needs a CORS preflight ("A CORS non-wildcard request-header name is … `Authorization`", and the header isn't CORS-safelisted, Fetch standard), and `/api/*` never sends CORS headers. Defence in depth: the `Origin` check on every state-changing request stays (`403` on a wrong or missing `Origin`). The old `X-Console: 1` header is no longer needed |
| Double commits / races | ETag-conditional writes in Blobs (strong consistency), fast-forward-only ref update |
| Agent approves its own work | Approve exists only as a signed-in **UI action** by a `super_admin`; no tool or job can call it; the approve route rejects the job MAC and needs a recent sign-in |
| Approve from a Deploy Preview, or while commits are switched off | `context.deploy.context === "production"` and `CONSOLE_COMMITS_ENABLED === "true"`, checked before any GitHub call ([D-003](decisions.md)) |
| Supabase paused or down | Fail closed: the guard answers `503 auth_unavailable`, and there is no fallback password. The console shows "Sign-in unavailable" and nothing else. The public forecast app doesn't depend on Supabase (auth.md §12) |

### 5.2 Sign-in and roles

> **Proposed ([D-007](decisions.md#d-007-supabase-auth-replaces-the-console-password-gate)), not accepted.** It supersedes the password gate in §5.2.1 once the lead accepts D-007.

**Why not Netlify's own site protection.** We're on the **Netlify Free plan** ([D-004](decisions.md)), so the built-in options don't apply. Netlify's built-in **Password Protection** (shared password / team login) is a Pro/Enterprise feature; on Credit-based Free/Personal/Pro plans the UI replaces it with **Project visibility** (private = Netlify team login). It protects pages, but we **still need our own check in every Function**, because Functions must reject unauthenticated calls themselves. And the beach app is public, so site-wide protection isn't an option anyway. That reasoning hasn't changed; what changes is who signs people in.

**Sign-in happens at Supabase, in the browser.** The browser client in `src/auth/**` (supabase-auth-engineer) uses only `VITE_SUPABASE_URL` and the publishable key (`sb_publishable_…`), with `flowType: 'pkce'` set explicitly (supabase-js defaults to the implicit flow). Email and password, Continue with Google, sign-up, forgot password and sign-out are all Supabase calls; no Function takes part. The redirect allow-list is exactly `/auth/callback` and `/auth/confirm` on the production origin (plus localhost for development), with no Deploy Preview wildcard. Our service worker never handles requests to `*.supabase.co`, `/api/*` or `/auth/*` URLs carrying a code (Pip, `knowledge/mobile-pwa-expert/docs/auth-in-installed-pwas.md` §5). Details: [`architecture/auth.md`](architecture/auth.md) §7.

**The console uses the same session.** `/console/` loads the shared `src/auth` client. Before each `/api/*` call it takes the current access token from supabase-js (which refreshes it on its own) and sends it as `Authorization: Bearer <token>`. Reading the session in the browser is fine for **attaching** the token. Only the server decides.

**The guard on every Function.** `netlify/functions/_lib/auth.ts` (Otto, reviewed by Ward) exports one function, `requireSuperAdmin(req, level)`, built on `_lib/supabase-auth.ts` (supabase-auth-engineer, reviewed by Ward). Contract types: `AuthResult`, `VerifiedCaller`, `GuardLevel` (auth.md §2). In order:
1. **Env guard:** fail closed with `500 misconfigured` if `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET` or any value starting `sb_secret_` is set, or if the publishable key doesn't start with `sb_publishable_`. Same pattern as the `ANTHROPIC_BASE_URL` guard ([D-006](decisions.md)).
2. **Origin:** on state-changing methods, `Origin` must equal the site origin, else `403`.
3. **Token:** `Authorization: Bearer <jwt>`, else `401 no_token`. The header must say `alg: "ES256"` with a `kid`, else `401` with no further work. Signature against the project JWKS, `exp`, `iss === "https://<ref>.supabase.co/auth/v1"`, `aud` includes `authenticated`, `role === "authenticated"`, `is_anonymous !== true`, UUID `sub` and `session_id`. Any failure: `401 invalid_token`.
4. **Role:** read `public.profiles.role` through the Data API **with the caller's own token** and the publishable key (RLS: own row only). Exactly one row with `super_admin`, else `403 not_super_admin`. Supabase unreachable or answering 5xx: `503 auth_unavailable`.
5. **`approve` level only:** the Auth-server check and the recent-sign-in rule (§4 step 1), else `401`.

Each response has `Cache-Control: no-store`, a JSON body with only the failure code, and no upstream detail.

**Route table.** One owner for the checks: this table. Tess's 401/403 matrix (doc 05) runs against every row.

| Route | Function | Guard | Role | Extra checks |
|---|---|---|---|---|
| `GET /api/agents` | `agents.mts` | `standard` | `super_admin` | The Agents page renders **nothing** from the console until this returns 200 |
| `POST /api/chat` | `chat.mts` | `standard`, once at stream start | `super_admin` | Origin; daily token budget; transcript owned by the caller; platform rule 1 |
| `POST /api/jobs` | `jobs.mts` | `standard` | `super_admin` | Origin; job caps (§5.5); writes the MACed `JobIdentity` (§3.2) |
| `GET /api/jobs/{id}` | `jobs.mts` | `standard` | `super_admin` | — |
| `POST /api/agent-run` (background) | `agent-run.mts` | **job MAC only**, never a bearer token | (`super_admin` at enqueue) | MAC valid and `verifiedAt` ≤ 300 s old; ETag claim; read-only GitHub token |
| `GET /api/proposals/{id}` | `proposals.mts` | `standard` | `super_admin` | Platform rule 2 |
| `POST /api/proposals/{id}/reject` | `proposals.mts` | `standard` | `super_admin` | Origin; platform rule 2 |
| `POST /api/proposals/{id}/approve` | `proposals.mts` | **`approve`** | `super_admin` | Origin; re-auth (security rules); production context; `CONSOLE_COMMITS_ENABLED`; credit budget; diff hash; ETag claim; re-validation (§4); platform rule 2 |

**Console states** (copy and focus order: Wren, `docs/design/ux/auth-flows.md` §4.7–4.9). The page shell is static and public; what it shows depends only on what the server says:

| Server says | Console shows |
|---|---|
| No session in the browser, or `401` after supabase-js tried a refresh | The sign-in view inline |
| `403 not_super_admin` | "Not authorised" only. No agent list, no role, no hint of what's behind it. If the role is removed while the page is open, the next call returns 403 and this screen replaces the console |
| `503 auth_unavailable`, or offline | "Sign-in isn't available right now" (or the offline message) only |
| `401 reauth_required` (Approve) | The "Confirm it's you" dialog; the proposal stays stored on the server |
| `200` from `/api/agents` | The console |

**Sign-out.** "Log out" calls `signOut({ scope: 'local' })` and "Log out everywhere" `signOut({ scope: 'global' })`; always pass the scope, because the default is `global`. Neither revokes an issued access token, which stays valid until `exp` (auth.md §6). There is nothing to delete on our side: no `sessions` store in Blobs.

**Who becomes `super_admin`.** Only the lead, once, by SQL in the Supabase dashboard (auth.md §14). No Function, agent or console screen can change a role: there is no write policy or grant on `profiles`, and no Supabase secret key exists.

#### 5.2.1 Superseded: the password gate (accepted until D-007 is accepted)

Kept so the accepted design stays readable while D-007 is Proposed. **Don't build it.**
- `POST /api/session {password}` → compare against `CONSOLE_PASSWORD_HASH` (scrypt via `node:crypto` `scryptSync` + `timingSafeEqual`; salt stored with the hash) → a random session id in Blobs (`sessions/{id}`, 8–12 h) → cookie `bd_session=<id>.<HMAC(SESSION_SECRET)>; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=43200`.
- Login throttling: a Netlify `rateLimit` rule on `/api/session` (5 / 60 s per IP) plus a Blobs lockout (15 min after 10 failures), because Netlify's enforcement can lag up to 10 s.
- Logout deletes the Blobs session. Paste and password managers allowed (WCAG 2.2 SC 3.3.8).
- With D-007, `/api/session`, `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`, the `sessions` store and the lockout all go away. Its rate-limit rule is reassigned (§5.5).

### 5.3 GitHub tokens: fine-grained PATs, one repo

**Decision [D-005](decisions.md): use a fine-grained personal access token** (not a GitHub App). The proposed design adds a second, read-only one for jobs; D-005 itself is unchanged (D-007 consequences).

Create at GitHub → Settings → Developer settings → **Fine-grained tokens**:
- **Resource owner:** the account that owns `BeachDay`. **Repository access: "Only select repositories" → `BeachDay`** (GitHub: "choose the minimal repository access that meets your needs").
- **Permissions:** Repository → **Contents: Read and write** for `GITHUB_TOKEN` (needed for "create or update file contents", trees, commits and refs), **Contents: Read** for `GITHUB_READ_TOKEN`. **Metadata: Read** is added automatically. Nothing else, and in particular **not Workflows**: GitHub requires the Workflows permission to modify `.github/workflows`, so leaving it off is a second barrier against CI tampering.
- **Where each is used:** `GITHUB_TOKEN` only in the approve path (§4 step 8). `GITHUB_READ_TOKEN` only in `agent-run`'s read tools (§3.2). The rules are in the security expert's console rules.
- **Expiration:** set one (90 days; GitHub "highly recommends" an expiration; the maximum is 366 days or none). Add a calendar reminder to rotate; the console shows a banner when GitHub returns 401.
- Limits: fine-grained PATs are tied to the user and **can't contribute to repos where the user is only an outside collaborator**, so the owner should create them. GitHub recommends **GitHub Apps** for long-lived integrations; that's the upgrade path if D-005 is revisited.
- Rate limits: 5,000 requests/hour for a PAT; **secondary limits**: ≤ 100 concurrent requests, ≤ 80 content-creating requests/minute and ≤ 500/hour; GitHub asks for **serial** mutating requests with ~1 s between them, and honouring `retry-after` (else wait ≥ 1 min, exponential backoff).
- Optional defence in depth: a **push ruleset** on `main` with "Restrict file paths" (fnmatch, e.g. `netlify/functions/**`, `.github/**`), with bypass for the repo admin only. Check that rulesets with push rules are available for this repo's plan before relying on it.

### 5.4 Allow-list of paths agents may change

Enforced in `_lib/allowlist.ts`, at **proposal time and again at approve time**. The authoritative list is the security expert's console rules in [`security/`](security/); this is the proposed list from plan §3, which narrows the old one:

```ts
export const ALLOW = [
  "src/**", "public/**", "index.html",          // app code & assets
  "tests/**", "docs/**", "README.md",
];
export const DENY = [                           // deny wins over allow
  // server, build and config
  "netlify/**", "netlify.toml", "public/_headers", "public/_redirects",
  ".claude/**", ".github/**", "package.json", "package-lock.json", "pnpm-lock.yaml",
  "vite.config.*", "tsconfig*.json", "**/.env*", "**/*.pem", "**/*.key", "public/sw.js",
  // console, auth and PWA plumbing (new)
  "console/**", "src/console/**", "src/auth/**", "src/pwa/**", "supabase/**",
  // the rules themselves (new)
  "docs/decisions.md", "docs/security/**",
];
// Also reject: absolute paths, "..", backslashes, NUL, paths > 200 chars, > 10 files per proposal,
// > 200 KB per file, non-UTF-8, binary; scan content for secret patterns
// (sk-ant-…, github_pat_…, ghp_…, sb_secret_…, "BEGIN PRIVATE KEY", a JWT whose payload says
// "role":"service_role") and for references to process.env in src/**.
```

Rationale: anything that runs **server-side or at build time** (Functions, `netlify.toml`, `package.json` scripts and dependencies, Vite config) could read secrets or change security headers, so **humans change those through normal git**, never through the console. `public/sw.js` is denied because a malicious service worker persists on users' phones. Changes to agent definitions (`.claude/**`) also go through git, so an agent can't rewrite its own instructions.

What's new, and why:
- **`console/**`, `src/console/**`:** the console must not be able to rewrite its own UI, for example to hide a file from the diff or to auto-click Approve. `console/index.html` was on the old ALLOW list; it is now denied.
- **`src/auth/**`, `supabase/**`:** the sign-in client, the migrations and RLS policies decide who is `super_admin`. They change only through git, with the supabase-auth-engineer and Ward.
- **`src/pwa/**`:** registers and updates the service worker, which persists on phones, like `public/sw.js`.
- **`docs/decisions.md`, `docs/security/**`:** an agent must not be able to rewrite the rules it is judged by.

Differences to flag (for the security expert, who owns the final list):
- `src/types/auth.ts` (the guard's contract) is still allowed under `src/**`. Functions import only types from `src/**`, so a change there can't alter runtime behaviour, but it could loosen the compile-time checks on the guard. Cheap to deny; Ward decides.
- `tests/**` is allowed only because the Netlify build doesn't run tests. If it ever does, test code runs with every env var visible (Free plan, D-004), and `tests/**` must move to DENY.
- Same-origin scripts can read the Supabase session (§5.1). Any allowed path that ships script to the browser (`src/**`, `index.html`) can reach the lead's token, so the reviewer's red-flag list for diffs adds: storage access (`localStorage`, `sessionStorage`, `indexedDB`), imports of `src/auth/**` from other code, new hosts and navigation to other sites.

### 5.5 Rate limits and spend control

**The two Netlify rules.** The Free plan allows **2 code-based rate-limit rules per project** ([D-004](decisions.md)). A code-based rule lives in one Function's `config.rateLimit`, and "rate limits for functions cannot be defined in the `netlify.toml` configuration file". On Free, aggregation is per IP and domain only, the window is at most 180 s, a blocked request gets `429`, and enforcement can lag up to 10 s. The old plan used rule 1 on `/api/session` (login) and rule 2 on one Function serving `/api/chat` and `/api/jobs`. `/api/session` is gone with Supabase Auth, so one rule is free.

Options weighed:

| Option | Rule 1 | Rule 2 | For | Against |
|---|---|---|---|---|
| A. Earlier plan, freed rule unused or split | `/api/chat` + `/api/jobs` | (spare, or `jobs` on its own) | Both Claude-spending routes behind the platform | `jobs.mts` also serves the 2–3 s poll (`GET /api/jobs/{id}`, 20–30 requests a minute), so a 20/min rule on it would block the lead's own polling. One rule can't span `chat.mts` and `jobs.mts`: it lives in one Function's config. Job enqueue already has exact caps (≤ 2 running, ≤ 10 a day) that must be ETag-claimed in Blobs anyway |
| B. **Ellis's proposal, adapted (chosen)** | `/api/chat` (`chat.mts`) | `/api/proposals/*` (`proposals.mts`, incl. Approve) | Chat is the one route where expensive work (a Claude stream up to 60 s) starts before any exact cap can stop it: the token-budget check is a read and usage is recorded only at the end, so parallel bursts could overshoot. Approve is where a mistake costs most (15 credits, a commit to `main`), and each attempt calls Supabase's Auth server (`/auth/v1/user`, per-IP limited, from Netlify's shared egress IPs) and GitHub (secondary limits); a platform rule stops repeats before any of that runs | Job enqueue gets only Blobs counters (fine: they're exact) |
| C. A catch-all `/api/*` redirect rule in `netlify.toml` | chat | `/api/*` flood cap | One rule over every route | Whether a `netlify.toml` redirect rule applies before Functions routed by `config.path` is **to verify**; untested routing tricks don't belong in the security path |

**Decision (proposed): B.** Rule 1 on `chat.mts` (`/api/chat`, 10 requests / 60 s per IP), rule 2 on `proposals.mts` (`/api/proposals/*`, 20 / 60 s per IP). `jobs.mts` and `agents.mts` get **no** platform rule. It differs from Ellis's doc 03 wording in one point: rule 1 covers **chat only**, not "chat and jobs", for the polling and one-Function reasons above. Penny (platform) and Ward (security) confirm it.

| Layer | Limit (starting values) |
|---|---|
| Netlify `rateLimit` (per IP+domain, window ≤ 180 s; **Free plan: 2 rules**, [D-004](decisions.md)) | rule 1 `chat.mts` 10 / 60 s · rule 2 `proposals.mts` 20 / 60 s |
| Supabase Auth (their limits, not ours; [rate limits](https://supabase.com/docs/guides/auth/rate-limits)) | Sign-ups and sign-ins 30 / 5 min per IP; token endpoint (password, refresh, PKCE) 150 / 5 min per IP; verify 30 / 5 min per IP; emails 2 / hour on the built-in sender (custom SMTP required). They replace our login lockout |
| App-level (Blobs counters, strong consistency, keyed by the caller's `sub`, after the guard) | `POST /api/jobs` 5/min, ≤ 2 running jobs per user, ≤ 10 jobs a day (ETag-claimed) · `GET /api/jobs/{id}` 60/min · `/api/agents` 60/min · Approve 5 per 5 min · daily token budget `AGENT_DAILY_TOKEN_BUDGET` from `usage.input_tokens + output_tokens` |
| **Netlify credits** (Free: 300/month, hard limit; the whole team's sites pause at 0) | Each Approve = 1 production deploy = **15 credits**; background job ≈ 1.7 credits per 10 min. The console shows estimated credits used and deploys this month, double-confirms below ~60 credits left, and refuses to approve below 30 ([D-004](decisions.md)). Sign-in and sign-up never touch a Function, so they cost no credits |
| Claude API | per-request `max_tokens`; org spend limits in the Claude Console; handle 429 / 529 gracefully |
| GitHub | serial writes; backoff on 403/429 secondary limits |

Unauthenticated requests to the other routes are rejected by the guard's first local checks (no header, or not ES256 with a `kid`) with no network call. A signed-up `user` holds a validly signed token, though, so each of their requests costs one Function invocation and one Data API read before the `403`. That is bounded by Supabase's sign-up limits and email confirmation, not by our rules; whether it needs more (for example a short in-memory cache of "not `super_admin`" per warm instance, which can only deny) is for the security expert.

### 5.6 No secrets in the browser: checklist

- [ ] The browser only talks to our origin (`/api/*`), Open-Meteo and exactly one Supabase host (CSP `connect-src` adds `https://<project-ref>.supabase.co`, no wildcard). Google sign-in is a top-level navigation and needs no `connect-src` entry.
- [ ] No env var is read in `src/**` (lint rule plus a secret-pattern test); Vite's `import.meta.env` only exposes `VITE_*`, and **no secret may start with `VITE_`**. `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are public by design and are the only `VITE_*` values.
- [ ] No Supabase secret key, `service_role` key or JWT secret is set anywhere; every Function fails closed if one is (§5.2).
- [ ] Functions return sanitised errors; logs **redact `authorization`** and `apikey` headers, never log access or refresh tokens, codes (`code`, `token_hash`) or cookies, and record only the caller's `sub` and the route, status and duration.
- [ ] The agent list has no secrets and is served only by `/api/agents` behind the guard, never as a static file (§2).
- [ ] Proposal content is rendered as **text** in the diff view (never `innerHTML`), because agent output is untrusted. The same for chat text.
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

Only after the lead accepts D-007. Each step ships with its tests and a security review.

1. **Supabase migration** (`supabase/`, supabase-auth-engineer, through git): `profiles`, the trigger, RLS and the revokes, tested like `knowledge/supabase-auth-engineer/examples/01-profiles-rls-pglite`. The lead does the dashboard setup (auth.md §14), including the ES256 signing key.
2. **`_lib/supabase-auth.ts`** (supabase-auth-engineer, reviewed by Ward): `verifyAccessToken(token, level)`, with the env guard and the tests from `examples/02-function-guard-jwt`.
3. **`_lib/auth.ts` `requireSuperAdmin`** (Otto, reviewed by Ward), built on step 2: Origin check, response mapping, `super_admin`; the 401/403 matrix for every route in the table in §5.2.
4. `/api/agents` (agent definitions bundled with the Function, not in `dist/`) + the console list UI with every state in §5.2.
5. `/api/chat` streaming + chat UI (a11y: live region, see doc 05).
6. GitHub read tools (`GITHUB_READ_TOKEN`) + `/api/jobs` with the MACed `JobIdentity` + `agent-run` background loop + polling UI.
7. Proposal store + diff view + allow-list (§5.4) + `/approve` with the approve-level guard, re-auth, diff hash and the Git Data API commit.
8. `version.json` deploy detection, revert, audit log, budgets.
9. Security review against §5 and `docs/security/` before enabling the commit path in production. Until then, `GITHUB_TOKEN` is unset in production and `CONSOLE_COMMITS_ENABLED` is not `"true"`.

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
- Supabase (D-007, proposed): JWTs and JWKS <https://supabase.com/docs/guides/auth/jwts> · JWT claims <https://supabase.com/docs/guides/auth/jwt-fields> · Signing keys <https://supabase.com/docs/guides/auth/signing-keys> · Sessions <https://supabase.com/docs/guides/auth/sessions> · PKCE flow <https://supabase.com/docs/guides/auth/sessions/pkce-flow> · Redirect URLs <https://supabase.com/docs/guides/auth/redirect-urls> · Auth rate limits <https://supabase.com/docs/guides/auth/rate-limits> · API keys <https://supabase.com/docs/guides/api/api-keys> · Managing user data <https://supabase.com/docs/guides/auth/managing-user-data> · Row Level Security <https://supabase.com/docs/guides/database/postgres/row-level-security> · supabase-js `getClaims` / `getUser` / `signOut` / `reauthenticate` <https://supabase.com/docs/reference/javascript/auth-getclaims> · Auth error codes <https://supabase.com/docs/guides/auth/debugging/error-codes>. Everything else is cited in [`architecture/auth.md`](architecture/auth.md).
- Fetch standard (CORS-safelisted request-headers; `Authorization` is a "CORS non-wildcard request-header name"): <https://fetch.spec.whatwg.org/#cors-safelisted-request-header>
- OWASP LLM Prompt Injection Prevention Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html>
