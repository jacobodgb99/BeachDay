// Service worker, offline fallback and Cache Storage hygiene (AUTH-SW-01/02 at the browser level). Chromium only (Playwright's SW
// support). The worker is registered by the test itself, so the worker's own behaviour is proved today, before the forecast UI exists;
// the last test (the app shows the cached forecast offline) switches on when index.html stops being a stub.
// Routes: context.route (not page.route) so the SW's own fetches are seen (Playwright docs, service workers).
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import type { BrowserContext, Page } from "@playwright/test";
import { c } from "./helpers/copy.ts";
import { expect, test } from "./helpers/fixtures.ts";
import { PUBLISHABLE_KEY, SUPABASE_URL } from "./helpers/supabase.ts";
import { fixmeWhileStub } from "./helpers/ui-state.ts";
import { SCORE_LABEL } from "./helpers/ui.ts";

test.use({ serviceWorkers: "allow" });

const ROOT = resolve(import.meta.dirname, "..", "..");
test.beforeEach(() => {
  test.fixme(!existsSync(join(ROOT, "public", "sw.js")), "public/sw.js does not exist yet (Pip)");
});

async function registerWorker(page: Page): Promise<void> {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    await navigator.serviceWorker.ready;
  });
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration("/"))?.active?.state)).toBe("activated");
}

const cacheState = (page: Page) =>
  page.evaluate(async () => {
    const out: Record<string, string[]> = {};
    for (const name of await caches.keys()) out[name] = (await (await caches.open(name)).keys()).map((r) => r.url);
    return out;
  });

/** Offline the way a phone is: the mocks are removed first (Playwright keeps fulfilling routed requests while offline, example 01). */
async function goOffline(context: BrowserContext): Promise<void> {
  await context.unrouteAll({ behavior: "wait" });
  await context.setOffline(true);
}

test.describe("service worker", () => {
  test("installs, activates and precaches the shell; Cache Storage holds only the shell and the forecast data caches (AUTH-SW-02)", async ({ page }) => {
    await registerWorker(page);
    const state = await cacheState(page);
    expect(Object.keys(state).length).toBeGreaterThanOrEqual(1);
    expect(Object.keys(state).length).toBeLessThanOrEqual(2); // shell and Open-Meteo data, nothing user-specific
    const urls = Object.values(state).flat();
    expect(urls.some((u) => new URL(u).pathname === "/")).toBe(true);
    expect(urls.some((u) => new URL(u).pathname === "/offline.html")).toBe(true);
    for (const u of urls) expect(new URL(u).origin === new URL(page.url()).origin || /(^|\.)open-meteo\.com$/.test(new URL(u).hostname), u).toBe(true);
  });

  test("never stores /api/*, Supabase, credentialled or auth-parameter requests, and the page still gets its answers (AUTH-SW-01)", async ({ page, supabase }) => {
    await registerWorker(page);
    const before = await cacheState(page);
    await page.evaluate(async ([supa, key]) => {
      await fetch("/api/agents", { headers: { authorization: "Bearer aaa.bbb.ccc" } });
      await fetch("/api/agents");
      await fetch("/api/chat", { method: "POST", headers: { authorization: "Bearer aaa.bbb.ccc" }, body: "{}" });
      await fetch(`${supa}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: key! }, body: "{}" });
      await fetch(`${supa}/rest/v1/profiles?select=role`, { headers: { apikey: key!, authorization: "Bearer aaa.bbb.ccc" } });
      await fetch("/?code=abc&token_hash=def").catch(() => undefined);
      await fetch("/auth/callback?code=abc").catch(() => undefined);
    }, [SUPABASE_URL, PUBLISHABLE_KEY] as const);
    const after = await cacheState(page);
    expect(after).toEqual(before);
    expect(JSON.stringify(after)).not.toMatch(/supabase\.co|\/api\/|token_hash|code=|access_token|refresh_token/);
    expect(supabase.calls.length).toBeGreaterThan(0); // the requests really happened
  });

  test("offline: the shell and the info pages load from the precache, and a page that is network-only gets the offline page, not the browser's error", async ({ page, context }) => {
    await registerWorker(page);
    await goOffline(context);
    await page.reload();
    await expect(page).toHaveTitle(/Beach Day/);
    // /how-it-works/, /resources/ and /guide/ are precached by the worker (public/sw.js INFO_PAGES), so they open offline.
    await page.goto("/guide/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page).not.toHaveTitle(/offline/i);
    // /console/ is network only (never cached: it holds the session and the Approve button), so offline it gets /offline.html.
    await page.goto("/console/");
    await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
    await expect(page).toHaveTitle(/offline/i);
  });
});

test.describe("offline forecast", () => {
  test.beforeEach(() => fixmeWhileStub("index.html", "Remy"));

  test("after one online visit, an offline reload still shows the last forecast, says it is offline, and keeps the NWS link", async ({ page, context }) => {
    await page.goto("/");
    await expect(page.getByRole("main")).toContainText(SCORE_LABEL);
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await goOffline(context);
    await page.reload();
    await expect(page.getByRole("main")).toContainText(SCORE_LABEL);
    await expect(page.getByText(/^Offline · Updated/).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Official rip current forecast (National Weather Service)" }).first()).toBeVisible();
    await expect(page.getByText(c("error.offlineNoCache"))).toHaveCount(0); // there IS a cached forecast
  });
});
