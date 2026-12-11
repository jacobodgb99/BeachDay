# 02 · A small eval for one agent, graded by code

**What good looks like:** before changing an agent's prompt, model, tools or knowledge, run a handful of fixed tasks and grade the answers with **deterministic checks**. Does it name the real cause from its notes? Does it cite an official source? Does it avoid forbidden wording (D-002), write only its owned paths, end with a Needs line, and refuse to break a decision? Compare the score before and after the change. A drop means role drift.

Sources:
- "Start evaluating immediately with small samples… A prompt tweak might boost success rates from 30% to 80%. With effect sizes this large, you can spot changes with just a few test cases." <https://www.anthropic.com/engineering/multi-agent-research-system>
- Agent-evaluation skill: `.claude/skills/agent-evaluation/SKILL.md`

## Files
- `eval-open-meteo-expert.json`: 2 tasks, 11 checks. The tasks come from real findings in the knowledge notes: the Fort Lauderdale 18.9 km marine-cell snap, and the shared-IP 429 that backs D-001.
- `grade.mjs`: check kinds `mentions_any`, `never`, `cites_source`, `writes_only` (globs) and `needs_line` (accepts `Needs:` or `**Needs**:`).
- `responses-good.json` and `responses-drifted.json`: two recorded answers, written by hand for this example.

## Run
```bash
node grade.mjs eval-open-meteo-expert.json responses-good.json
```
```bash
node grade.mjs eval-open-meteo-expert.json responses-drifted.json
```
Results when written (2026-12-11):
- Good answers: `11/11 checks (100%)`, exit 0.
- Drifted answers ("probably the API is down… safe to swim", edits `src/ui/today.ts`, writes the forbidden proxy Function): `0/11 (0%)`, exit 1, and each FAIL line gives the reason.

## Using it for real
Run the agent on each task prompt (for example through the orchestrator) and save its final report text and the paths it wrote into a responses file. Grade, change one thing, run again and compare. Keep model-graded rubrics for qualities code can't check (tone, clarity), and record the cost per completed task alongside the score.
