# Example 1: stream a Claude reply to the browser from a Netlify Function

What good looks like:
- The **real `@anthropic-ai/sdk`** runs in the Function. The browser only sees our small SSE format (`text`, `done`, `error`) and never the key or raw API events.
- The model comes from the agent's frontmatter alias through **one map**.
- `output_config.effort` comes from the agent; the system prompt carries `cache_control`.
- `stop_reason` and cumulative `usage` are reported at the end (for budgets).
- The SDK timeout (55 s) stays under Netlify's 60 s limit for streaming Functions.
- A 529 is retried by the SDK; a persistent 529 becomes a friendly `error` event, not a hung request.
- **The transcript lives on the server** (Blobs). The browser sends only `{conversationId, text}`. OWASP: "Conversation history received from the client is untrusted input". A test shows an injected fake assistant turn is ignored and another user's conversation returns 404 (transcripts are keyed by the verified user id, `sub`).
- The browser reads the stream with `fetch` + `TextDecoderStream`. `EventSource` can't send a POST body.

The test runs the SDK against `mock-anthropic.ts`, a local server that replays the SSE sequence from the streaming docs, so no key is needed and no money is spent.

Run: `node --test chat.test.ts` (needs `@anthropic-ai/sdk`)

Output (2026-12-11):
```
# streamed: "Saturday looks great: light wind and 1 ft waves." cumulative usage: {"input_tokens":25,"output_tokens":15}
# pass 5
# fail 0
```
Learned while testing: `@anthropic-ai/sdk` 1.20.0 sends the key as `Authorization: Bearer …` with `anthropic-version: 2026-10-21`. The Messages guide's curl examples use `x-api-key`, and both are accepted.
