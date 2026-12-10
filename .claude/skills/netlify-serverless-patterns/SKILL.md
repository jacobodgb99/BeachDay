---
name: netlify-serverless-patterns
description: "Design Netlify Functions that respect time limits and retries: 60 s sync/streaming vs 15 min background vs 30 s scheduled, 202 + polling, idempotent jobs, checkpoints and ETag-conditional writes in strongly consistent Blobs. Use when building console APIs or any long-running job."
---

# Serverless patterns on Netlify Functions (E10)

Owner: agent-console-engineer. Shared by: netlify-engineer, software-architect.

## Limits
| Kind | Limit | Use |
|---|---|---|
| Synchronous / streaming | 60 s | login, lists, chat streaming |
| Background (`-background` suffix or `config.background`) | 15 min, returns **202** at once, payload ≤ 256 KB, **retried after 1 and 2 min on failure** | agent change jobs |
| Scheduled | 30 s | daily housekeeping (at most once a day on Free) |

## Long agent jobs
1. `POST /api/jobs` validates, writes `jobs/{id}` = `queued` to Blobs, invokes the background Function, returns `{id}` (202).
2. The background Function claims the job with an **ETag-conditional write** (`onlyIfMatch`); if the claim fails, another run has it → exit. This makes retries **idempotent**.
3. Checkpoint progress (`step`, messages so far) to Blobs; stop at ~10 min wall clock and the token budget (D-004 job cap: ≤ 10 jobs/day).
4. The UI polls `GET /api/jobs/{id}` every 2–3 s with a **strong-consistency** read.

## Blobs
`getStore({ name, consistency: "strong" })` for sessions, jobs, proposals, counters, audit. Use `onlyIfNew` / `onlyIfMatch` for races (double approve, double claim).

## Free-plan cost (D-004)
Compute is 10 credits per GB-hour: a 10-minute job ≈ 1.7 credits. Keep jobs short and capped.
