// Reference for the job identity MAC (auth.md §8, docs/security/console-rules.md §4; tests AUTH-JOB-01..12 in doc 05).
// POST /api/jobs signs, the background agent-run verifies. node:crypto only.
import { createHmac, timingSafeEqual } from "node:crypto";

export const JOB_MAC_MAX_AGE_S = 300;   // covers Netlify's background retries (after 1 min, then 2 min more)
const KEY_MIN_BYTES = 32;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface JobIdentity { jobId: string; userId: string; role: "super_admin"; verifiedAt: number }

function key(env: Record<string, string | undefined>): Buffer {
  const k = env.JOB_HMAC_KEY;
  if (!k || Buffer.byteLength(k, "utf8") < KEY_MIN_BYTES) throw new Error("JOB_HMAC_KEY missing or shorter than 32 bytes");
  return Buffer.from(k, "utf8");
}
/** Canonical form: a fixed-order array, so key order in the stored JSON can't change the MAC. */
const canonical = (j: JobIdentity) => JSON.stringify(["beachday-job-v1", j.jobId, j.userId, j.role, j.verifiedAt]);

export function signJob(j: JobIdentity, env: Record<string, string | undefined>): string {
  return createHmac("sha256", key(env)).update(canonical(j), "utf8").digest("base64url");
}

/** Constant-time check of one presented MAC against the expected bytes. Length is public (always 32 bytes). */
function macEquals(presented: unknown, expected: Buffer): boolean {
  if (typeof presented !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(presented)) return false;   // 32 bytes, base64url, no padding
  const got = Buffer.from(presented, "base64url");
  return got.length === expected.length && timingSafeEqual(got, expected);
}

export type VerifyResult = { ok: true } | { ok: false; code: "bad_record" | "bad_mac" | "expired" };

/** Verifies the record stored in Blobs AND the MAC in the invocation header. Both must match the recomputed MAC. */
export function verifyJob(stored: unknown, headerMac: unknown, now: number, env: Record<string, string | undefined>): VerifyResult {
  const r = stored as Partial<JobIdentity & { mac: string }> | null;
  if (!r || typeof r.jobId !== "string" || typeof r.userId !== "string" || !UUID.test(r.userId) || r.role !== "super_admin" ||
      typeof r.verifiedAt !== "number" || !Number.isInteger(r.verifiedAt)) return { ok: false, code: "bad_record" };
  const expected = createHmac("sha256", key(env)).update(canonical(r as JobIdentity), "utf8").digest();
  const a = macEquals(r.mac, expected), b = macEquals(headerMac, expected);   // evaluate both: no early exit between them
  if (!(a && b)) return { ok: false, code: "bad_mac" };
  if (now - r.verifiedAt > JOB_MAC_MAX_AGE_S || r.verifiedAt > now + 30) return { ok: false, code: "expired" };
  return { ok: true };
}
