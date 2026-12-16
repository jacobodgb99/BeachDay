// AUTH-API matrix for every browser-facing /api/* route (doc 04 §5.2 route table, console rules §2, doc 05 AUTH-API).
// Real tokens (ES256, Juno's helper) and the REAL verifier (createVerifier) against fakeSupabase; nothing hits a network.
// Order under test: env guard → request guard (405, x-job-mac, URL credentials, Sec-Fetch-Site/Origin, bearer)
// → (approve: production, kill switch) → token → role. Early refusals make zero Supabase, GitHub and Claude calls.
import { readdirSync } from "node:fs";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Context } from "@netlify/functions";
import agents from "../../../netlify/functions/agents.mts";
import budget from "../../../netlify/functions/budget.mts";
import chat from "../../../netlify/functions/chat.mts";
import jobs from "../../../netlify/functions/jobs.mts";
import proposals from "../../../netlify/functions/proposals.mts";
import { log, redact } from "../../../netlify/functions/_lib/http.ts";
import { unsignedToken, hs256Token, defaultClaims, TEST_ISSUER } from "../../helpers/supabase-test-tokens.ts";
import { body, ctx, leadToken, request, rig, SITE, startBlobs, stopBlobs, userToken, type Rig } from "./harness.ts";

type Handler = (req: Request, context: Context) => Promise<Response>;
interface Route {
  name: string; file: string; handler: Handler; method: "GET" | "POST"; path: string; params: Record<string, string>;
  body?: unknown; approve?: boolean;
}

const PID = `p_${"a".repeat(32)}`;
const JID = `j_${"b".repeat(32)}`;

/** Every browser route. agent-run is not here: it takes only a job MAC (tested in jobs.test.ts). */
export const ROUTES: Route[] = [
  { name: "GET /api/agents", file: "agents.mts", handler: agents, method: "GET", path: "/api/agents", params: {} },
  { name: "GET /api/budget", file: "budget.mts", handler: budget, method: "GET", path: "/api/budget", params: {} },
  { name: "POST /api/budget", file: "budget.mts", handler: budget, method: "POST", path: "/api/budget", params: {}, body: { creditsUsed: 10 }, approve: true },
  { name: "POST /api/chat", file: "chat.mts", handler: chat, method: "POST", path: "/api/chat", params: {}, body: { agentId: "nope", conversationId: null, text: "hi" } },
  { name: "POST /api/jobs", file: "jobs.mts", handler: jobs, method: "POST", path: "/api/jobs", params: {}, body: { agentId: "nope", instruction: "x" } },
  { name: "GET /api/jobs", file: "jobs.mts", handler: jobs, method: "GET", path: "/api/jobs?agentId=qa-engineer", params: {} },
  { name: "GET /api/jobs/{id}", file: "jobs.mts", handler: jobs, method: "GET", path: `/api/jobs/${JID}`, params: { id: JID } },
  { name: "GET /api/proposals/{id}", file: "proposals.mts", handler: proposals, method: "GET", path: `/api/proposals/${PID}`, params: { id: PID } },
  { name: "POST /api/proposals/{id}/reject", file: "proposals.mts", handler: proposals, method: "POST", path: `/api/proposals/${PID}/reject`, params: { id: PID, action: "reject" } },
  { name: "POST /api/proposals/{id}/approve", file: "proposals.mts", handler: proposals, method: "POST", path: `/api/proposals/${PID}/approve`, params: { id: PID, action: "approve" }, body: { diffHash: "0".repeat(64) }, approve: true },
];

let r: Rig;
beforeAll(startBlobs);
afterAll(stopBlobs);
afterEach(async () => { await r?.close(); });

const call = (route: Route, init: Parameters<typeof request>[1] = {}, path = route.path) =>
  route.handler(request(path, { method: route.method, ...(route.body !== undefined ? { body: route.body } : {}), ...init }), ctx(route.params));

async function expectRefusal(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect([...res.headers.keys()].some((k) => k.startsWith("access-control-"))).toBe(false);
  expect(await body(res)).toEqual({ error: code });
}

it("the route list covers every Function file (a new route must join the matrix)", () => {
  const files = readdirSync("netlify/functions").filter((f) => f.endsWith(".mts") && f !== "agent-run-background.mts");
  expect([...new Set(ROUTES.map((x) => x.file))].sort()).toEqual(files.sort());
});

describe.each(ROUTES)("$name", (route) => {
  it("env guard first: a forbidden Supabase name (even empty) → 500 misconfigured, zero outbound calls", async () => {
    r = await rig();
    r.env.SUPABASE_SERVICE_ROLE_KEY = "";
    await expectRefusal(await call(route, { token: await leadToken(r), headers: { "x-job-mac": "x" } }), 500, "misconfigured");
    expect(r.outbound()).toEqual({ claude: 0, github: 0, supabase: 0 });
  });

  it("ANTHROPIC_BASE_URL set → 500 misconfigured (D-006)", async () => {
    r = await rig();
    r.env.ANTHROPIC_BASE_URL = "https://gateway.example";
    await expectRefusal(await call(route, { token: await leadToken(r) }), 500, "misconfigured");
  });

  it("a sb_secret_ value under any name → 500 misconfigured", async () => {
    r = await rig();
    r.env.INNOCENT = "xx sb_secret_abc";
    await expectRefusal(await call(route, { token: await leadToken(r) }), 500, "misconfigured");
  });

  it("AUTH-API-21/23: OPTIONS (a CORS preflight too) → 405, no Access-Control-Allow-* headers, zero outbound calls", async () => {
    r = await rig();
    await expectRefusal(await route.handler(request(route.path, { method: "OPTIONS" }), ctx(route.params)), 405, "method_not_allowed");
    const preflight = request(route.path, { method: "OPTIONS", headers: { origin: "https://evil.example", "access-control-request-method": "POST", "access-control-request-headers": "authorization" } });
    await expectRefusal(await route.handler(preflight, ctx(route.params)), 405, "method_not_allowed");
    expect(r.outbound()).toEqual({ claude: 0, github: 0, supabase: 0 });
  });

  it("AUTH-API-20: an old password-gate cookie (bd_session, __Host-session) and no bearer → 401 no_token; the cookie is ignored", async () => {
    r = await rig();
    for (const cookie of ["bd_session=abc.def", "__Host-session=abc", `sb-access-token=${await leadToken(r)}`]) {
      const res = await call(route, { headers: { cookie } });
      expect(res.headers.get("set-cookie")).toBeNull();
      await expectRefusal(res, 401, "no_token");
    }
    expect(r.outbound().supabase).toBe(0);
  });

  it("AUTH-API-23: a credential in the query (access_token, refresh_token, token, jwt, apikey, code, token_hash) → 400, zero outbound calls", async () => {
    r = await rig();
    for (const name of ["access_token", "refresh_token", "token", "jwt", "apikey", "code", "token_hash"]) {
      const path = `${route.path}${route.path.includes("?") ? "&" : "?"}${name}=abc`;
      await expectRefusal(await call(route, { token: await leadToken(r) }, path), 400, "credentials_in_url");
    }
    expect(r.outbound()).toEqual({ claude: 0, github: 0, supabase: 0 });
  });

  it("x-job-mac on a browser route → 403 job_mac_not_accepted, before the token", async () => {
    r = await rig();
    await expectRefusal(await call(route, { token: await leadToken(r), headers: { "x-job-mac": "A".repeat(43) } }), 403, "job_mac_not_accepted");
    expect(r.outbound().supabase).toBe(0);
  });

  it("a credential in the URL → 400 credentials_in_url", async () => {
    r = await rig();
    await expectRefusal(await call(route, { token: await leadToken(r) }, `${route.path}${route.path.includes("?") ? "&" : "?"}access_token=abc`), 400, "credentials_in_url");
  });

  if (route.method === "POST") {
    it("cross-site POST (Sec-Fetch-Site) → 403 cross_site, whatever the Origin", async () => {
      r = await rig();
      for (const site of ["cross-site", "same-site", "none"]) {
        await expectRefusal(await call(route, { token: await leadToken(r), headers: { "sec-fetch-site": site, origin: "https://beachday.example" } }), 403, "cross_site");
      }
    });
    it("AUTH-API-19: no Sec-Fetch-Site, wrong Origin, NO token → 403 (Origin before token)", async () => {
      r = await rig();
      await expectRefusal(await call(route, { headers: { origin: "https://evil.example" } }), 403, "cross_site");
      expect(r.outbound().supabase).toBe(0);
    });
  }

  it("no token → 401 no_token with WWW-Authenticate: Bearer", async () => {
    r = await rig();
    const res = await call(route);
    expect(res.headers.get("www-authenticate")).toBe("Bearer");
    await expectRefusal(res, 401, "no_token");
    expect(r.outbound().supabase).toBe(0);
  });

  it("alg none and HS256 confusion → 401 invalid_token with no Supabase call", async () => {
    r = await rig();
    await expectRefusal(await call(route, { token: unsignedToken(defaultClaims()) + "x" }), 401, "invalid_token");
    await expectRefusal(await call(route, { token: hs256Token("public-key-as-secret") }), 401, "invalid_token");
    expect(r.outbound().supabase).toBe(0);
  });

  it("expired, wrong iss, wrong aud → 401 invalid_token", async () => {
    r = await rig();
    const nowS = Math.floor(r.clock.ms / 1000);
    for (const claims of [{ exp: nowS - 10 }, { iss: TEST_ISSUER.replace("unittestref000001", "otherproject00001") }, { aud: "anon" }]) {
      await expectRefusal(await call(route, { token: await leadToken(r, claims) }), 401, "invalid_token");
    }
  });

  it("role user, no profile row, or a forged role claim → 403 not_super_admin", async () => {
    r = await rig({ profiles: { "22222222-2222-4222-8222-222222222222": "user" } });
    await expectRefusal(await call(route, { token: await userToken(r) }), 403, "not_super_admin");
    await expectRefusal(await call(route, { token: await leadToken(r, { user_role: "super_admin", app_metadata: { role: "super_admin" } }) }), 403, "not_super_admin");
    expect(r.outbound().claude + r.outbound().github).toBe(0);
  });

  it("Supabase unreachable → 503 auth_unavailable (fail closed)", async () => {
    r = await rig();
    r.sb.modes.profiles = "network";
    await expectRefusal(await call(route, { token: await leadToken(r) }), 503, "auth_unavailable");
  });

  it("super_admin passes the guard (the route answers; no guard code); AUTH-API-21: no-store, no CORS, no cookie on success too", async () => {
    r = await rig();
    const res = await call(route, { token: await leadToken(r), headers: { origin: SITE } });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect([...res.headers.keys()].some((k) => k.startsWith("access-control-"))).toBe(false);
    expect(res.headers.get("set-cookie")).toBeNull();
    const guardCodes = ["no_token", "invalid_token", "not_super_admin", "auth_unavailable", "misconfigured", "cross_site", "job_mac_not_accepted", "credentials_in_url", "method_not_allowed", "reauth_required", "not_production", "commits_disabled"];
    const text = await res.text();
    const code = res.headers.get("content-type")?.includes("json") ? (JSON.parse(text) as { error?: string }).error : undefined;
    expect(guardCodes).not.toContain(code);
    expect(res.status).toBeLessThan(500);
  });
});

// Approve and POST /api/budget (the baseline feeds Approve check #8; Juno's review) share the approve-level guard.
describe.each(ROUTES.filter((x) => x.approve))("Approve-level gate order (#1–#3 before the token; review D6): $name", (approve) => {

  it("Deploy Preview with NO token → 403 not_production, zero Supabase/GitHub calls (AUTH-APR-05)", async () => {
    r = await rig();
    const res = await approve.handler(request(approve.path, { method: "POST", body: approve.body }), ctx(approve.params, "deploy-preview"));
    await expectRefusal(res, 403, "not_production");
    expect(r.outbound()).toEqual({ claude: 0, github: 0, supabase: 0 });
  });

  it("kill switch: unset, TRUE or 1 → 403 commits_disabled with a valid token, zero calls (AUTH-APR-06)", async () => {
    r = await rig();
    for (const v of [undefined, "TRUE", "1"]) {
      r.env.CONSOLE_COMMITS_ENABLED = v;
      await expectRefusal(await call(approve, { token: await leadToken(r) }), 403, "commits_disabled");
    }
    expect(r.outbound()).toEqual({ claude: 0, github: 0, supabase: 0 });
  });

  it("x-job-mac beats everything except the env guard (#1)", async () => {
    r = await rig();
    const res = await approve.handler(request(approve.path, { method: "POST", body: approve.body, headers: { "x-job-mac": "m" } }), ctx(approve.params, "deploy-preview"));
    await expectRefusal(res, 403, "job_mac_not_accepted");
  });

  it("sign-in older than 600 s → 401 reauth_required (AUTH-APR-03)", async () => {
    r = await rig();
    const nowS = Math.floor(r.clock.ms / 1000);
    await expectRefusal(await call(approve, { token: await leadToken(r, { amr: [{ method: "password", timestamp: nowS - 601 }] }) }), 401, "reauth_required");
    await expectRefusal(await call(approve, { token: await leadToken(r, { amr: [{ method: "token_refresh", timestamp: nowS - 5 }] }) }), 401, "reauth_required");
    expect(r.outbound().github).toBe(0);
  });

  it("Auth server says the session is gone → 401 invalid_token; Auth down → 503", async () => {
    r = await rig();
    r.sb.modes.user = 403;
    await expectRefusal(await call(approve, { token: await leadToken(r) }), 401, "invalid_token");
    r.sb.modes.user = 500;
    await expectRefusal(await call(approve, { token: await leadToken(r) }), 503, "auth_unavailable");
    expect(r.outbound().github).toBe(0);
  });
});

it("AUTH-API-22: GET /api/agents as a signed-in user → 403 whose body names no agent, prompt or role", async () => {
  r = await rig();
  const res = await agents(request("/api/agents", { token: await userToken(r) }), ctx());
  const text = await res.text();
  expect(res.status).toBe(403);
  expect(JSON.parse(text)).toEqual({ error: "not_super_admin" });
  for (const leak of ["orchestrator", "agent-console-engineer", "Otto", "Morgan", "Personality", "claude-", "role", "user"]) {
    expect(text).not.toContain(leak);
  }
  expect(r.outbound().claude + r.outbound().github).toBe(0);
});

it("AUTH-LOG-01: the logger redacts authorization, apikey, cookie and any JWT- or secret-shaped string, at any depth", () => {
  const jwt = "eyJhbGciOiJFUzI1NiIsImtpZCI6ImsxIn0.eyJzdWIiOiIxMTExMTExMS0xMTExIn0.c2lnbmF0dXJlLXNpZ25hdHVyZQ";
  const entry = {
    route: "chat", status: 401,
    headers: { authorization: `Bearer ${jwt}`, apikey: "sb_publishable_abc", cookie: "bd_session=x", "set-cookie": "a=b", "x-job-mac": "A".repeat(43) },
    Authorization: "Bearer x", APIKEY: "y",
    note: `upstream said ${jwt} and sk-ant-api03-XYZ and github_pat_11ABC and ghp_DEF and sb_secret_GHI`,
    nested: [{ deeper: { token: "t", password: "p", text: `prefix ${jwt}` } }],
  };
  const out = JSON.stringify(redact(entry));
  for (const leak of [jwt, "eyJhbGci", "sb_publishable_abc", "bd_session", "a=b", "A".repeat(43), "sk-ant-api03-XYZ", "github_pat_11ABC", "ghp_DEF", "sb_secret_GHI", "Bearer x", '"y"', '"p"']) {
    expect(out, leak.slice(0, 16)).not.toContain(leak);
  }
  expect(out).toContain('"route":"chat"');
  expect(out).toContain('"status":401');

  const lines: string[] = [];
  const spy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { lines.push(a.map(String).join(" ")); });
  try {
    log(entry);
  } finally {
    spy.mockRestore();
  }
  expect(lines).toHaveLength(1);
  expect(lines[0]).not.toContain(jwt);
  expect(lines[0]).not.toContain("sb_secret_GHI");
  expect(() => JSON.parse(lines[0]!)).not.toThrow();                   // one structured JSON line
});
