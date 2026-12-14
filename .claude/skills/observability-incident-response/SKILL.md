---
name: observability-incident-response
description: "Watch and recover Beach Day in production: Function logs, error budgets, /version.json deploy checks, post-deploy smoke tests, credit usage and the rollback playbook. Use after a deploy, when something breaks, or when planning monitoring."
---

# Observability and incident response (P3)

Owner: netlify-engineer. Shared by: qa-engineer, agent-console-engineer, orchestrator.

## Signals
- Netlify deploy log and Function logs (structured JSON lines: route, status, duration, job/proposal id; **never** secrets, tokens, `Authorization` headers or full prompts).
- `/version.json` (`COMMIT_REF`) tells which commit is live.
- Blobs audit log: job starts, proposals, approve and reject decisions (user id, `session_id`, proposal id, diff hash, outcome, commit SHA; never a token). Sign-in events live in Supabase's Auth logs.
- Netlify usage page: credits used this month (Free cap 300, D-004).

## After every production deploy (smoke test)
1. `/version.json` shows the expected commit.
2. Home page loads, a beach forecast renders with a score, attribution and NWS link visible.
3. Service worker updates (new shell cache name).
4. Anonymous check, no token needed: `GET /api/agents` returns **401** with `no-store`. A **500** `misconfigured` means a forbidden Supabase variable or a wrong public pair; a **503** means Supabase is unreachable or paused (the forecast app is unaffected). `curl -sI` on `/auth/callback?code=x` shows the CSP, `no-store` and `no-referrer`.
5. Only if the change touched auth or the console, by the lead: sign in as `super_admin`, the Agents page loads, sign out. No script holds the lead's credentials. Details: `knowledge/netlify-engineer/docs/supabase-auth-on-netlify.md`.

## Playbook: production is broken
1. **Roll back first:** Netlify → Deploys → previous good deploy → "Publish deploy" (instant, no credits).
2. Tell the orchestrator and the human lead; write what broke and when.
3. Fix forward with a **Revert** proposal or a normal git fix; deploy once (batch fixes).
4. Write a short incident note in `docs/plan/incidents.md` (cause, fix, prevention test).

## Playbook: secret exposed
Rotate it immediately (`secrets-management`), redeploy, check audit and GitHub history, tell `security-expert`. If a Supabase secret or `service_role` key was ever created, delete it in the dashboard and treat it as a leak: it bypasses RLS.

## Playbook: Supabase paused or down
The console fails closed (503); the public forecast keeps working. The lead restores the project in the Supabase dashboard. There is no fallback password.

## Playbook: credits nearly gone
Disable the console's approve path (`CONSOLE_COMMITS_ENABLED=false`), stop jobs, tell the lead (Personal plan is the next step).
