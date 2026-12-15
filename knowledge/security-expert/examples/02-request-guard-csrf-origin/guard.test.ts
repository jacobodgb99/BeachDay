// Run: node --test guard.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { requestGuard } from "./guard.ts";

const SITE = "https://beachday.netlify.app";
const TOKEN = "eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiJ4In0.ZmFrZS1zaWduYXR1cmU"; // clearly fake, shape only
const bearer = { authorization: `Bearer ${TOKEN}` };
const req = (method: string, headers: Record<string, string>, path = "/api/proposals/p1/approve") =>
  new Request(SITE + path, { method, headers });
const run = (r: Request, approve = false) => requestGuard(r, { siteOrigin: SITE, approve });
const status = (r: ReturnType<typeof requestGuard>) => (r.ok ? 200 : r.response.status);
const code = async (r: ReturnType<typeof requestGuard>) => (r.ok ? null : ((await r.response.json()) as { error: string }).error);

test("no bearer token → 401 no_token for every method; a session cookie authenticates nothing", async () => {
  assert.equal(status(run(req("GET", {}))), 401);
  assert.equal(status(run(req("POST", { "sec-fetch-site": "same-origin" }))), 401);
  assert.equal(status(run(req("POST", { "sec-fetch-site": "same-origin", cookie: "__Host-bd_session=good; sb-access-token=x" }))), 401);
  assert.equal(status(run(req("GET", { authorization: "Basic dXNlcjpwYXNz" }))), 401);
  assert.equal(status(run(req("GET", { authorization: `Bearer ${TOKEN} ${TOKEN}` }))), 401);
  assert.equal(status(run(req("GET", { authorization: "Bearer not-a-jwt" }))), 401);
  const r = run(req("GET", {}));
  assert.ok(!r.ok); assert.equal(r.response.headers.get("www-authenticate"), "Bearer");
  assert.equal(await code(r), "no_token");
});

test("Approve only: a missing or malformed token is handed on (token null), so #1–#3 answer first (review D6)", () => {
  for (const h of [{}, { authorization: "Bearer not-a-jwt" }] as Record<string, string>[]) {
    const r = run(req("POST", { ...h, "sec-fetch-site": "same-origin" }), true);
    assert.ok(r.ok); assert.equal(r.token, null);
  }
  // Every earlier step still refuses on Approve.
  assert.equal(status(run(req("POST", { "sec-fetch-site": "cross-site" }), true)), 403);
  assert.equal(status(run(req("POST", { "x-job-mac": "x", "sec-fetch-site": "same-origin" }), true)), 403);
  assert.equal(status(run(req("OPTIONS", {}), true)), 405);
});

test("a same-origin request with a bearer token passes and hands the token on", () => {
  const r = run(req("POST", { ...bearer, "sec-fetch-site": "same-origin" }));
  assert.ok(r.ok); assert.equal(r.token, TOKEN);
  assert.equal(status(run(req("GET", bearer))), 200);
});

test("an x-job-mac header → 403 job_mac_not_accepted on every method, even with a valid bearer token (review D3)", async () => {
  for (const m of ["GET", "POST"]) {
    const r = run(req(m, { ...bearer, "sec-fetch-site": "same-origin", "x-job-mac": "AAAA" }, "/api/agents"));
    assert.equal(status(r), 403, m); assert.equal(await code(r), "job_mac_not_accepted", m);
  }
  // It answers before the URL and Origin checks (doc 04 §5.2 step 2 order).
  assert.equal(await code(run(req("POST", { "x-job-mac": "", origin: "https://evil.example" }, "/api/agents?token=x"))), "job_mac_not_accepted");
});

test("defence in depth: cross-site and same-site POSTs → 403 cross_site even with a bearer token", async () => {
  assert.equal(status(run(req("POST", { ...bearer, "sec-fetch-site": "cross-site", origin: "https://evil.example" }))), 403);
  const r = run(req("POST", { ...bearer, "sec-fetch-site": "same-site" }));
  assert.equal(status(r), 403); assert.equal(await code(r), "cross_site");
});

test("old browser without Sec-Fetch-Site: Origin must match", async () => {
  assert.equal(status(run(req("POST", { ...bearer, origin: SITE }))), 200);
  assert.equal(await code(run(req("POST", { ...bearer, origin: "https://evil.example" }))), "cross_site");
  assert.equal(status(run(req("POST", { ...bearer }))), 403, "no Origin at all is refused for unsafe methods");
});

test("no CORS: a preflight gets 405 and no Access-Control-Allow-* header; other methods 405", async () => {
  const pre = run(req("OPTIONS", { origin: "https://evil.example", "access-control-request-method": "POST", "access-control-request-headers": "authorization" }));
  assert.ok(!pre.ok); assert.equal(pre.response.status, 405);
  for (const [k] of pre.response.headers) assert.ok(!k.startsWith("access-control-"), k);
  assert.equal(await code(pre), "method_not_allowed");
  assert.equal(status(run(req("DELETE", { ...bearer, "sec-fetch-site": "same-origin" }))), 405);
  assert.equal(status(run(req("PUT", { ...bearer, "sec-fetch-site": "same-origin" }))), 405);
});

test("credentials in the URL are refused (400 credentials_in_url), even next to a valid header", async () => {
  for (const q of ["access_token=x", "refresh_token=x", "token=x", "jwt=x", "apikey=x", "code=x", "token_hash=x"]) {
    const r = run(req("GET", bearer, `/api/agents?${q}`));
    assert.equal(status(r), 400, q); assert.equal(await code(r), "credentials_in_url", q);
  }
  assert.equal(status(run(req("GET", bearer, "/api/jobs/j1?since=3"))), 200);
});

test("every refusal is no-store JSON whose body is exactly one code, never prose (review D2)", async () => {
  const CODES = new Set(["method_not_allowed", "job_mac_not_accepted", "credentials_in_url", "cross_site", "no_token"]);
  const refusals = [run(req("OPTIONS", {})), run(req("GET", { "x-job-mac": "x" })), run(req("GET", {}, "/api/a?code=1")),
    run(req("POST", { ...bearer, "sec-fetch-site": "cross-site" })), run(req("GET", {}))];
  for (const r of refusals) {
    assert.ok(!r.ok);
    assert.equal(r.response.headers.get("cache-control"), "no-store");
    const body = (await r.response.json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(body), ["error"]);
    assert.ok(CODES.has(body.error as string), String(body.error));
  }
});
