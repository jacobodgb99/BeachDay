// Run: node --test job-mac.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { signJob, verifyJob, JOB_MAC_MAX_AGE_S, type JobIdentity } from "./job-mac.ts";

const env = { JOB_HMAC_KEY: "EXAMPLE-not-a-real-key-0123456789abcdef" };   // ≥ 32 bytes, clearly fake
const NOW = 1_800_000_000;
const job: JobIdentity = { jobId: "j-20261214-01", userId: "3f1c2b6e-8a4d-4e2f-9b1a-0c5d7e9f1a2b", role: "super_admin", verifiedAt: NOW - 10 };
const stored = (j: JobIdentity = job) => ({ ...j, mac: signJob(j, env) });

test("AUTH-JOB-01/02: valid within 300 s, expired after", () => {
  const ok = stored({ ...job, verifiedAt: NOW - (JOB_MAC_MAX_AGE_S - 1) });
  assert.deepEqual(verifyJob(ok, ok.mac, NOW, env), { ok: true });
  const old = stored({ ...job, verifiedAt: NOW - (JOB_MAC_MAX_AGE_S + 1) });
  assert.deepEqual(verifyJob(old, old.mac, NOW, env), { ok: false, code: "expired" });
});

test("AUTH-JOB-03/06: forged, other key, flipped byte, empty, missing, header and stored disagree", () => {
  const s = stored();
  const other = signJob(job, { JOB_HMAC_KEY: "EXAMPLE-another-fake-key-0123456789abcd" });
  const flipped = (s.mac[0] === "A" ? "B" : "A") + s.mac.slice(1);
  for (const h of [other, flipped, "", undefined, s.mac + "A", s.mac.slice(1), 42])
    assert.equal(verifyJob(s, h, NOW, env).ok, false, String(h));
  assert.equal(verifyJob({ ...s, mac: other }, s.mac, NOW, env).ok, false, "stored MAC wrong, header right");
});

test("AUTH-JOB-04/05: any field edited in Blobs after enqueue, or a role other than super_admin", () => {
  const s = stored();
  for (const edit of [{ userId: "ffffffff-8a4d-4e2f-9b1a-0c5d7e9f1a2b" }, { jobId: "j-other" }, { verifiedAt: NOW }, { role: "user" }, { role: "admin" }])
    assert.equal(verifyJob({ ...s, ...edit }, s.mac, NOW, env).ok, false, JSON.stringify(edit));
  assert.equal(verifyJob(null, s.mac, NOW, env).ok, false);
  // A record that was correctly MACed but with another role (an enqueue bug) is still refused.
  const userJob = { ...job, role: "user" } as unknown as JobIdentity;
  const signedUser = { ...userJob, mac: signJob(userJob, env) };
  assert.deepEqual(verifyJob(signedUser, signedUser.mac, NOW, env), { ok: false, code: "bad_record" });
});

test("AUTH-JOB-07: a bearer token is not a MAC", () => {
  const s = stored();
  assert.equal(verifyJob(s, "Bearer eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiJ4In0.c2ln", NOW, env).ok, false);
});

test("AUTH-JOB-08: key missing or shorter than 32 bytes → throws (the Function answers 500, no job runs)", () => {
  assert.throws(() => signJob(job, {}), /JOB_HMAC_KEY/);
  assert.throws(() => verifyJob(stored(), "x", NOW, { JOB_HMAC_KEY: "short" }), /JOB_HMAC_KEY/);
});

test("AUTH-JOB-12: key order of the stored record doesn't change the MAC", () => {
  const s = stored();
  const reordered = { mac: s.mac, verifiedAt: s.verifiedAt, role: s.role, userId: s.userId, jobId: s.jobId };
  assert.deepEqual(verifyJob(reordered, s.mac, NOW, env), { ok: true });
});
