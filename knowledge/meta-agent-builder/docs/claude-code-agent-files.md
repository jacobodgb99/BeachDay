# Claude Code subagent files: frontmatter, tools, skills, models

Source: <https://code.claude.com/docs/en/sub-agents> (fetched 2026-12)

## Frontmatter fields (from the reference table)
| Field | Required | Notes (quotes) |
|---|---|---|
| `name` | **Yes** | "Unique identifier of at most 256 characters". "The filename doesn't have to match. Names can't contain `:`". |
| `description` | **Yes** | "When Claude should delegate to this subagent". |
| `tools` | No | Comma-separated string or YAML list. "Inherits every tool available to subagents if omitted." "If no entry in the list resolves to a tool, the subagent usually fails to launch". |
| `disallowedTools` | No | "An entry with a specifier, such as `Bash(git push *)`, still removes the whole tool". |
| `model` | No | `sonnet`, `opus`, `haiku`, `fable`, a full ID, or `inherit`. |
| `permissionMode` | No | `default`, `acceptEdits`, `auto`, `dontAsk`, `bypassPermissions`, `plan`. |
| `maxTurns` | No | Output is "marked as partial" at the limit. |
| `skills` | No | "The full skill content is injected, not only the description." Only "the first 32 distinct names in the list" are preloaded. "Subagents can still invoke unlisted project, user, and plugin skills through the Skill tool". |
| `memory` | No | `user`, `project` or `local`. |
| `effort` | No | `low`, `medium`, `high`, `xhigh`, `max`. "available levels depend on the model". |
| `background`, `isolation: worktree`, `color`, `hooks`, `mcpServers`, `omitClaudeMd`, `initialPrompt`, `autoCompactWindow`, `experimental.cacheTtl` | No | See the page. |

## Rules we rely on (quotes)
- "If you omit `Agent` from the `tools` list entirely, the agent can't spawn any subagents with the Agent tool." Only the orchestrator lists `Agent`.
- Every subagent loses `AskUserQuestion`, `EnterPlanMode` and others. Background subagents keep `Read`, `Grep`, `Glob`, `Bash`, `Edit`, `Write`, `WebFetch`, `WebSearch`, `Skill`, `ToolSearch` and more. "Don't rely on other built-in tools in a background subagent". Listing a removed tool in `tools` "reports no error unless it leaves the `tools` list resolving to nothing".
- "Project subagents are discovered by walking up from the current working directory". If the same `name` is defined twice, one wins. Keep names unique.
- Nesting depth defaults to 3 layers. At the limit, `Agent` is withheld.

## Beach Day conventions (CLAUDE.md, `docs/expert-roster.md`)
- File `.claude/agents/<name>.md`, with `name` equal to the filename (not required, but our validator enforces it).
- `description` starts with the job and says when to use the agent. Keep it to one or two sentences.
- Least privilege: experts get `Read, Grep, Glob, Edit, Write, Bash, WebFetch, WebSearch, Skill`, or fewer for reviewers. Never `Agent` (orchestrator only).
- `skills:` lists only skills that exist in `.claude/skills/<skill>/SKILL.md`, and match the roster table.
- Every agent body has "Before you answer" (read `knowledge/<name>/` first), Role, Owns, Workflow, Definition of Done, and Report format ending in a `Needs:` line.

## Which model a subagent runs on
Source: <https://code.claude.com/docs/en/sub-agents>. The model is resolved in this order:
1. the `model` parameter on the Agent tool call (an alias), which overrides the file;
2. the agent file's `model:` field;
3. the `CLAUDE_CODE_SUBAGENT_MODEL` environment variable;
4. the main conversation's model.

Beach Day's assignments and the reasons for them are in `docs/agent-brains.md`. The orchestrator may pass `model: haiku` only for small, well-defined subtasks, and never downgrades the opus agents.
