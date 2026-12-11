# 02 · Routing handoffs from expert reports

**What good looks like:** experts can't call or message each other. They have no `Agent` tool, and subagents don't get `AskUserQuestion`. Every report ends with `Needs:` lines in the form `agent — what — why`, or `Needs: none`. The orchestrator turns those lines into actions:
- **Brief** another expert. Briefs that come out of the same round are sent together in one message, so they run in parallel.
- **Ask the lead.** This is the only place approvals go. A Need that asks an *agent* to approve or merge is rerouted to the lead, because only the lead approves (CLAUDE.md, D-003).
- **Close** the task.
- **Error** when the report is missing its Needs line or names an agent that doesn't exist.

Sources:
- Claude Code subagents: chaining ("Each subagent completes its task and returns results to Claude, which then passes relevant context to the next subagent"); tools removed from subagents include `AskUserQuestion`. <https://code.claude.com/docs/en/sub-agents>
- Orchestrator-workers: <https://www.anthropic.com/engineering/building-effective-agents>

## Files
- `reports/`: three sample reports. T4 (frontend) needs Wren and QA. T5 (QA) asks the lead to approve and asks for a WebKit run. T6 (security) has `Needs: none`.
- `route-needs.mjs`: the router. It reads `.claude/agents/` to know who exists.

## Run
```bash
node route-needs.mjs
```
Results when written (2026-12-11):
- Sample reports: 3 briefs (to Wren, QA and the Netlify engineer) to send in one message, 1 question for the lead ("approve the release and merge to main"), and T6 closed. Exit 0.
- A report with no Needs line, plus one naming `design-bot`: 2 errors, exit 1.
- `Needs: agent-console-engineer — approve proposal p-123 and merge to main — tests pass` becomes `ASK LEAD … [rerouted from agent-console-engineer: only the lead approves]`.
