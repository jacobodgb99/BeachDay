# Example 2: the manual tool-use loop with a propose-only tool

What good looks like (rules from "Handle tool calls" and "Define tools"):
- Loop while `stop_reason === "tool_use"`. Each round appends the assistant turn, then **one user turn whose content is only `tool_result` blocks**, matched by `tool_use_id`.
- A denied or invalid call returns `is_error: true` with a short reason. The model then corrects itself (here it drops the `netlify/functions/…` edit).
- Tools use `strict: true`, and `tool_choice` is never forced (forcing returns 400 on Opus 5.5 / Sonnet 5.5).
- `propose_change` **stores** a proposal. It never commits. Paths are checked against allow and deny lists, with size and secret-pattern checks.
- `refusal` is handled; rounds are capped; token usage is summed for the budget.

Run: `node --test tools.test.ts` (needs `@anthropic-ai/sdk`; uses a scripted local mock of the Messages API)

Output (2026-12-11):
```
# rounds: 4 proposals: 1 denied: path not allowed: netlify/functions/chat.mts
# pass 2
# fail 0
```
