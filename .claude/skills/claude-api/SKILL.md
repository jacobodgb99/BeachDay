---
name: claude-api
description: "Call the Claude API from Netlify Functions with the TypeScript SDK: Messages API, streaming SSE, tool use with strict schemas and a manual loop, model aliases and effort, refusals and fallback, 429/529 errors, prompt caching and token budgets. Use when building or changing the Agent Console's chat or job code."
---

# Claude API (E9)

Owner: agent-console-engineer. Shared by: meta-agent-builder, security-expert, software-architect. Full detail: `docs/04-agent-console.md` §2–3.

- SDK `@anthropic-ai/sdk`; `new Anthropic()` reads `ANTHROPIC_API_KEY` **inside a Function only**. Never in the browser.
- **Model map** (one config file): `opus`/omitted/`inherit` → current Opus ID; `sonnet`, `haiku`, `fable` → their current IDs; full `claude-…` IDs only if on an allow-list. Review when models change.
- **Effort:** `output_config: { effort }` from the agent's frontmatter. Thinking is adaptive; don't send thinking budgets. No assistant prefill.
- **Streaming chat:** `client.messages.stream(...)`; forward text deltas to the browser as SSE (`content_block_delta`, `message_stop`). Keep sync/streaming calls under Netlify's 60 s; longer work becomes a background job.
- **Tool use:** define tools with `strict: true` JSON schemas; run a manual loop (call → `tool_use` → execute → `tool_result` with `is_error` on failure → call again). Never force `tool_choice`. Tools for console agents: `read_file`, `list_files`, `search`, `propose_change` (stores a proposal, **never commits**).
- **Refusals:** check `stop_reason` before reading content; handle `"refusal"`. Optional server-side fallback beta (`fallbacks: "default"`).
- **Errors:** 429 (rate limit; honour `retry-after`) and 529 (overloaded) → retry with backoff; SDK retries some automatically. 400/401/403 → don't retry.
- **Prompt caching:** `cache_control: {type: "ephemeral"}` on the last stable block (agent system prompt + repo context).
- **Budgets:** add `usage.input_tokens + output_tokens` to a daily Blobs counter; stop at `AGENT_DAILY_TOKEN_BUDGET`. Set `max_tokens` per call.
