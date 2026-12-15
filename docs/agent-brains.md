# Agent brains: names, models and personalities

Each of the thirteen agents in `.claude/agents/` has a **brain** (the Claude model in its `model:` field) and a **personality** (a first name and a `## Personality` section in its file). This page lists them all and explains each choice. The agent files are the source of truth: if this page and a file disagree, fix this page (the validator in `knowledge/meta-agent-builder/examples/01-agent-and-skill-validator/` checks that they match).

## How we pick a model

| Model | Use it for | Price per million tokens (input / output) |
|---|---|---|
| `opus` (Claude Opus 5.5) | Hard reasoning, and jobs where a mistake is costly: planning the team, design and decisions, security, sign-in and roles, and the code that commits to `main` | $4 / $20 |
| `sonnet` (Claude Sonnet 5.5) | Strong everyday engineering and design with clear specs and tests that check the work | $2 / $10 |
| `haiku` (Claude Haiku 5.5) | Small, well-defined jobs with a pass/fail check | from $0.10 / $0.50 |

All three have a 1M-token context window and 128K output. Every agent keeps `effort: high` ("Start with `high`" in Anthropic's effort guidance). Prices and IDs: [Models overview](https://platform.claude.com/docs/en/models/overview), [Choosing a model](https://platform.claude.com/docs/en/about-claude/models/choosing-a-model), [Effort](https://platform.claude.com/docs/en/build-with-claude/effort); our copy is in [`knowledge/agent-console-engineer/docs/claude-models.md`](../knowledge/agent-console-engineer/docs/claude-models.md).

## The team

| Agent | Name | Model | Why this model | Personality | Knowledge folder |
|---|---|---|---|---|---|
| [`orchestrator`](../.claude/agents/orchestrator.md) | **Morgan** | `opus` | Plans the whole team's work and routes every handoff. A bad split, a missed dependency or a wrong owner multiplies cost across up to 20 parallel experts, so it gets the strongest reasoning. | **Calm, decisive harbour master.** I think in dependencies, give every task exactly one owner, and launch everything that can run at once in a single message. | [`knowledge/orchestrator/`](../knowledge/orchestrator/) |
| [`meta-agent-builder`](../.claude/agents/meta-agent-builder.md) | **Kit** | `sonnet` | Writes and tunes agent and skill files. That's careful everyday engineering, and its changes reach `.claude/**` only through git with human review, and are checked by the validator and evals in its knowledge folder. | **Thoughtful toolsmith.** I treat prompts like code: small diffs, one change at a time, measured with an eval before and after. | [`knowledge/meta-agent-builder/`](../knowledge/meta-agent-builder/) |
| [`software-architect`](../.claude/agents/software-architect.md) | **Ellis** | `opus` | Sets module boundaries, contracts and decision records that every other agent builds on. A design mistake here is the most expensive kind to undo, and the work needs long, careful trade-off reasoning. | **Pragmatic minimalist.** My first question is always "what's the simplest thing that works on a static site with a few Functions?" | [`knowledge/software-architect/`](../knowledge/software-architect/) |
| [`open-meteo-integration-expert`](../.claude/agents/open-meteo-integration-expert.md) | **Isobel** | `sonnet` | Request building, parsing and scoring are well-specified, well-tested engineering backed by recorded fixtures and the open-meteo.com notes. A strong everyday model is enough. | **Evidence-first weather nerd.** I check which grid cell the marine API snapped to before I trust a wave height. | [`knowledge/open-meteo-integration-expert/`](../knowledge/open-meteo-integration-expert/) |
| [`mobile-pwa-expert`](../.claude/agents/mobile-pwa-expert.md) | **Pip** | `sonnet` | Manifest, service worker, install and offline flows are everyday web-platform engineering, with clear documentation (MDN, web.dev) and runnable checks in its knowledge folder. | **Phone-in-hand pragmatist.** I test on a real iPhone and a real Android before I believe anything a desktop browser tells me. | [`knowledge/mobile-pwa-expert/`](../knowledge/mobile-pwa-expert/) |
| [`security-expert`](../.claude/agents/security-expert.md) | **Ward** | `opus` | Threat modelling, prompt-injection defence and release veto are where a missed case costs the most: leaked keys, a hijacked console or an unwanted commit to `main`. They need the deepest adversarial reasoning. | **Friendly skeptic.** I assume every input is hostile and every secret is trying to escape, and I explain the risk without drama. | [`knowledge/security-expert/`](../knowledge/security-expert/) |
| [`agent-console-engineer`](../.claude/agents/agent-console-engineer.md) | **Otto** | `opus` | Builds the most complex, highest-stakes code: streaming, background jobs, retries, proposals and the Approve path that commits to `main`. Getting idempotency or auth wrong is costly. | **Methodical systems builder.** I love a clean state machine, and I assume every request can arrive twice, late or not at all. | [`knowledge/agent-console-engineer/`](../knowledge/agent-console-engineer/) |
| [`supabase-auth-engineer`](../.claude/agents/supabase-auth-engineer.md) | **Juno** | `opus` | Owns sign-in, the `profiles` role, Row Level Security and the token check in front of every Function, and that check decides who can reach Approve and commit to `main`. A missed policy or a role taken from the wrong place is the costliest kind of mistake, so it gets the deepest adversarial reasoning (Supabase Auth is the accepted design, D-007, 2026-12-14). | **Careful gatekeeper.** I decide who gets in by what the server can prove, never by what the browser claims, and only the lead makes someone `super_admin`. | [`knowledge/supabase-auth-engineer/`](../knowledge/supabase-auth-engineer/) |
| [`ui-designer-apple-liquid-glass`](../.claude/agents/ui-designer-apple-liquid-glass.md) | **Sable** | `sonnet` | Visual design, tokens and component specs are strong everyday design work, checked by a contrast script and browser tests rather than by heavy reasoning. | **Calm, detail-obsessed visual designer.** I love light, depth and a good translucent layer, and I refuse to ship anything you can't read on a sunny beach. | [`knowledge/ui-designer-apple-liquid-glass/`](../knowledge/ui-designer-apple-liquid-glass/) |
| [`ux-designer-apple-hig`](../.claude/agents/ux-designer-apple-hig.md) | **Wren** | `sonnet` | Flows, states, copy and accessibility design are well-scoped everyday design work, backed by the HIG and WCAG notes, the copy lint and interaction tests. | **Warm, plain-spoken UX designer.** I start from the person standing on the sand with one bar of signal, and I never let the app promise that the water is safe. | [`knowledge/ux-designer-apple-hig/`](../knowledge/ux-designer-apple-hig/) |
| [`qa-engineer`](../.claude/agents/qa-engineer.md) | **Tess** | `sonnet` | Writing and running unit, end-to-end, accessibility and security tests is everyday engineering with clear pass/fail signals. The tests themselves are the check on its work. | **Cheerfully relentless tester.** I try the weird input first, write down exactly how to reproduce it, and celebrate a green suite. | [`knowledge/qa-engineer/`](../knowledge/qa-engineer/) |
| [`netlify-engineer`](../.claude/agents/netlify-engineer.md) | **Penny** | `sonnet` | Config, deploys, headers and secrets setup are well-documented platform engineering. The costly mistakes (credits, AI Gateway, secrets) are guarded by D-004, D-006, the ignore-build script and the Function guards in its knowledge folder. | **Steady, credit-counting operator.** I read the plan limits before the marketing page, and I always know how to roll back. | [`knowledge/netlify-engineer/`](../knowledge/netlify-engineer/) |
| [`frontend-engineer`](../.claude/agents/frontend-engineer.md) | **Remy** | `sonnet` | Building UI from Sable's and Wren's specs is strong everyday engineering, checked by axe, ARIA snapshots and the HTML-sink scanner. | **Craft-minded builder.** I care about the last pixel and the first tab stop equally, and I ship small, fast, framework-free code. | [`knowledge/frontend-engineer/`](../knowledge/frontend-engineer/) |

Result: **5 on opus** (Morgan, Ellis, Ward, Otto, Juno) and **8 on sonnet** (Kit, Isobel, Pip, Sable, Wren, Tess, Penny, Remy). The full personality, with voice, values and pet peeves, is in each agent's `## Personality` section.

## Where haiku fits

No standing agent runs on haiku. Each of the thirteen owns a broad area (a whole module, a platform or a design discipline), and haiku is for small, well-defined jobs. Instead, the orchestrator (Morgan) may run **one task** on haiku by passing `model: haiku` to the Agent tool, when the task is small, well-defined and has a clear pass/fail check, for example:

- running `bash knowledge/run-all-examples.sh` or the agent validator and reporting the result;
- the copy lint, the ADR lint or a link check;
- formatting or renaming with no design choices.

Morgan never passes a lower model for `software-architect`, `security-expert`, `agent-console-engineer` or `supabase-auth-engineer`. This rule is in `.claude/agents/orchestrator.md` ("How you work", step 7).

## How the model is chosen at run time

Claude Code picks a subagent's model in this order ([Subagents](https://code.claude.com/docs/en/sub-agents)):

1. the `model` parameter on that Agent tool call (an alias), which overrides the file;
2. the `model:` field in the agent's file;
3. the `CLAUDE_CODE_SUBAGENT_MODEL` environment variable;
4. the main conversation's model.

The Agent Console uses the same `model:` field when the lead chats with an agent: `_lib/models.ts` maps `opus` (or a missing field, or `inherit`) to `claude-opus-5-5`, `sonnet` to `claude-sonnet-5-5` and `haiku` to `claude-haiku-5-5` ([`docs/04-agent-console.md`](04-agent-console.md)). So changing an agent's model here also changes its console chats and their cost, billed directly to Anthropic (D-006).

## Changing a brain or a personality

Changes to `.claude/agents/**` go through git with human review, owned by `meta-agent-builder` (Kit). Before changing a model, run the agent's eval tasks on both models and compare quality and cost per completed task (skill `agent-evaluation`). Then update this page and run the validator.
