import { test } from "node:test";
import assert from "node:assert/strict";
import type { Context } from "@netlify/functions";
import approve, { config } from "./approve.ts";
import { findForbiddenSupabaseSecrets, guarded, json, supabaseProjectOrigin } from "./guards.ts";

type Env = Record<string, string | undefined>;

// Clearly fake values. Real ones never appear in the repo.
const GOOD: Env = {
  VITE_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
  VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_EXAMPLE0123456789abcdef",
};
const SECRET_KEY = "sb_secret_EXAMPLE0123456789abcdef";
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const fakeJwt = (payload: unknown) => [b64({ alg: "HS256", typ: "JWT" }), b64(payload), "EXAMPLEsignature"].join(".");
const SERVICE_ROLE_JWT = fakeJwt({ iss: "supabase", ref: "abcdefghijklmnopqrst", role: "service_role" });
const ANON_JWT = fakeJwt({ iss: "supabase", ref: "abcdefghijklmnopqrst", role: "anon" });

const ctx = (deploy: string) => ({ deploy: { context: deploy, id: "d1", published: true }, requestId: "req-1" }) as unknown as Context;
const post = (body: unknown, path = "/api/proposals/abcd1234/approve") =>
  new Request(`https://example.netlify.app${path}`, { method: "POST", body: JSON.stringify(body) });

/** Runs a guarded no-op handler, returns status, body text, whether the handler ran, and what was logged. */
async function run(env: Env, opts: { auth?: boolean; claude?: boolean; production?: boolean } = {}) {
  let ran = false;
  const logs: string[] = [];
  const orig = console.error;
  console.error = (...a: unknown[]) => { logs.push(a.map(String).join(" ")); };
  try {
    const h = guarded(async () => { ran = true; return json(200, { ok: true }); }, { ...opts, env });
    const res = await h(post({}), ctx("production"));
    return { status: res.status, text: await res.text(), ran, logs: logs.join("\n"), cache: res.headers.get("cache-control") };
  } finally { console.error = orig; }
}

test("config: one file serves the proposals routes, POST/GET, rate limit within Free-plan bounds", () => {
  assert.deepEqual(config.path, ["/api/proposals/:id", "/api/proposals/:id/approve", "/api/proposals/:id/reject"]);
  assert.deepEqual(config.method, ["GET", "POST"]);
  assert.ok(config.rateLimit && config.rateLimit.windowSize! <= 180);
  // security-expert's rule (docs/security/console-rules.md): 20 requests per 60 s on proposals.mts, incl. Approve
  assert.equal(config.rateLimit!.windowLimit, 20);
  assert.equal(config.rateLimit!.windowSize, 60);
});

test("approve refuses outside production (D-003)", async () => {
  Object.assign(process.env, GOOD); // the approve route is an auth route, so the public pair must be present
  try {
    for (const c of ["deploy-preview", "branch-deploy", "dev"]) {
      const res = await approve(post({}), ctx(c));
      assert.equal(res.status, 403, c);
      assert.equal(res.headers.get("cache-control"), "no-store");
    }
    const ok = await approve(post({}), ctx("production"));
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("cache-control"), "no-store");
    const wrong = await approve(post({}, "/api/proposals/abcd1234/reject"), ctx("production"));
    assert.equal(wrong.status, 404);
  } finally { for (const k of Object.keys(GOOD)) delete process.env[k]; }
});

test("Claude functions fail closed when the AI Gateway base URL is set", async () => {
  const h = (env: Env) => guarded(async () => json(200, { ok: true }), { claude: true, env });
  assert.equal((await h({ ANTHROPIC_API_KEY: "k", ANTHROPIC_BASE_URL: "https://gw.example" })(post({}), ctx("production"))).status, 500);
  assert.equal((await h({})(post({}), ctx("production"))).status, 500);
  assert.equal((await h({ ANTHROPIC_API_KEY: "k" })(post({}), ctx("production"))).status, 200);
});

test("unexpected errors return a generic 500 with the request id, no stack", async () => {
  const orig = console.error; console.error = () => {};
  try {
    const res = await guarded(async () => { throw new Error("secret detail"); }, { env: {} })(post({}), ctx("production"));
    assert.equal(res.status, 500);
    const body = await res.json();
    assert.deepEqual(body, { error: "internal error", requestId: "req-1" });
  } finally { console.error = orig; }
});

// ---- D-007 (Accepted 2026-12-14): a Supabase secret key must never exist ----

test("every Function fails closed when a forbidden Supabase variable NAME is set, even without auth options", async () => {
  const names = [
    "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_JWT_SECRET",
    "SUPABASE_SERVICE_ROLE_KEY_OLD", "VITE_SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_SUPABASE_SECRET",
    // F-03: the names the old regex missed
    "SUPABASE_SERVICE_KEY", "VITE_SUPABASE_SERVICE_KEY", "NEXT_PUBLIC_SUPABASE_SERVICE_KEY",
    "supabase_service_key", "MY_SERVICE_KEY", "SERVICE_ROLE", "SUPABASE_SERVICE",
  ];
  for (const name of names) {
    const r = await run({ ...GOOD, [name]: "EXAMPLEvalue-that-must-never-be-echoed" });
    assert.equal(r.status, 500, name);
    assert.deepEqual(JSON.parse(r.text), { error: "misconfigured" }, name);
    assert.equal(r.ran, false, `${name}: handler must not run`);
    assert.equal(r.cache, "no-store");
    assert.ok(r.logs.includes(name), `${name}: the name is logged`);
    assert.ok(!r.logs.includes("EXAMPLEvalue") && !r.text.includes("EXAMPLEvalue"), `${name}: the value is never logged or returned`);
  }
});

test("a variable that is set but empty still counts as set", async () => {
  for (const name of ["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SERVICE_KEY", "SUPABASE_SECRET_KEY", "SUPABASE_JWT_SECRET"]) {
    const r = await run({ ...GOOD, [name]: "" });
    assert.equal(r.status, 500, name);
    assert.deepEqual(JSON.parse(r.text), { error: "misconfigured" }, name);
    assert.equal(r.ran, false, name);
  }
});

test("canonical name rule (F-03): SUPABASE_SERVICE_KEY is found, by name only", () => {
  assert.deepEqual(findForbiddenSupabaseSecrets({ ...GOOD, SUPABASE_SERVICE_KEY: "EXAMPLEvalue" }), ["SUPABASE_SERVICE_KEY"]);
  assert.deepEqual(findForbiddenSupabaseSecrets({ SUPABASE_SERVICE_KEY: "", SUPABASE_JWT_SECRET: "" }), ["SUPABASE_JWT_SECRET", "SUPABASE_SERVICE_KEY"]);
});

test("canonical name rule has no false positives on names we really use", () => {
  const env: Env = {
    ...GOOD, ANTHROPIC_API_KEY: "x", GITHUB_TOKEN: "x", GITHUB_READ_TOKEN: "x", JOB_HMAC_KEY: "x", GITHUB_OWNER: "x",
    GITHUB_REPO: "x", AGENT_DAILY_TOKEN_BUDGET: "1", CONSOLE_COMMITS_ENABLED: "true", NODE_VERSION: "22",
    SERVICES: "x", SUPABASE_URL_NOTE: "x",
  };
  assert.deepEqual(findForbiddenSupabaseSecrets(env), []);
});

test("fails closed on a secret VALUE under any name: sb_secret_ prefix, embedded, or a legacy service_role JWT", async () => {
  const cases: Record<string, Env> = {
    "sb_secret_ under an innocent name": { DATABASE_KEY: SECRET_KEY },
    "sb_secret_ inside a longer value": { NOTES: `key=${SECRET_KEY};region=us` },
    "service_role JWT under SUPABASE_KEY": { SUPABASE_KEY: SERVICE_ROLE_JWT },
    "service_role JWT pasted into the public key": { VITE_SUPABASE_PUBLISHABLE_KEY: SERVICE_ROLE_JWT },
    "sb_secret_ pasted into the public key": { VITE_SUPABASE_PUBLISHABLE_KEY: SECRET_KEY },
  };
  for (const [label, extra] of Object.entries(cases)) {
    const r = await run({ ...GOOD, ...extra }, { auth: true });
    assert.equal(r.status, 500, label);
    assert.equal(r.ran, false, label);
    assert.ok(!r.logs.includes("EXAMPLE") && !r.text.includes("EXAMPLE"), `${label}: no value in logs or body`);
  }
});

test("no false positives: the public pair, an anon JWT and ordinary variables pass the forbidden check", async () => {
  assert.deepEqual(findForbiddenSupabaseSecrets({ ...GOOD, LEGACY_ANON: ANON_JWT, ANTHROPIC_API_KEY: "sk-ant-EXAMPLE", NODE_VERSION: "22", JOB_HMAC_KEY: "EXAMPLE" }), []);
  const r = await run({ ...GOOD, LEGACY_ANON: ANON_JWT }, { auth: true });
  assert.equal(r.status, 200);
  assert.equal(r.ran, true);
});

test("auth Functions need the public pair; other Functions don't", async () => {
  assert.equal((await run({})).status, 200, "non-auth Function runs without the pair");
  const bad: Record<string, Env> = {
    "URL missing": { VITE_SUPABASE_PUBLISHABLE_KEY: GOOD.VITE_SUPABASE_PUBLISHABLE_KEY },
    "key missing": { VITE_SUPABASE_URL: GOOD.VITE_SUPABASE_URL },
    "http URL": { ...GOOD, VITE_SUPABASE_URL: "http://abcdefghijklmnopqrst.supabase.co" },
    "URL with a path": { ...GOOD, VITE_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co/auth/v1" },
    "other host": { ...GOOD, VITE_SUPABASE_URL: "https://evil.example" },
    "look-alike host": { ...GOOD, VITE_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co.evil.example" },
    "wildcard host": { ...GOOD, VITE_SUPABASE_URL: "https://*.supabase.co" },
    "legacy anon JWT as the key": { ...GOOD, VITE_SUPABASE_PUBLISHABLE_KEY: ANON_JWT },
    "key without the prefix": { ...GOOD, VITE_SUPABASE_PUBLISHABLE_KEY: "EXAMPLE0123456789abcdef0123" },
  };
  for (const [label, env] of Object.entries(bad)) {
    const r = await run(env, { auth: true });
    assert.equal(r.status, 500, label);
    assert.deepEqual(JSON.parse(r.text), { error: "misconfigured" }, label);
    assert.equal(r.ran, false, label);
  }
  assert.equal((await run(GOOD, { auth: true })).status, 200, "the correct pair passes");
});

test("supabaseProjectOrigin accepts only https://<ref>.supabase.co", () => {
  assert.equal(supabaseProjectOrigin("https://abcdefghijklmnopqrst.supabase.co"), "https://abcdefghijklmnopqrst.supabase.co");
  assert.equal(supabaseProjectOrigin("https://abcdefghijklmnopqrst.supabase.co/"), "https://abcdefghijklmnopqrst.supabase.co");
  for (const bad of [
    undefined, "", "abcdefghijklmnopqrst.supabase.co", "https://supabase.co", "https://a.b.supabase.co",
    "https://abcdefghijklmnopqrst.supabase.co:8443", "https://user@abcdefghijklmnopqrst.supabase.co",
    "https://abcdefghijklmnopqrst.supabase.co?x=1", "https://abcdefghijklmnopqrst.supabase.co/#x", "https://abc_def.supabase.co",
  ]) assert.equal(supabaseProjectOrigin(bad), null, String(bad));
});
