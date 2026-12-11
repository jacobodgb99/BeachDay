# Building effective agents, and lessons from Anthropic's multi-agent research system

Sources:
- Building effective agents: <https://www.anthropic.com/engineering/building-effective-agents>
- How we built our multi-agent research system: <https://www.anthropic.com/engineering/multi-agent-research-system>

## Patterns (quotes, "Building effective agents")
- "Workflows are systems where LLMs and tools are orchestrated through predefined code paths." "Agents… dynamically direct their own processes and tool usage".
- "we recommend finding the simplest solution possible, and only increasing complexity when needed. This might mean not building agentic systems at all."
- **Prompt chaining:** "decomposes a task into a sequence of steps… You can add programmatic checks… on any intermediate steps". Our gates are the tests, axe, the secret scan and the security review.
- **Routing:** "classifies an input and directs it to a specialized followup task."
- **Parallelization:** "Sectioning: Breaking a task into independent subtasks run in parallel." (The other form is voting.)
- **Orchestrator-workers:** "a central LLM dynamically breaks down tasks, delegates them to worker LLMs, and synthesizes their results." This is our model.
- **Evaluator-optimizer:** "one LLM call generates a response while another provides evaluation and feedback in a loop." Example: Sable's design, then a QA contrast check, then a revision.
- "it's crucial for the agents to gain 'ground truth' from the environment at each step (such as tool call results or code execution)". "it's also common to include stopping conditions (such as a maximum number of iterations)".

## Delegation lessons (quotes, multi-agent research)
- "Each subagent needs an objective, an output format, guidance on the tools and sources to use, and clear task boundaries. Without detailed task descriptions, agents duplicate work, leave gaps, or fail to find necessary information."
- "Scale effort to query complexity… Simple fact-finding requires just 1 agent with 3-10 tool calls, direct comparisons might need 2-4 subagents with 10-15 calls each, and complex research might use more than 10 subagents with clearly divided responsibilities."
- Cost: "agents typically use about 4× more tokens than chat interactions, and multi-agent systems use about 15× more tokens than chats." Use parallel experts when the work really splits. A one-file fix goes to one expert, or to nobody.
- "Start evaluating immediately with small samples… A prompt tweak might boost success rates from 30% to 80%." (meta-agent-builder's evals)

## Beach Day brief template (every Agent call)
```
Objective: <one outcome, testable>
Context: <decision IDs, file paths, prior outputs — only what's needed>
Boundaries: you own <paths>; do not edit <paths>; read-only elsewhere
Sources/tools: <skills to apply, knowledge/<agent>/ files, official docs>
Output: ≤200-word report — what changed (paths), checks run + results, open risks,
        and a final line "Needs: <agent> — <what> — <why>" or "Needs: none"
Stop when: <done condition / max effort>
```
