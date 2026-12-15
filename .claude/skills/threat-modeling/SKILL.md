---
name: threat-modeling
description: "Threat-model and security-review Beach Day, especially the Agent Console: assets, attackers, trust boundaries, abuse cases, and release go/no-go. Use when designing or reviewing any change to Functions, auth, secrets, headers, the console or the approve flow, and before every release."
---

# Threat modelling and security review (S1)

Owner: security-expert (has a **release veto**). Shared by: software-architect, agent-console-engineer, netlify-engineer. Full model: `docs/security/threat-model.md` (TH-01…TH-22) and `docs/security/console-rules.md`; console context in `docs/04-agent-console.md` §5.1.

## Assets
Claude API key, GitHub PAT (write to `main`), the lead's account and Supabase session (access and refresh token), the `super_admin` role row, the Netlify credit budget, the integrity of the public app (and of service workers on users' phones), users' trust in safety advice.

## Main threats → controls
| Threat | Control |
|---|---|
| Stranger or ordinary signed-up user uses the console | Supabase token and `super_admin` role checked on every `/api/*` (401/403), fail closed (503), Supabase Auth rate limits (D-007, Accepted 2026-12-14) |
| Role escalation | role only in `public.profiles`, no client write, never read from metadata or claims; RLS tests |
| Forged token / secret key exists | JWKS + ES256 `alg`/`iss`/`aud`/`role`/`sub`/real `session_id` checks; no secret key anywhere, fail-closed env guard, `dist/` scan |
| Token theft or replay | strict CSP, no HTML sinks; 900 s expiry; re-auth, `getUser()` and diff hash at Approve |
| Open redirect on sign-in | exactly two Redirect URLs, no wildcard, PKCE, `safeNext` |
| Approved agent code on the console's origin | narrowed allow-list, review; own origin for the console recommended (TH-11) |
| Key/token leaks to browser or repo | Functions only, no `VITE_` secrets, our `dist/` secret scan |
| Prompt injection makes an agent write malicious code | model can't commit; path allow-list/deny-list re-checked at approve; human reviews the diff |
| Approve from a Deploy Preview | `context.deploy.context === "production"` guard and `CONSOLE_COMMITS_ENABLED` |
| Double approve / job retries / diff swapped after review | ETag-conditional writes, diff-hash binding, job MAC |
| Spend or credit exhaustion | token budget, job caps, credit budget (D-004) |
| XSS via model or API text | `textContent`, strict CSP |
| Unsafe advice | never "safe to swim", NWS link (D-002) |

## Review checklist
Who can call it? What secret does it touch? What if the input is hostile? What if it runs twice? What does it cost? Is it logged without secrets? Tests for the abuse case exist?

## Verdict
Write findings as: severity (blocker/high/medium/low), file:line, risk, fix. Any blocker = no release.
