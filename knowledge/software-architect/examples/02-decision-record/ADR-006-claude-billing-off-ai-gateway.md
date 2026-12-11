# ADR-006: Bill Claude usage directly to Anthropic, not through Netlify AI Gateway

- **Status:** Proposed (example record written by the software architect; only the project lead can accept it into `docs/decisions.md`)
- **Date:** 2026-12-11
- **Deciders:** project lead (accepts), software architect (drafts), netlify-engineer and security-expert (review)
- **Related:** D-001 (static + Functions), D-004 (Netlify Free plan, 300 credits, hard cap)

## Context
The Agent Console calls the Claude API from Netlify Functions. Netlify's docs say that on credit-based plans "the environment variables necessary to use common AI model providers are automatically set without any further configuration, unless you want to provide your own API keys". For Anthropic these are `ANTHROPIC_API_KEY` and `ANTHROPIC_BASE_URL`, which the Anthropic SDK reads automatically. Gateway usage is billed in Netlify credits: 180 credits per US dollar. The Free plan has 300 credits a month, and reaching the cap pauses **all** sites.

So with no key of our own, about **$1.67** of Claude usage would use up the month's credits and take the forecast app offline, along with the console.

## Options
| Option | Cost visibility | Risk to the public app | Effort |
|---|---|---|---|
| A. Use the gateway defaults | Netlify credits | **High**: credit cap pauses every site | none |
| B. Our own `ANTHROPIC_API_KEY`; `ANTHROPIC_BASE_URL` unset and asserted unset | Anthropic console, with its own spend limit | none from Claude usage | small |
| C. Disable Netlify AI features for the team and use our own key | Anthropic console | none | small, but a team-wide setting |

## Decision (proposed)
**B, with C as a backup.** Set our own `ANTHROPIC_API_KEY` in Netlify environment variables (Netlify docs: "Netlify does not override these keys" when we set our own). Every Claude-calling Function asserts at startup that `ANTHROPIC_BASE_URL` is unset and fails closed if it's set. Set a monthly spend limit in the Anthropic console.

## Consequences
- Claude costs move to Anthropic billing, with its own limit. Netlify credits are spent only on deploys and Function usage.
- One more secret to rotate (the secrets-management skill covers rotation).
- The guard is code, so it's tested: `knowledge/netlify-engineer/examples/02-function-guards` (500 when the base URL is set or the key is missing).
- If the lead later wants gateway features (for example one bill), revisit this together with D-004's credit budget.

## Sources
- Netlify AI Gateway overview: <https://docs.netlify.com/build/ai-gateway/overview/>
- Netlify: how credits work: <https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/>
- Netlify Functions environment variables: <https://docs.netlify.com/build/functions/environment-variables/>
- Notes: `knowledge/netlify-engineer/docs/environment-variables-and-ai-gateway.md`

## Review checklist
- [ ] netlify-engineer: the guard is in every Claude-calling Function; the variable is set in the Netlify UI
- [ ] security-expert: key scope and rotation; no key in `dist/` (scan)
- [ ] project lead: accept, amend or reject; if accepted, copy into `docs/decisions.md` as D-006
