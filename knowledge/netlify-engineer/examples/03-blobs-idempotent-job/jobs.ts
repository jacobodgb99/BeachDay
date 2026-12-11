// Idempotent background job with strongly consistent Netlify Blobs and conditional writes.
// Background functions are retried after 1 and 2 minutes on failure, so the same job id
// can arrive up to 3 times: claim it with an ETag-conditional write and a heartbeat lease,
// and checkpoint progress so a retry resumes instead of redoing (or double-committing) work.
// Sources: https://docs.netlify.com/build/data-and-storage/netlify-blobs/
//          https://docs.netlify.com/build/functions/background-functions/
import type { Store } from "@netlify/blobs";

export type Job = {
  id: string; status: "queued" | "running" | "done"; round: number;
  owner?: string; heartbeatAt?: number; result?: string;
};
export const LEASE_MS = 45_000; // shorter than the 1-minute first retry, refreshed by every checkpoint

/** Create once. A second enqueue with the same id is a no-op (onlyIfNew). */
export async function enqueue(store: Store, id: string): Promise<boolean> {
  const job: Job = { id, status: "queued", round: 0 };
  const { modified } = await store.setJSON(`jobs/${id}`, job, { onlyIfNew: true });
  return modified;
}

/** queued -> running, or take over a running job whose heartbeat is stale (the run crashed). */
export async function claim(store: Store, id: string, owner: string, now = Date.now()): Promise<Job | null> {
  const cur = await store.getWithMetadata(`jobs/${id}`, { type: "json", consistency: "strong" });
  if (!cur) return null;
  const job = cur.data as Job;
  if (job.status === "done") return null;
  if (job.status === "running" && now - (job.heartbeatAt ?? 0) < LEASE_MS) return null; // still alive
  const next: Job = { ...job, status: "running", owner, heartbeatAt: now };
  const { modified } = await store.setJSON(`jobs/${id}`, next, { onlyIfMatch: cur.etag });
  return modified ? next : null;
}

/** Owner-only, ETag-conditional checkpoint; refreshes the heartbeat. */
export async function checkpoint(store: Store, id: string, owner: string, patch: Partial<Job>, now = Date.now()): Promise<boolean> {
  const cur = await store.getWithMetadata(`jobs/${id}`, { type: "json", consistency: "strong" });
  if (!cur || (cur.data as Job).owner !== owner) return false;
  const next: Job = { ...(cur.data as Job), ...patch, heartbeatAt: now };
  const { modified } = await store.setJSON(`jobs/${id}`, next, { onlyIfMatch: cur.etag });
  return modified;
}
