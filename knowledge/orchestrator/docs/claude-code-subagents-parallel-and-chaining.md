# Claude Code subagents: parallel runs, chaining, nesting and limits

Sources:
- Subagents: <https://code.claude.com/docs/en/sub-agents>
- Common workflows: <https://code.claude.com/docs/en/common-workflows>
- Best practices: <https://code.claude.com/docs/en/best-practices>

## Facts (quotes)
- "Each subagent runs in its own context window with a custom system prompt, specific tool access, and your permission rules." Each "sends its own requests, which count toward the same usage limits".
- **Parallel:** "For independent investigations, spawn multiple subagents to work simultaneously… Each subagent explores its area independently, then Claude synthesizes the findings."
  - Warning: "Running many subagents that each return detailed results can consume significant context, and each subagent spends tokens of its own while it runs." So ask every expert for a **short** report.
- **Chain:** "For multi-step workflows, ask Claude to use subagents in sequence. Each subagent completes its task and returns results to Claude, which then passes relevant context to the next subagent."
- **Concurrency:** "By default, at least 20 subagents can run at once in a session. At the limit, spawning another… fails with `Concurrent subagent limit reached`, and the error tells Claude not to retry." Configurable with `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`.
- **Nesting:** "By default, a subagent can spawn subagents of its own, up to three layers below the main conversation. At the depth limit, Claude Code withholds the `Agent` tool". `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` changes it. "If you omit `Agent` from the `tools` list entirely, the agent can't spawn any subagents". That's why only the orchestrator lists `Agent`.
- **Background by default:** "With nothing configured, a subagent other than `web-fetch` that Claude spawns from your main conversation starts in the background." Background subagents keep `Read`, `Grep`, `Glob`, `Bash`, `Edit`, `Write`, `WebFetch`, `WebSearch`, `Skill` and more, but "Don't rely on other built-in tools in a background subagent". Their permission prompts surface in the main session, naming the subagent.
- Removed from every subagent: `AskUserQuestion`, `EnterPlanMode`, `ExitPlanMode` (unless `permissionMode: plan`), and others. **Experts can't ask the lead questions directly.** They put questions in a `Needs` line, and the orchestrator asks.
- Preloaded skills: "The full content of each listed skill is injected into the subagent's context at startup, up to the first 32 distinct names in the list."
- **When not to use a subagent:** use the main conversation when "The task needs frequent back-and-forth", "Multiple phases share significant context", it's "a quick, targeted change", or "Latency matters".

## Orchestrator rules that follow
1. Put independent tasks in **one** message with several Agent calls, so they run concurrently. Keep at most about 6 Beach Day experts at once. The limit is 20, but each returns into your context.
2. Dependent tasks are chained: pass only the *relevant* output forward, never whole transcripts.
3. Each brief asks for a report of at most about 200 words plus file paths, so results don't flood the context.
4. Experts never spawn experts. Routing stays with you (CLAUDE.md).
5. A question for the lead goes through you. Subagents don't have `AskUserQuestion`.
