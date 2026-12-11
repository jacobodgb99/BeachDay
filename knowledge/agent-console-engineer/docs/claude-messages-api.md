# Claude Messages API

Sources:
- Create a Message (API reference): <https://platform.claude.com/docs/en/api/messages/create>
- Using the Messages API: <https://platform.claude.com/docs/en/build-with-claude/working-with-messages>
- TypeScript SDK: <https://platform.claude.com/docs/en/api/sdks/typescript>
- Errors: <https://platform.claude.com/docs/en/api/errors>
- Effort: <https://platform.claude.com/docs/en/build-with-claude/effort>

## Request
`POST https://api.anthropic.com/v1/messages` with the key as `x-api-key: …` (Messages guide examples) or `Authorization: Bearer …` (API reference example), plus `anthropic-version` and `content-type: application/json`. The SDK sets the headers. `@anthropic-ai/sdk` 1.20.0 sends `Authorization: Bearer` and `anthropic-version: 2026-10-21` (seen in `examples/01-sse-chat-relay`). `new Anthropic()` reads `ANTHROPIC_API_KEY` from the environment, so it runs **only in a Netlify Function**.

Body fields we use:
| Field | Notes |
|---|---|
| `model` | an API model ID (see `claude-models.md`) |
| `max_tokens` | required; cap per call |
| `system` | string or array of text blocks (the agent file body goes here; put `cache_control` on the last stable block) |
| `messages` | alternating `user` / `assistant` turns; content is a string or an array of blocks |
| `tools` | tool definitions (see `claude-tool-use.md`) |
| `output_config.effort` | `low` / `medium` / `high` / `xhigh` / `max` (model-dependent). "With no value, the model's default level applies." |
| `stream` | `true` for SSE (see `claude-streaming.md`) |

## Response
`{ id, type: "message", role: "assistant", content: [...blocks], model, stop_reason, usage: { input_tokens, output_tokens, cache_read_input_tokens, cache_creation_input_tokens } }`.
**Always check `stop_reason` before reading `content`:** `end_turn`, `max_tokens`, `tool_use`, `stop_sequence`, `pause_turn`, `refusal`.

## Errors (HTTP)
| Status | Type | Retry? |
|---|---|---|
| 400 | `invalid_request_error` (also e.g. forced `tool_choice` on models that don't support it) | no, fix the request |
| 401 / 403 | `authentication_error` / `permission_error` | no |
| 404 | `not_found_error` | no |
| 413 | `request_too_large` | no |
| 429 | `rate_limit_error`: rate limit **or** a spend cap | yes, after `retry-after`. A spend-cap 429 "keeps failing until access resumes". |
| 500 | `api_error` | yes, with backoff |
| 504 | `timeout_error` | yes; prefer streaming for long requests |
| 529 | `overloaded_error`: "The API is temporarily overloaded." | yes, with backoff |
SDK behaviour: "If the response has an `x-should-retry` header… the SDK follows it. Otherwise, the SDK retries connection errors, timeouts, and the statuses 408, 409, 429, and 500 and above." TypeScript error classes: `RateLimitError` (429), `OverloadedError` (529), `InternalServerError` (5xx), `APIError` base.

In a stream, an error arrives as `event: error` with `{"type":"overloaded_error"}`. The SDK turns it into a thrown error.

## Beach Day rules
- Key only in Functions. The browser talks to `/api/chat`, never to `api.anthropic.com`.
- Keep a sync or streaming call well under Netlify's 60 s. Longer work is a background job.
- Add `usage.input_tokens + usage.output_tokens` to the daily budget counter after every call.
