# 01 · A parallel plan that's checked before anyone starts

**What good looks like:** the orchestrator writes the plan as data: tasks, each with **one owner**, the files it will write, its dependencies and its Definition-of-Done checks. A script checks the plan against the real team (`.claude/agents/`) and the ownership table in `CLAUDE.md`, then prints the **waves**: groups of tasks with no unmet dependencies that are launched together in one message. Briefs follow the delegation template from Anthropic's multi-agent research write-up: objective, context, boundaries, sources, output format and stop condition.

Sources:
- Claude Code subagents: parallel runs, chaining, "at least 20 subagents can run at once", nesting depth. <https://code.claude.com/docs/en/sub-agents>
- "Each subagent needs an objective, an output format, guidance on the tools and sources to use, and clear task boundaries." <https://www.anthropic.com/engineering/multi-agent-research-system>
- Orchestrator-workers and sectioning: <https://www.anthropic.com/engineering/building-effective-agents>

## Files
- `plan.json`: "Add Hollywood Beach and an hourly wave chart", 7 tasks for 7 experts.
- `validate-plan.mjs`: checks owners, ownership (the most specific glob wins, so `src/ui/tokens.css` belongs to Sable even though `src/ui/**` is the frontend's), the DAG (cycles), DoD presence, and same-wave write clashes. Prints the waves.
- `briefs-wave-1.md`: the three briefs sent together in wave 1.

## Run
```bash
node validate-plan.mjs
```
Results when written (2026-12-11):
- `plan.json` passes with 4 waves:
  - wave 1: T1, T2, T3 in parallel
  - wave 2: T4
  - wave 3: T5, T6 in parallel
  - wave 4: T7
- A broken plan (frontend writing `tokens.css`, a T1↔T5 cycle, and an unknown owner `design-bot` with no DoD) fails with 4 errors, exit 1.
- A plan where T3 and a new T9 both write `tokens.css` in wave 1 fails with `wave 1: T3 and T9 both write src/ui/tokens.css`.

## Why waves
Running everything at once causes clashes and wasted work. Running everything in order wastes time. Waves give the most parallelism the dependencies allow. Only the deploy (T7) is batched last, because each production deploy costs 15 of the 300 monthly credits (D-004).
