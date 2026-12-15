// Change jobs in Blobs (`console-jobs`): the record, the MACed job identity (auth.md §8, console rules §4,
// reference knowledge/security-expert/examples/01-approve-gate/job-mac.ts) and the per-user active set.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { JobIdentity } from "../../../src/types/auth.ts";
import type Anthropic from "@anthropic-ai/sdk";
import type { JobEvent, JobFailureCode, JobState, JobStatus } from "../../../src/types/console.ts";
import { casUpdate, store } from "./blobs.ts";
import { deps } from "./deps.ts";

export const JOB_ID = /^j_[0-9a-f]{32}$/;
export const newJobId = () => `j_${crypto.randomUUID().replace(/-/g, "")}`;

/** What Blobs holds under `job/{id}`. The saved conversation lives apart, under `messages/{id}`. */
export interface JobRecord {
  readonly jobId: string;
  readonly agentId: string;
  readonly userId: string;
  readonly instruction: string;
  readonly continueJobId: string | null;
  readonly revisesProposalId: string | null;
  readonly identity: JobIdentity;
  state: JobState;
  createdAt: string;
  updatedAt: string;
  events: JobEvent[];
  proposalId: string | null;
  error: JobFailureCode | null;
  baseSha: string | null;            // main HEAD, read by agent-run with the read-only token at its first claim
  owner: string | null;              // run id holding the claim
  heartbeatAt: number | null;        // ms; a run whose heartbeat is older than LEASE_MS may be taken over (Netlify retry)
  rounds: number;
  tokens: number;
}

export const jobKey = (id: string) => `job/${id}`;
export const messagesKey = (id: string) => `messages/${id}`;
const activeKey = (userId: string) => `active/${userId}`;

export function jobStatus(j: JobRecord): JobStatus {
  return {
    jobId: j.jobId, agentId: j.agentId, state: j.state, createdAt: j.createdAt, updatedAt: j.updatedAt,
    events: j.events, proposalId: j.proposalId, error: j.state === "failed" ? j.error : null,
  };
}

// ─── Job MAC ────────────────────────────────────────────────────────────────

export const JOB_MAC_MAX_AGE_S = 300;   // covers Netlify's background retries (after 1 min, then 2 min more)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function macKey(): Buffer | null {
  const k = deps().env().JOB_HMAC_KEY;
  return k && Buffer.byteLength(k, "utf8") >= 32 ? Buffer.from(k, "utf8") : null;
}

/** Fixed-order array: key order in the stored JSON can't change the MAC. */
const canonical = (j: Omit<JobIdentity, "mac">) => JSON.stringify(["beachday-job-v1", j.jobId, j.userId, j.role, j.verifiedAt]);

/** Signs a fresh identity. Null when JOB_HMAC_KEY is missing or shorter than 32 bytes (the caller fails closed). */
export function signJobIdentity(jobId: string, userId: string, verifiedAt: number): JobIdentity | null {
  const key = macKey();
  if (!key) return null;
  const base = { jobId, userId, role: "super_admin" as const, verifiedAt };
  return { ...base, mac: createHmac("sha256", key).update(canonical(base), "utf8").digest("base64url") };
}

function macEquals(presented: unknown, expected: Buffer): boolean {
  if (typeof presented !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(presented)) return false;   // 32 bytes, base64url
  const got = Buffer.from(presented, "base64url");
  return got.length === expected.length && timingSafeEqual(got, expected);
}

export type MacCheck = { ok: true } | { ok: false; reason: "no_key" | "bad_record" | "bad_mac" | "expired" };

/**
 * AUTH-JOB-11: recompute from the stored identity, then compare BOTH the stored MAC and the header MAC as bytes
 * (constant time, no early exit between them); then the ≤ 300 s window. A record with another role is refused.
 */
export function verifyJobIdentity(stored: unknown, expectedJobId: string, headerMac: unknown, nowS: number): MacCheck {
  const key = macKey();
  if (!key) return { ok: false, reason: "no_key" };
  const r = stored as Partial<JobIdentity> | null;
  if (!r || r.jobId !== expectedJobId || typeof r.userId !== "string" || !UUID.test(r.userId) || r.role !== "super_admin" ||
      typeof r.verifiedAt !== "number" || !Number.isInteger(r.verifiedAt)) return { ok: false, reason: "bad_record" };
  const expected = createHmac("sha256", key).update(canonical({ jobId: r.jobId, userId: r.userId, role: r.role, verifiedAt: r.verifiedAt }), "utf8").digest();
  const a = macEquals(r.mac, expected), b = macEquals(headerMac, expected);
  if (!(a && b)) return { ok: false, reason: "bad_mac" };
  if (nowS - r.verifiedAt > JOB_MAC_MAX_AGE_S || r.verifiedAt > nowS + 30) return { ok: false, reason: "expired" };
  return { ok: true };
}

// ─── Active jobs per user (≤ 2 queued or running) ───────────────────────────

/** A job left queued or running this long is dead (run cap ~10 min + the MAC window): it no longer counts. */
const ACTIVE_TTL_MS = 20 * 60_000;

/**
 * Atomically adds `jobId` to the caller's active set if fewer than `max` live jobs are in it.
 * Finished or dead jobs are pruned first. Returns false when the cap is reached.
 */
export async function claimActiveSlot(userId: string, jobId: string, max: number): Promise<boolean> {
  const s = store("jobs");
  const now = deps().now();
  const current = (await s.get(activeKey(userId), { type: "json", consistency: "strong" })) as { jobs?: { id: string; at: number }[] } | null;
  const live: { id: string; at: number }[] = [];
  for (const e of current?.jobs ?? []) {
    if (now - e.at > ACTIVE_TTL_MS) continue;
    const j = (await s.get(jobKey(e.id), { type: "json", consistency: "strong" })) as JobRecord | null;
    if (j && (j.state === "queued" || j.state === "running")) live.push(e);
  }
  let ok = false;
  await casUpdate<{ jobs: { id: string; at: number }[] }>(s, activeKey(userId), (cur) => {
    const keep = (cur?.jobs ?? []).filter((e) => live.some((l) => l.id === e.id));
    ok = keep.length < max;
    return ok ? { jobs: [...keep, { id: jobId, at: now }] } : (cur ? { jobs: keep } : null);
  });
  return ok;
}

export async function releaseActiveSlot(userId: string, jobId: string): Promise<void> {
  await casUpdate<{ jobs: { id: string; at: number }[] }>(store("jobs"), activeKey(userId), (cur) =>
    cur ? { jobs: cur.jobs.filter((e) => e.id !== jobId) } : null);
}

export type SavedMessages = Anthropic.Beta.BetaMessageParam[];
