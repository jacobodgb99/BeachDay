# Claude models and effort (December 2026)

Sources: Models overview <https://platform.claude.com/docs/en/models/overview>, Choosing a model <https://platform.claude.com/docs/en/about-claude/models/choosing-a-model>, Effort <https://platform.claude.com/docs/en/build-with-claude/effort>.

## Current models (from the overview table)
| Model | API ID / alias | Price in / out per MTok | Thinking | Default effort | Context / max output |
|---|---|---|---|---|---|
| Claude Fable 5.2 | `claude-fable-5-2` | $8 / $40 | adaptive (always on) | high | 1M / 128K |
| Claude Opus 5.5 | `claude-opus-5-5` | $4 / $20 | adaptive (always on) | medium | 1M / 128K |
| Claude Sonnet 5.5 | `claude-sonnet-5-5` | $2 / $10 | adaptive | high | 1M / 128K |
| Claude Haiku 5.5 | `claude-haiku-5-5` | from $0.10 / $0.50 | adaptive | medium | 1M / 128K |
- "Every Claude model ID is a pinned snapshot, including the dateless IDs."
- "Extended thinking is the manual `thinking.type "enabled"` + `budget_tokens` mode on earlier models… not accepted on later models." → don't send thinking budgets. Use effort.
- Prompt cache reads cost 10 % of base input (5 % on Opus 5.5 and Sonnet 5.5).

## Agent frontmatter `model` → API model ID (one config file, `_lib/models.ts`)
| Frontmatter | API ID |
|---|---|
| `opus`, `inherit`, missing | `claude-opus-5-5` |
| `sonnet` | `claude-sonnet-5-5` |
| `haiku` | `claude-haiku-5-5` |
| `fable` | `claude-fable-5-2` |
| a full `claude-…` ID | only if it's on the allow-list |
Review this map whenever the models overview changes.

## Effort (quotes)
- Set `output_config.effort` on the request.
- `low`: "Most efficient… Simpler tasks that need the best speed and lowest costs, such as subagents."
- `xhigh`: "Extended capability for long-horizon work". `max`: "Absolute maximum capability with no constraints on token spending". Not every model supports both, so check the table on the effort page.
- "Start with `high`. Most of the gain in capability is already present at `high`."
- Console default: the agent file's `effort`, else the model default. Chat replies may use `medium`; change jobs `high`.
