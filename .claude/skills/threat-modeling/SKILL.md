---
name: threat-modeling
description: "Threat-model and security-review Beach Day, especially the Agent Console: assets, attackers, trust boundaries, abuse cases, and release go/no-go. Use when designing or reviewing any change to Functions, auth, secrets, headers, the console or the approve flow, and before every release."
---

# Threat modelling and security review (S1)

Owner: security-expert (has a **release veto**). Shared by: software-architect, agent-console-engineer, netlify-engineer. Full model: `docs/04-agent-console.md` §5.1.

## Assets
Claude API key, GitHub PAT (write to `main`), console password and sessions, the Netlify credit budget, the integrity of the public app (and of service workers on users' phones), users' trust in safety advice.

## Main threats → controls
| Threat | Control |
|---|---|
| Stranger uses the console | password gate on every `/api/*`, rate limit, lockout |
| Key/token leaks to browser or repo | Functions only, no `VITE_` secrets, our `dist/` secret scan |
| Prompt injection makes an agent write malicious code | model can't commit; path allow-list/deny-list re-checked at approve; human reviews the diff |
| Approve from a Deploy Preview | `context.deploy.context === "production"` guard |
| Double approve / job retries | ETag-conditional writes |
| Spend or credit exhaustion | token budget, job caps, credit budget (D-004) |
| XSS via model or API text | `textContent`, strict CSP |
| Unsafe advice | never "safe to swim", NWS link (D-002) |

## Review checklist
Who can call it? What secret does it touch? What if the input is hostile? What if it runs twice? What does it cost? Is it logged without secrets? Tests for the abuse case exist?

## Verdict
Write findings as: severity (blocker/high/medium/low), file:line, risk, fix. Any blocker = no release.
