// Run: node --test guard.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { requestGuard } from "./guard.ts";

const SITE = "https://beachday.netlify.app";
const TOKEN = "eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiJ4In0.ZmFrZS1zaWduYXR1cmU"; // clearly fake, shape only
const bearer = { authorization: `Bearer ${TOKEN}` };
const req = (method: string, headers: Record<string, string>, path = "/api/proposals/p1/approve") =>
  new Request(SITE + path, { method, headers });
const run = (r: Request) => requestGuard(r, { siteOrigin: SITE });
const status = (r: ReturnType<typeof requestGuard>) => (r.ok ? 200 : r.response.status);

test("no bearer token → 401 for every method; a session cookie authenticates nothing", () => {
  assert.equal(status(run(req("GET", {}))), 401);
  assert.equal(status(run(req("POST", { "sec-fetch-site": "same-origin" }))), 401);
  assert.equal(status(run(req("POST", { "sec-fetch-site": "same-origin", cookie: "__Host-bd_session=good; sb-access-token=x" }))), 401);
  assert.equal(status(run(req("GET", { authorization: "Basic dXNlcjpwYXNz" }))), 401);
  assert.equal(status(run(req("GET", { authorization: `Bearer ${TOKEN} ${TOKEN}` }))), 401);
  assert.equal(status(run(req("GET", { authorization: "Bearer not-a-jwt" }))), 401);
  const r = run(req("GET", {}));
  assert.ok(!r.ok); assert.equal(r.response.headers.get("www-authenticate"), "Bearer");
});

test("a same-origin request with a bearer token passes and hands the token on", () => {
  const r = run(req("POST", { ...bearer, "sec-fetch-site": "same-origin" }));
  assert.ok(r.ok); assert.equal(r.token, TOKEN);
  assert.equal(status(run(req("GET", bearer))), 200);
});

test("defence in depth: cross-site and same-site POSTs → 403 even with a bearer token", () => {
  assert.equal(status(run(req("POST", { ...bearer, "sec-fetch-site": "cross-site", origin: "https://evil.example" }))), 403);
  assert.equal(status(run(req("POST", { ...bearer, "sec-fetch-site": "same-site" }))), 403);
});

test("old browser without Sec-Fetch-Site: Origin must match", () => {
  assert.equal(status(run(req("POST", { ...bearer, origin: SITE }))), 200);
  assert.equal(status(run(req("POST", { ...bearer, origin: "https://evil.example" }))), 403);
  assert.equal(status(run(req("POST", { ...bearer }))), 403, "no Origin at all is refused for unsafe methods");
});

test("no CORS: a preflight gets 405 and no Access-Control-Allow-* header; other methods 405", () => {
  const pre = run(req("OPTIONS", { origin: "https://evil.example", "access-control-request-method": "POST", "access-control-request-headers": "authorization" }));
  assert.ok(!pre.ok); assert.equal(pre.response.status, 405);
  for (const [k] of pre.response.headers) assert.ok(!k.startsWith("access-control-"), k);
  assert.equal(status(run(req("DELETE", { ...bearer, "sec-fetch-site": "same-origin" }))), 405);
  assert.equal(status(run(req("PUT", { ...bearer, "sec-fetch-site": "same-origin" }))), 405);
});

test("credentials in the URL are refused (400), even next to a valid header", () => {
  for (const q of ["access_token=x", "refresh_token=x", "token=x", "jwt=x", "apikey=x", "code=x", "token_hash=x"])
    assert.equal(status(run(req("GET", bearer, `/api/agents?${q}`))), 400, q);
  assert.equal(status(run(req("GET", bearer, "/api/jobs/j1?since=3"))), 200);
});

test("every refusal is no-store JSON with a plain message", async () => {
  const r = run(req("POST", { ...bearer, "sec-fetch-site": "cross-site" }));
  assert.ok(!r.ok); assert.equal(r.response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.response.json(), { error: "Cross-site request blocked." });
});
