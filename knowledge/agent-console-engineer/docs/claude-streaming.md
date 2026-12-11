# Streaming Messages (SSE)

Source: <https://platform.claude.com/docs/en/build-with-claude/streaming>

## Event flow (quote)
1. `message_start`: "contains a `Message` object with empty `content`."
2. "A series of content blocks, each of which has a `content_block_start`, any number of `content_block_delta` events, and a `content_block_stop` event. Each content block has an `index` that corresponds to its index in the final Message `content` array."
3. "One or more `message_delta` events, indicating top-level changes to the final `Message` object." These carry `stop_reason`. "The token counts shown in the `usage` field of the `message_delta` event are *cumulative*."
4. "A final `message_stop` event."

Also: "any number of `ping` events"; `error` events (e.g. `overloaded_error`); and "new event types may be added, and your code should handle unknown event types gracefully."

## Delta types
- `text_delta`: `{ "type": "text_delta", "text": "Hello" }`
- `input_json_delta`: partial JSON strings for a `tool_use` block's input. Concatenate and parse at `content_block_stop`.
- `thinking_delta` / `signature_delta` for thinking blocks.

## Raw example from the docs
```
event: message_start
data: {"type": "message_start", "message": {"id": "msg_…", "type": "message", "role": "assistant", "content": [], "model": "claude-opus-5-5", "stop_reason": null, "stop_sequence": null, "usage": {"input_tokens": 25, "output_tokens": 1}}}

event: content_block_start
data: {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}}

event: ping
data: {"type": "ping"}

event: content_block_delta
data: {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": "Hello"}}

event: content_block_stop
data: {"type": "content_block_stop", "index": 0}

event: message_delta
data: {"type": "message_delta", "delta": {"stop_reason": "end_turn", "stop_sequence":null}, "usage": {"output_tokens": 15}}

event: message_stop
data: {"type": "message_stop"}
```

## TypeScript SDK (from the docs)
```ts
const client = new Anthropic();
await client.messages
  .stream({ messages: [{ role: "user", content: "Hello" }], model: "claude-opus-5-5", max_tokens: 1024 })
  .on("text", (text) => { console.log(text); });
```
`await stream.finalMessage()` gives the assembled message (with `stop_reason` and `usage`).

## Beach Day
`/api/chat` (Netlify streaming Function) forwards **our own small SSE format** to the browser: `event: text` and `event: done {stop_reason, usage}`, plus `event: error`. It never relays raw Anthropic events, so internal fields stay on the server. See `examples/01-sse-chat-relay`.
