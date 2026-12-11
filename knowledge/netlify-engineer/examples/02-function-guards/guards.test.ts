import { test } from "node:test";
import assert from "node:assert/strict";
import type { Context } from "@netlify/functions";
import approve, { config } from "./approve.ts";
import { guarded, json } from "./guards.ts";

const ctx = (deploy: string) => ({ deploy: { context: deploy, id: "d1", published: true }, requestId: "req-1" }) as unknown as Context;
const post = (body: unknown) => new Request("https://example.netlify.app/api/approve", { method: "POST", body: JSON.stringify(body) });

test("config: path, POST only, rate limit within Free-plan bounds", () => {
  assert.equal(config.path, "/api/approve");
  assert.deepEqual(config.method, ["POST"]);
  assert.ok(config.rateLimit && config.rateLimit.windowSize! <= 180);
});

test("approve refuses outside production (D-003)", async () => {
  for (const c of ["deploy-preview", "branch-deploy", "dev"]) {
    const res = await approve(post({ proposalId: "abcd1234" }), ctx(c));
    assert.equal(res.status, 403, c);
    assert.equal(res.headers.get("cache-control"), "no-store");
  }
  const ok = await approve(post({ proposalId: "abcd1234" }), ctx("production"));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("cache-control"), "no-store");
});

test("Claude functions fail closed when the AI Gateway base URL is set", async () => {
  const h = (env: Record<string, string | undefined>) => guarded(async () => json(200, { ok: true }), { claude: true, env });
  assert.equal((await h({ ANTHROPIC_API_KEY: "k", ANTHROPIC_BASE_URL: "https://gw.example" })(post({}), ctx("production"))).status, 500);
  assert.equal((await h({})(post({}), ctx("production"))).status, 500);
  assert.equal((await h({ ANTHROPIC_API_KEY: "k" })(post({}), ctx("production"))).status, 200);
});

test("unexpected errors return a generic 500 with the request id, no stack", async () => {
  const orig = console.error; console.error = () => {};
  try {
    const res = await guarded(async () => { throw new Error("secret detail"); })(post({}), ctx("production"));
    assert.equal(res.status, 500);
    const body = await res.json();
    assert.deepEqual(body, { error: "internal error", requestId: "req-1" });
  } finally { console.error = orig; }
});
