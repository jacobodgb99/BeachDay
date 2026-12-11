// Run: node --test auth.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword, issueSession, readSession } from "./auth.ts";

test("scrypt hash with OWASP parameters verifies the right password only", async () => {
  const t0 = performance.now();
  const stored = await hashPassword("correct horse battery staple");
  const ms = Math.round(performance.now() - t0);
  assert.match(stored, /^scrypt\$131072\$8\$1\$/);
  assert.equal(await verifyPassword("correct horse battery staple", stored), true);
  assert.equal(await verifyPassword("Correct horse battery staple", stored), false);
  assert.equal(await verifyPassword("x", "garbage"), false);
  console.log(`hash: ${stored.slice(0, 40)}…  (${ms} ms per hash)`);
});

test("Node's default maxmem is too small for N=2^17 (why MAXMEM is set)", async () => {
  const { scryptSync } = await import("node:crypto");
  assert.throws(() => scryptSync("pw", "salt", 64, { N: 2 ** 17, r: 8, p: 1 }), /memory limit exceeded|Invalid scrypt param/i);
});

test("session cookie: flags, signature, expiry", () => {
  const secret = "s".repeat(32);
  const { id, cookie } = issueSession(secret, 1_000);
  assert.match(cookie, /^__Host-bd_session=.+; Secure; HttpOnly; SameSite=Strict; Path=\/; Max-Age=43200$/);
  const header = cookie.split(";")[0]!;
  assert.equal(readSession(header, secret, 2_000), id);
  assert.equal(readSession(header, "other-secret", 2_000), null, "rotating SESSION_SECRET logs everyone out");
  assert.equal(readSession(header.replace(/.$/, c => (c === "A" ? "B" : "A")), secret, 2_000), null, "tampered MAC");
  assert.equal(readSession(header, secret, 1_000 + 12 * 3600_000 + 1), null, "expired");
  assert.equal(readSession(null, secret), null);
});
