# 01 · An agent file, a skill file, and a validator for both

**What good looks like:**
- **Agent file** (`sample/.claude/agents/release-notes-writer.md`): the required `name` and `description` (the description says what the agent does *and when to use it*), least-privilege `tools` (no `Agent`), preloaded `skills` that exist, a `## Personality` that starts "I'm **Name**", a **"Before you answer"** section pointing at its `knowledge/` folder, a role with its *why*, owned paths, workflow steps, and a report format that ends with Needs.
- **Skill file** (`sample/.claude/skills/release-notes/SKILL.md`): a `description` that leads with the use case and says when to use it, short numbered steps, and an `<example>` block.
- **Validator** (`validate-agents.mjs`): parses the YAML frontmatter (with the `yaml` package) and checks both the Claude Code rules and the Beach Day conventions.

Sources:
- Subagents (frontmatter table; `name` required, no `:`; `description` required; "If you omit `Agent` from the `tools` list entirely, the agent can't spawn any subagents"; skills "up to the first 32 distinct names"): <https://code.claude.com/docs/en/sub-agents>
- Skills (`SKILL.md`; description "truncated at 1,536 characters"): <https://code.claude.com/docs/en/skills>
- Prompting best practices (clear, direct, give the why, examples in `<example>` tags, no aggressive "CRITICAL/MUST"): <https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices>

## Checks
| Check | Why |
|---|---|
| `name` present, no `:`, equals the filename, unique | docs (required, `:` reserved); our convention |
| `description` present | docs: "When Claude should delegate to this subagent" |
| `tools` listed, all known, `Agent` only on the orchestrator | least privilege; routing goes through the orchestrator |
| every `skills:` entry has `.claude/skills/<s>/SKILL.md`; at most 32 | docs preload limit |
| skill description present, at most 1,536 chars with `when_to_use`, folder equals `name` | docs truncation |
| `## Before you answer` points to `knowledge/<name>/` and says "prefer it over memory"; that folder has non-empty `docs/` and `examples/` | this request |
| report format includes a Needs field; agent listed in `docs/expert-roster.md` | team conventions |
| `model` is `opus`, `sonnet`, `haiku`, `fable` or `inherit` | docs (aliases accepted by `model`); our convention: aliases, not pinned IDs |
| `## Personality` starts `I'm **Name**`; each first name is used once | agent brains request |
| `docs/agent-brains.md` has a row per agent whose name and model match the file | keeps the brains table honest |

## Run
From `knowledge/`:
```bash
node meta-agent-builder/examples/01-agent-and-skill-validator/validate-agents.mjs meta-agent-builder/examples/01-agent-and-skill-validator/sample
```
```bash
node meta-agent-builder/examples/01-agent-and-skill-validator/validate-agents.mjs
```
Results when written (2026-12-11):
- The sample passes: 1 agent, 1 skill, 0 errors.
- The real repo, **before** the "Before you answer" sections were added: 12 errors, one per agent, exit 1.
- The real repo **after** (12 agents at the time): `12 agents, 32 skills, 0 errors, 1 warnings` (the orchestrator reports to the lead and has no "Report format" section). Exit 0.
- After the brains checks were added (still 12 agents then): still `12 agents, 32 skills, 0 errors, 1 warnings`. Breaking it on purpose (`model: gpt` in `qa-engineer.md`, `sonnet` for Ward in the table) gave 3 errors and exit 1.
- After `supabase-auth-engineer` (Juno) and three auth skills were added (D-007, now Accepted): `13 agents, 35 skills, 0 errors, 1 warnings` (the same orchestrator warning). Re-run 2026-12-14 after the skills and roster were brought in line with the auth design: unchanged.
