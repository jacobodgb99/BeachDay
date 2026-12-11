# Prompting best practices for agent bodies (Claude docs)

Source: <https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices>

## Quotes to apply when writing or editing an agent
- **Clear and direct:** "Claude responds well to clear, explicit instructions… If you want Claude to do more than the task strictly requires, explicitly request it". "Think of Claude as a brilliant but new employee who lacks context on your norms and workflows." **Key test:** "Show your prompt to a colleague with minimal context on the task and ask them to follow it. If they'd be confused, Claude will be too."
- **Give the why:** "Providing context or motivation behind your instructions, such as explaining to Claude why such behavior is important, can give Claude more information about your goals". So write "Never say 'safe to swim' — the app can't know water conditions and D-002 forbids it", not just "NEVER say safe".
- **Examples:** "Examples are one of the most reliable ways to steer Claude's output format, tone, and structure." "Wrap examples in `<example>` tags". "Include 3–5 examples for best results." Our `knowledge/<agent>/examples/` play this role.
- **XML tags** "help Claude parse complex prompts unambiguously, especially when your prompt mixes instructions, context, examples, and variable inputs."
- **Role:** "Setting a role in the system prompt focuses Claude's behavior and tone for your use case. Even a single sentence makes a difference".
- **Don't shout:** "If your prompts were designed to reduce undertriggering on tools or skills, these models might now overtrigger. The fix is to soften any aggressive language. Where you might have said 'CRITICAL: You MUST use this tool when…,' you can use more normal prompting such as 'Use this tool when…' instead." Also: "Instructions such as 'If in doubt, use [tool]' cause overtriggering." "Use effort as a fallback."
- **Subagents:** "Claude's latest models orchestrate subagents natively." Watch for overuse; the guide's sample: "Use subagents when tasks can run in parallel, require isolated context, or involve independent workstreams that don't need to share state. For simple tasks, sequential operations, single-file edits, or tasks where you need to maintain context across steps, work directly rather than delegating."
- **Grounding:** sample prompt "Never speculate about code you have not opened… Make sure to investigate and read relevant files BEFORE answering". This is the basis of each agent's "Before you answer" section.
- **Tests:** "Claude can sometimes focus too heavily on making tests pass at the expense of more general solutions". Ask for general solutions, and never special-case tests.

## Checklist for an agent body
1. One-sentence role, then why the role exists.
2. "Before you answer": read `knowledge/<name>/` (docs and examples) and prefer it over memory.
3. Owned paths, and what to do when work crosses them (the `Needs:` line).
4. Workflow steps with the *why*. Calm wording, no ALL-CAPS mandates.
5. Definition of Done, checked by running something.
6. Report format (at most about 200 words, paths, checks, risks, `Needs:`).
