// The one `test` every e2e spec imports. Each test gets, before the page is used:
//   - a catch-all that ABORTS and RECORDS any off-origin request nobody mocked (`blocked`), so a forgotten real call fails loudly;
//   - Netlify's redirects and headers emulated (CSP enforced, `emulation.cspViolations`);
//   - Open-Meteo, Supabase and our /api/* console Functions answered from mocks (`openMeteo`, `supabase`, `consoleApi`);
//   - a remembered beach (option `beachId`, default south-beach; `test.use({ beachId: null })` is a first run, which shows the picker);
//   - the page clock pinned to 09:00 in Miami on the first day of the forecast data.
// At the end of every test: no blocked request, no CSP violation, no unmocked /api route. A test that provokes one on purpose clears it.
import { test as base, expect } from "@playwright/test";
import { installConsoleApi, type ConsoleApiMock } from "./console-api.ts";
import { installNetlifyEmulation, type Emulation } from "./netlify-emulation.ts";
import { installOpenMeteo, type OpenMeteoMock } from "./open-meteo.ts";
import { installSupabase, type SupabaseMock } from "./supabase.ts";

export interface Fixtures {
  blocked: string[];
  emulation: Emulation;
  openMeteo: OpenMeteoMock;
  supabase: SupabaseMock;
  consoleApi: ConsoleApiMock;
  /** The beach remembered from an earlier visit (localStorage["beachday.beachId"]); null = a first run, which shows the picker. */
  beachId: string | null;
}

/** localStorage key of the remembered beach (src/ui/forecast/store.ts KEYS.beach). */
export const BEACH_KEY = "beachday.beachId";

export const test = base.extend<Fixtures>({
  beachId: ["south-beach", { option: true }],
  blocked: async ({ context, baseURL }, use) => {
    const blocked: string[] = [];
    // Registered first = matched last: anything not routed below and not our origin is aborted and recorded.
    await context.route("**/*", (route) => {
      const url = route.request().url();
      if (url.startsWith(baseURL!) || url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
      blocked.push(url);
      return route.abort("blockedbyclient");
    });
    await use(blocked);
    expect(blocked, "off-origin requests nobody mocked").toEqual([]);
  },
  emulation: async ({ context, baseURL, blocked }, use) => {
    void blocked;
    const emulation = await installNetlifyEmulation(context, new URL(baseURL!).origin);
    await use(emulation);
    expect(emulation.cspViolations, "Content-Security-Policy violations (dist/_headers is enforced)").toEqual([]);
  },
  openMeteo: async ({ context, emulation }, use) => {
    void emulation;
    await use(await installOpenMeteo(context));
  },
  supabase: async ({ context, openMeteo }, use) => {
    await use(await installSupabase(context, () => openMeteo.now));
  },
  consoleApi: async ({ context, supabase }, use) => {
    void supabase;
    const api = await installConsoleApi(context);
    await use(api);
    expect(api.unmocked, "/api/* requests nobody mocked").toEqual([]);
  },
  page: async ({ page, context, consoleApi, openMeteo, beachId }, use) => {
    void consoleApi;
    // Seed the remembered beach only when none is stored, so a beach the person picks in the test survives a reload.
    if (beachId) {
      await context.addInitScript(([key, id]) => {
        try { if (localStorage.getItem(key!) === null) localStorage.setItem(key!, id!); } catch { /* storage blocked: first run */ }
      }, [BEACH_KEY, beachId]);
    }
    // Installed (not just fixed) so a test can jump over a timer: `await page.clock.runFor(61_000)` ends a 60 s resend cooldown.
    // Time still flows by itself after install, so debounces, timeouts and SSE behave as in a real browser.
    await page.clock.install({ time: openMeteo.now });
    await use(page);
  },
});

export { expect };
