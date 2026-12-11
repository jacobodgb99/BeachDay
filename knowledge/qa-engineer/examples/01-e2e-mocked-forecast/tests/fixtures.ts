// Shared test fixture: every test gets Open-Meteo mocked from recorded responses, a pinned clock,
// and a hard failure if the page tries to reach any other off-origin host.
import { test as base, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const fx = (name: string) => readFileSync(join(import.meta.dirname, "fixtures", name), "utf8");
export const FORECAST = fx("forecast.json");
export const MARINE = fx("marine.json");
// Fixtures were recorded on 2026-12-11; pin "now" to that day at 09:00 in Miami.
export const NOW = new Date("2026-12-11T09:00:00-05:00");

type Fixtures = { blocked: string[] };
export const test = base.extend<Fixtures>({
  blocked: async ({ context, baseURL }, use) => {
    const blocked: string[] = [];
    // Registered first = matched last: anything not routed below and not our origin is aborted.
    await context.route("**/*", (route) => {
      const url = route.request().url();
      if (url.startsWith(baseURL!)) return route.continue();
      blocked.push(url);
      return route.abort("blockedbyclient");
    });
    await context.route("https://api.open-meteo.com/v1/forecast?**", (r) =>
      r.fulfill({ body: FORECAST, contentType: "application/json" }));
    await context.route("https://marine-api.open-meteo.com/v1/marine?**", (r) =>
      r.fulfill({ body: MARINE, contentType: "application/json" }));
    await use(blocked);
  },
  page: async ({ page, blocked }, use) => {
    void blocked; // ensure routes are installed before the page is used
    await page.clock.setFixedTime(NOW);
    await use(page);
  },
});
export { expect };
