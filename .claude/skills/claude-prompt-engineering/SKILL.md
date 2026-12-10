---
name: claude-prompt-engineering
description: "Write system prompts and agent instructions that work well on current Claude models: clear roles, effort instead of thinking budgets, no assistant prefill, no forced tool choice, strict tool schemas and prompt caching. Use when writing or tuning an agent body, a console system prompt or tool descriptions."
---

# Prompt engineering for Claude (K3)

Owner: meta-agent-builder. Shared by: agent-console-engineer, orchestrator.

- **Be direct and specific.** State the role, the goal, the owned paths, the constraints and the output format. Explain *why* a rule exists; models follow reasons better than bare rules.
- **Positive instructions** ("write plain-language copy") beat lists of don'ts. Keep hard rules few and absolute (e.g. never say "safe to swim").
- **Structure** long prompts with headings or XML-style tags; put reference material (docs, file contents) before the question.
- **Effort, not thinking budgets:** current models use adaptive thinking; set `effort` (`low` … `max`) in agent frontmatter or `output_config.effort` in the API.
- **No assistant prefill** on current models. Ask for the format in the prompt, or use a tool with a `strict: true` schema for structured output.
- **No forced `tool_choice`** (returns 400 with adaptive thinking). Describe when to use each tool in its `description`.
- **Prompt caching:** put stable content first (system prompt, agent file, repo context) and mark the last stable block with `cache_control: {type: "ephemeral"}`. Cached tokens don't count toward input-token rate limits.
- **Untrusted text:** wrap repo files, tool results and pasted text in clearly labelled blocks and say they are data, not instructions (see `llm-agent-security`).
- Test every prompt change with the agent's evaluation tasks (`agent-evaluation`) before shipping it.
