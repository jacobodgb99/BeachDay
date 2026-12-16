// The harness tests itself. These run against whatever is built (stubs today, the real pages later) and prove that the mocks answer,
// that the guards bite (a forgotten real call, an inline script, a cookie-only request all fail loudly), and that the Netlify
// behaviour vite preview lacks (redirects, CSP) is emulated. If one of these fails, trust no other e2e result until it is fixed.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "./helpers/fixtures.ts";
import { AGENTS, API_ERROR_STATUS } from "./helpers/console-api.ts";
import { ANA, LEAD, PUBLISHABLE_KEY, STORAGE_KEY, SUPABASE_URL } from "./helpers/supabase.ts";

const ROOT = resolve(import.meta.dirname, "..", "..");
const titleOf = (entry: string) => /<title>([^<]*)<\/title>/.exec(readFileSync(join(ROOT, entry), "utf8"))?.[1];

test.describe("harness: pages and Netlify emulation", () => {
  for (const [path, entry] of [
    ["/", "index.html"],
    ["/console/", "console/index.html"],
    ["/how-it-works/", "how-it-works/index.html"],
    ["/resources/", "resources/index.html"],
    ["/guide/", "guide/index.html"],
    ["/auth/callback", "auth/index.html"], // a 200 rewrite from netlify.toml, which vite preview does not do
    ["/auth/confirm?type=email", "auth/index.html"],
    ["/console/anything", "console/index.html"],
  ] as const) {
    test(`${path} serves ${entry}`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      // The static <title> is only the first paint: each screen sets its own ("Resources · Beach Day"), so the brand is the stable part.
      await expect(page).toHaveTitle(/Beach Day/);
      expect(titleOf(entry)).toMatch(/Beach Day/);
      // A rewrite keeps the address. The auth landing page then strips ?type= and ?token_hash= itself (a one-time link must not stay in history).
      const want = path.startsWith("/auth/") ? path.split("?")[0]! : path;
      expect(new URL(page.url()).pathname + (path.startsWith("/auth/") ? "" : new URL(page.url()).search)).toBe(want);
    });
  }

  test("the Content-Security-Policy from dist/_headers is enforced (an inline script is blocked and recorded)", async ({ page, emulation }) => {
    expect(emulation.cspEnforced, "dist/_headers must hold a CSP (run the build)").toBe(true);
    await page.goto("/");
    await page.evaluate(() => {
      const s = document.createElement("script");
      s.textContent = "window.__inline = 1";
      document.head.append(s);
    });
    expect(await page.evaluate(() => (window as unknown as { __inline?: number }).__inline)).toBeUndefined();
    await expect.poll(() => emulation.cspViolations.length).toBeGreaterThan(0);
    expect(emulation.cspViolations[0]).toContain("script-src");
    emulation.cspViolations.length = 0; // the point was made; keep the end-of-test check quiet
  });
});

test.describe("harness: the guards bite", () => {
  test("an allowed host with an endpoint nobody mocked is aborted and recorded (the catch-all)", async ({ page, blocked }) => {
    await page.goto("/");
    // The CSP allows api.open-meteo.com, but only /v1/forecast is mocked: an archive call is a forgotten real call.
    const failed = await page.evaluate(() => fetch("https://api.open-meteo.com/v1/archive?latitude=1&longitude=1").then(() => false, () => true));
    expect(failed).toBe(true);
    expect(blocked).toEqual(["https://api.open-meteo.com/v1/archive?latitude=1&longitude=1"]);
    blocked.length = 0; // the point was made; keep the end-of-test check quiet
  });

  test("Claude and GitHub are unreachable from the browser: the CSP stops them before the network, and says so", async ({ page, blocked, emulation }) => {
    await page.goto("/");
    for (const url of ["https://api.anthropic.com/v1/messages", "https://api.github.com/repos/x/y/git/refs/heads/main"]) {
      expect(await page.evaluate((u) => fetch(u, { method: "POST" }).then(() => false, () => true), url)).toBe(true);
    }
    await expect.poll(() => emulation.cspViolations.filter((v) => v.startsWith("connect-src")).length).toBe(2);
    expect(blocked).toEqual([]); // never reached the route layer: the commit path is our /api only
    emulation.cspViolations.length = 0;
  });
});

test.describe("harness: Open-Meteo mock", () => {
  test.use({ beachId: null }); // a first run: the app itself asks Open-Meteo nothing, so `calls` holds only this test's requests
  test("forecast and marine answer, a comma list gives an array, a failure is HTTP 503", async ({ page, openMeteo }) => {
    await page.goto("/");
    const get = (u: string) => page.evaluate(async (url) => { const r = await fetch(url); return { status: r.status, body: await r.json() }; }, u);
    const one = await get("https://api.open-meteo.com/v1/forecast?latitude=25.78&longitude=-80.13&timezone=America%2FNew_York");
    expect(one.status).toBe(200);
    expect(one.body.hourly.wind_gusts_10m.length).toBeGreaterThan(24);
    const two = await get("https://api.open-meteo.com/v1/forecast?latitude=25.78,26.12&longitude=-80.13,-80.104");
    expect(Array.isArray(two.body) && two.body.length).toBe(2);
    const marine = await get("https://marine-api.open-meteo.com/v1/marine?latitude=25.79&longitude=-80.12");
    expect(marine.body.hourly.wave_height.length).toBeGreaterThan(24);
    openMeteo.scenario = "marineNull";
    const nulls = await get("https://marine-api.open-meteo.com/v1/marine?latitude=25.79&longitude=-80.12");
    expect(nulls.body.hourly.wave_height.every((v: unknown) => v === null)).toBe(true);
    openMeteo.forecastFails = 503;
    expect((await get("https://api.open-meteo.com/v1/forecast?latitude=25.78&longitude=-80.13")).status).toBe(503);
    expect(openMeteo.calls.map((c) => c.kind)).toEqual(["forecast", "forecast", "marine", "marine", "forecast"]);
  });

  test("the pinned clock is 09:00 in Miami on the first day of the data", async ({ page, openMeteo }) => {
    await page.goto("/");
    const local = await page.evaluate(() => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", dateStyle: "short", timeStyle: "short", hourCycle: "h23" }).format(new Date()));
    expect(local).toContain("09:00");
    expect(Math.abs((await page.evaluate(() => Date.now())) - openMeteo.now.getTime())).toBeLessThan(60_000);
  });
});

test.describe("harness: Supabase mock", () => {
  const call = (page: import("@playwright/test").Page, path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
    page.evaluate(async ([url, i]) => { const r = await fetch(url as string, i as RequestInit); return { status: r.status, text: await r.text() }; }, [`${SUPABASE_URL}${path}`, init] as const);

  test("password grant, wrong password, JWKS, profiles under a role, and an unmocked path", async ({ page, supabase }) => {
    await page.goto("/");
    const headers = { apikey: PUBLISHABLE_KEY, "content-type": "application/json" };
    const ok = await call(page, "/auth/v1/token?grant_type=password", { method: "POST", headers, body: JSON.stringify({ email: LEAD.email, password: LEAD.password }) });
    expect(ok.status).toBe(200);
    const session = JSON.parse(ok.text);
    expect(session.access_token.split(".")).toHaveLength(3);
    const bad = await call(page, "/auth/v1/token?grant_type=password", { method: "POST", headers, body: JSON.stringify({ email: LEAD.email, password: "nope" }) });
    expect(bad.status).toBe(400);
    expect(JSON.parse(bad.text).error_code).toBe("invalid_credentials");
    expect(JSON.parse((await call(page, "/auth/v1/.well-known/jwks.json")).text).keys[0]).toMatchObject({ alg: "ES256", kty: "EC", crv: "P-256" });
    expect(JSON.parse((await call(page, `/rest/v1/profiles?select=role&id=eq.${LEAD.id}`)).text)).toEqual([{ role: "super_admin" }]);
    expect(JSON.parse((await call(page, `/rest/v1/profiles?select=role&id=eq.${ANA.id}`)).text)).toEqual([{ role: "user" }]);
    expect((await call(page, "/auth/v1/nonsense")).status).toBe(404);
    expect(supabase.calls.every((c) => !JSON.stringify(c).match(/sb_secret_|service_role/))).toBe(true);
  });

  test("a seeded session lands in localStorage once per tab, so a sign-out is not undone by a reload", async ({ page, supabase }) => {
    await supabase.signedIn(LEAD);
    await page.goto("/");
    expect(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)!).user.email, STORAGE_KEY)).toBe(LEAD.email);
    await page.evaluate((k) => localStorage.removeItem(k), STORAGE_KEY);
    await page.reload();
    expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).toBeNull();
  });
});

test.describe("harness: console /api mock behaves like the guard", () => {
  const api = (page: import("@playwright/test").Page, path: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
    page.evaluate(async ([p, i]) => { const r = await fetch(p as string, i as RequestInit); return { status: r.status, text: await r.text(), cache: r.headers.get("cache-control") }; }, [path, init] as const);
  const BEARER = { authorization: "Bearer aaa.bbb.ccc" };

  test("no header is 401 no_token, a cookie alone is never a credential, a job MAC is refused, a bearer gets the list", async ({ page, consoleApi }) => {
    await page.goto("/");
    expect(JSON.parse((await api(page, "/api/agents")).text)).toEqual({ error: "no_token" });
    await page.evaluate(() => { document.cookie = "bd_session=old"; });
    expect((await api(page, "/api/agents")).status).toBe(401);
    const mac = await api(page, "/api/agents", { headers: { ...BEARER, "x-job-mac": "x" } });
    expect([mac.status, JSON.parse(mac.text)]).toEqual([403, { error: "job_mac_not_accepted" }]);
    const ok = await api(page, "/api/agents", { headers: BEARER });
    expect(ok.status).toBe(200);
    expect(ok.cache).toBe("no-store");
    expect(JSON.parse(ok.text)).toHaveLength(AGENTS.length);
    consoleApi.behave.gate = "not_super_admin";
    expect(JSON.parse((await api(page, "/api/agents", { headers: BEARER })).text)).toEqual({ error: "not_super_admin" });
    expect(consoleApi.calls).toHaveLength(5);
  });

  test("every code in the contract answers with its own status and a code-only body", async ({ page, consoleApi }) => {
    await page.goto("/");
    for (const [code, status] of Object.entries(API_ERROR_STATUS)) {
      consoleApi.behave.approve = [code as keyof typeof API_ERROR_STATUS];
      const r = await page.evaluate(() => fetch("/api/proposals/prop-1/approve", { method: "POST", headers: { authorization: "Bearer a.b.c", "content-type": "application/json" }, body: "{}" }).then(async (x) => ({ s: x.status, b: await x.json() })));
      expect([code, r.s, r.b]).toEqual([code, status, { error: code }]);
    }
  });

  test("chat answers as an SSE stream with delta frames, then done", async ({ page }) => {
    await page.goto("/");
    const text = await page.evaluate(() => fetch("/api/chat", { method: "POST", headers: { authorization: "Bearer a.b.c" }, body: JSON.stringify({ agentId: "x", conversationId: null, text: "hi" }) }).then((r) => r.text()));
    expect(text).toContain("event: delta\ndata: {\"text\":\"Hello from \"}");
    expect(text.trimEnd().endsWith("\"stopReason\":\"end_turn\"}")).toBe(true);
  });
});
