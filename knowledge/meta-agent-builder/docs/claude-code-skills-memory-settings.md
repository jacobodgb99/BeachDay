# Skills, CLAUDE.md memory and settings (Claude Code docs)

Sources:
- Skills: <https://code.claude.com/docs/en/skills>
- Memory (CLAUDE.md): <https://code.claude.com/docs/en/memory>
- Settings: <https://code.claude.com/docs/en/settings>

## Skills (quotes)
- "Every skill needs a `SKILL.md` file with two parts: YAML frontmatter between `---` markers that tells Claude when to use the skill, and markdown content with the instructions".
- Project location: `.claude/skills/<skill-name>/SKILL.md`, "Sessions in this repository… Commit it".
- `name`: "Command name shown in the `/` menu. Defaults to the directory name."
- `description` (recommended): "What the skill does and when to use it. Claude uses this to decide when to apply the skill… Put the key use case first: the combined `description` and `when_to_use` text is truncated at 1,536 characters".
- `disable-model-invocation: true` stops Claude from invoking a skill on its own (for task skills such as deploys).
- `context: fork` runs a skill in a subagent.

## CLAUDE.md (quotes)
- "Claude treats CLAUDE.md files and auto memory as context. They aren't enforced configuration. To block an action regardless of what Claude decides, use a PreToolUse hook instead." Our hard rules (allow-list, approve) are enforced in **server code**, not just in prompts.
- "The more specific and concise your instructions, the more consistently Claude follows them."
- "**Size**: target under 200 lines per CLAUDE.md file. Longer files consume more context and reduce adherence."
- "**Consistency**: if two instructions contradict each other, Claude may pick one arbitrarily."
- Imports: "`@path/to/import` syntax… Relative paths resolve relative to the file containing the import… maximum depth of four hops."

## Settings
- Claude Code reads settings from user, project and local JSON files, plus managed settings from the organization, each with its own scope. Managed settings can't be overridden by your own files (run `/status` to see them).
- `.claude/settings.json` is a protected path for Beach Day: it changes through git with human review, never through the console (CLAUDE.md rules).
