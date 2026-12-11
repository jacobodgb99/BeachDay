---
name: agent-design
description: "Write and maintain Claude Code subagent files in .claude/agents/ for Beach Day: frontmatter fields, least-privilege tools, models and effort, personalities, non-overlapping roles and skill wiring. Use when adding, changing or reviewing an agent definition."
---

# Agent design (K2)

Owner: meta-agent-builder. Shared by: orchestrator, agent-console-engineer.

## File format (Claude Code subagents)
- Markdown with YAML frontmatter in `.claude/agents/<name>.md`; the body is the system prompt.
- Required: `name` (lowercase, hyphens, no `:`), `description` (when to delegate to it; write it as "Use for …").
- Used in this project: `model` (`opus`, `sonnet`, `haiku`, `fable` or `inherit`), `effort`, `tools`, `color`, `skills`.
- Brains and personalities: opus for hard reasoning and costly mistakes, sonnet for everyday engineering and design, haiku for small, well-defined jobs. Every agent has a `## Personality` starting "I'm **Name**". Keep `docs/agent-brains.md` in step with the files; the validator checks it.
- `skills:` preloads the **full** skill content at start-up (not just the description). List only skills the agent really uses; each must exist in `.claude/skills/<name>/SKILL.md` and must not set `disable-model-invocation`.
- Don't invent frontmatter keys. Unknown keys are ignored, so a typo silently does nothing.
- Body convention (Agent Console reads it): first section is `## Personality` (one or two sentences), then `## Role`, `## You own`, `## How you work`, `## Handoffs`.

## Least privilege
- Give only the tools the role needs. Reviewers get read-only tools.
- **Only the orchestrator has the `Agent` tool.** Experts have neither `Agent` nor `SendMessage`, so every handoff goes through the orchestrator.
- Keep expert tools within what background subagents can use (Read, Grep, Glob, Bash, Edit, Write, WebFetch, WebSearch, TodoWrite).

## Roles
- One owner per path (roster §1). If two agents would edit the same file, fix the roles first.
- Changes to `.claude/**` go through git with human review, never through the console (path deny-list, doc 04 §5.4).
