// App-level limits as Blobs counters, keyed by the verified caller's `sub` (doc 04 §5.5, console rules §8).
// The Free plan allows only 2 platform rules (chat.mts, proposals.mts); everything else lives here.
import { casUpdate, store } from "./blobs.ts";
import { deps } from "./deps.ts";

/** Starting values from doc 04 §5.5. */
export const LIMITS = {
  agentsPerMin: { limit: 60, windowS: 60 },
  jobPollPerMin: { limit: 60, windowS: 60 },
  jobCreatePerMin: { limit: 5, windowS: 60 },
  jobsPerDay: { limit: 10, windowS: 86_400 },
  approvePer5Min: { limit: 5, windowS: 300 },
  budgetPerMin: { limit: 30, windowS: 60 },
} as const;

/** Most jobs one user may have queued or running at once. */
export const MAX_RUNNING_JOBS = 2;

interface Counter {
  count: number;
}

/**
 * Fixed-window counter. Counts this hit and returns false when it is over the limit.
 * `bucket` names the limit (e.g. "jobs-day"), `userId` is the verified `sub`.
 */
export async function hit(bucket: string, userId: string, rule: { limit: number; windowS: number }): Promise<boolean> {
  const windowStart = Math.floor(deps().now() / 1000 / rule.windowS) * rule.windowS;
  const key = `rate/${bucket}/${userId}/${windowStart}`;
  let allowed = false;
  await casUpdate<Counter>(store("counters"), key, (cur) => {
    const count = cur?.count ?? 0;
    allowed = count < rule.limit;
    return allowed ? { count: count + 1 } : null;   // over the limit: write nothing
  });
  return allowed;
}

/** Peek without counting (used for a two-step check such as "jobs per day" before the job is created). */
export async function remaining(bucket: string, userId: string, rule: { limit: number; windowS: number }): Promise<number> {
  const windowStart = Math.floor(deps().now() / 1000 / rule.windowS) * rule.windowS;
  const r = await store("counters").get(`rate/${bucket}/${userId}/${windowStart}`, { type: "json", consistency: "strong" });
  const count = (r as Counter | null)?.count ?? 0;
  return Math.max(0, rule.limit - count);
}
