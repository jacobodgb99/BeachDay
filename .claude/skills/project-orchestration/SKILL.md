---
name: project-orchestration
description: "Plan and run Beach Day work across the expert agents: break goals into tasks, order dependencies, run independent experts in parallel, route handoffs, track status and apply the Definition of Done. Use when planning a feature, splitting work between agents or deciding whether something is done."
---

# Project orchestration (K1)

Owner: orchestrator. Shared by: software-architect, meta-agent-builder.

## Plan
1. Restate the goal and the acceptance criteria in one or two sentences.
2. Split into tasks that each have **one owner agent** (see the owned paths in `docs/expert-roster.md` §1).
3. Mark dependencies. Tasks with no dependency between them **run in parallel**; the rest run in order.
4. Pick the phase (roster §4) and its exit criteria.

## Run
- Launch independent experts **in the same turn** (several Agent calls at once). Give each a self-contained brief: goal, owned paths, inputs (file paths, earlier results), constraints (decisions D-001…D-005), expected output.
- Experts never talk to each other. When one needs another, it says so in its report; **you** pass the result on to the next agent.
- Security-relevant work (console, Functions, auth, secrets, headers) always gets a `security-expert` review before it is called done.
- Batch changes that will be approved in the console into as few proposals as possible: every Approve is a 15-credit production deploy (D-004).

## Track
Keep a short task board in `docs/plan/` (or the TodoWrite list): task · owner · status (todo/doing/blocked/review/done) · link to result.

## Done
A task is done only when it meets `docs/05-testing-and-accessibility.md` §3 (Definition of Done): tests written and green, axe clean for UI, docs updated, security review where needed, no secrets. The human project lead approves every commit made through the console.
