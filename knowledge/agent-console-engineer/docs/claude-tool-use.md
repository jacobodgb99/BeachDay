# Tool use

Sources:
- Tool use overview: <https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview>
- Define tools: <https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools>
- Handle tool calls: <https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls>
- Strict tool use: <https://platform.claude.com/docs/en/agents-and-tools/tool-use/strict-tool-use>

## The loop (client tools)
1. Send `tools` (`name`, `description`, `input_schema`, optionally `strict: true`).
2. Claude "responds with `stop_reason: "tool_use"` and one or more `tool_use` blocks" (`id`, `name`, `input`).
3. Run each tool yourself, then send a `user` message with one `tool_result` per call: `{ type: "tool_result", tool_use_id, content, is_error? }`.
4. "If the next response's `stop_reason` is also `tool_use`, repeat these steps."

## Formatting rules (quotes)
- "Tool result blocks must immediately follow their corresponding tool use blocks in the message history. You cannot include any messages between the assistant's tool use message and the user's tool result message."
- "In the user message containing tool results, the `tool_result` blocks must come FIRST in the content array. Any text must come AFTER all tool results."
- Errors: "When a client tool fails or a call is invalid, send a `tool_result` block with `is_error` set to `true`. Claude might then call the tool again… so limit how many retries your loop allows."

## Forcing a tool: don't (quote)
"Claude Fable 5.2, Claude Mythos 5.2, Claude Opus 5.5, Claude Sonnet 5.5… `any` and `tool` return a 400 error." Use instead: "`auto` with strict tool use to guarantee schema-valid tool inputs, or structured outputs." `tool_choice: {type: "auto", disable_parallel_tool_use: true}` is allowed.

## Strict tools
`strict: true` makes "Claude's tool calls always match your schema exactly". Still re-validate on the server (paths, sizes). Schema-valid isn't the same as safe.

## Beach Day console tools
| Tool | Effect | Server-side checks |
|---|---|---|
| `read_file({path})` | GitHub Contents API GET at the job's base commit | path allow-listed for reading, ≤ 200 KB |
| `list_files({dir})` | tree listing | allow-list |
| `propose_change({summary, files[]})` | stores a proposal in Blobs, **never commits** | allow-list + deny-list, ≤ 10 files, ≤ 200 KB each, secret scan |
Loop cap: ≤ 20 tool rounds per job and a wall-clock cap (~10 min). See `examples/02-tool-loop-propose-change`.
