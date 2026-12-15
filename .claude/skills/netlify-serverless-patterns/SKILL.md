---
name: netlify-serverless-patterns
description: "Design Netlify Functions that respect time limits and retries: 60 s sync/streaming vs 15 min background vs 30 s scheduled, 202 + polling, idempotent jobs, checkpoints and ETag-conditional writes in strongly consistent Blobs. Use when building console APIs or any long-running job."
---

# Serverless patterns on Netlify Functions (E10)

Owner: agent-console-engineer. Shared by: netlify-engineer, software-architect.

## Limits
| Kind | Limit | Use |
|---|---|---|
| Synchronous / streaming | 60 s | agents list, chat streaming, proposals |
| Background (`-background` suffix or `config.background`) | 15 min, returns **202** at once, payload ≤ 256 KB, **retried after 1 and 2 min on failure** | agent change jobs |
| Scheduled | 30 s | daily housekeeping (at most once a day on Free) |

## Long agent jobs
1. `POST /api/jobs` verifies the Supabase token and `super_admin` role, signs the job identity (HMAC, `JOB_HMAC_KEY`), writes `jobs/{id}` = `queued` to Blobs, invokes the background Function, returns `{id}` (202).
2. The background Function (`agent-run`) trusts only the job MAC, never a bearer token. It claims the job with an **ETag-conditional write** (`onlyIfMatch`); if the claim fails, another run has it → exit. This makes retries **idempotent**.
3. Checkpoint progress (`step`, messages so far) to Blobs; stop at ~10 min wall clock and the token budget (D-004 job cap: ≤ 10 jobs/day).
4. The UI polls `GET /api/jobs/{id}` every 2–3 s with a **strong-consistency** read.

## Blobs
`getStore({ name, consistency: "strong" })` for jobs, proposals, counters, audit (there is no `sessions` store once Supabase Auth replaces the password gate, D-007, Accepted 2026-12-14). Use `onlyIfNew` / `onlyIfMatch` for races (double approve, double claim).

## Rate-limit rules (Free: 2)
Rule 1 on `chat.mts` (`/api/chat`), rule 2 on `proposals.mts` (`/api/proposals/*`, including Approve). `jobs.mts` and `agents.mts` use Blobs counters keyed by the verified user id. `/api/session` no longer exists. Sign-in limits belong to Supabase. Source of truth: `docs/security/console-rules.md` §8.

## Free-plan cost (D-004)
Compute is 10 credits per GB-hour: a 10-minute job ≈ 1.7 credits. Keep jobs short and capped.
