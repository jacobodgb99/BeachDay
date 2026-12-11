// Run: node --test guard.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { guard } from "./guard.ts";

const opts = { siteOrigin: "https://beachday.netlify.app", readSession: (c: string | null) => (c?.includes("__Host-bd_session=good") ? "sess1" : null) };
const req = (method: string, headers: Record<string, string>) => new Request("https://beachday.netlify.app/api/proposals/p1/approve", { method, headers });
const status = (r: ReturnType<typeof guard>) => (r.ok ? 200 : r.response.status);
const cookie = { cookie: "__Host-bd_session=good" };

test("no session → 401 for every method", () => {
  assert.equal(status(guard(req("GET", {}), opts)), 401);
  assert.equal(status(guard(req("POST", { "sec-fetch-site": "same-origin" }), opts)), 401);
});
test("same-origin POST passes", () => assert.equal(status(guard(req("POST", { ...cookie, "sec-fetch-site": "same-origin" }), opts)), 200));
test("cross-site and same-site POSTs → 403", () => {
  assert.equal(status(guard(req("POST", { ...cookie, "sec-fetch-site": "cross-site", origin: "https://evil.example" }), opts)), 403);
  assert.equal(status(guard(req("POST", { ...cookie, "sec-fetch-site": "same-site" }), opts)), 403);
});
test("old browser without Sec-Fetch-Site: Origin must match", () => {
  assert.equal(status(guard(req("POST", { ...cookie, origin: "https://beachday.netlify.app" }), opts)), 200);
  assert.equal(status(guard(req("POST", { ...cookie, origin: "https://evil.example" }), opts)), 403);
  assert.equal(status(guard(req("POST", { ...cookie }), opts)), 403, "no Origin at all is refused for unsafe methods");
});
test("GET with a session is allowed and responses are no-store", async () => {
  assert.equal(status(guard(req("GET", { ...cookie, "sec-fetch-site": "cross-site" }), opts)), 200);
  const r = guard(req("DELETE", { ...cookie, "sec-fetch-site": "cross-site" }), opts);
  assert.ok(!r.ok); assert.equal(r.response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.response.json(), { error: "Cross-site request blocked." });
});
