import { defineConfig, devices } from "@playwright/test";
// Chromium only here (the iphone project needs WebKit, which this container lacks; see README).
//
// Robust under load (the full runner failed 8 of 33 on the android project once, 33/33 alone, 2026-12-14):
// - its own port (4177): 4173, 4174 and 4175 belong to the other qa and frontend examples, so nothing else can answer here;
// - reuseExistingServer is false: a server left over from an earlier run (for example the BROKEN=1 one) must never serve a later run;
// - one worker and roomy timeouts: 33 short tests run in about a minute, and Chromium + axe + a CPU-bound neighbour need
//   more than the 5 s expect default; a retry would only hide a flake, so there is none.
const PORT = Number(process.env.PORT ?? 4177);
export default defineConfig({
  testDir: "./tests",
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    timezoneId: "America/New_York",
    serviceWorkers: "block",
    trace: "off",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    permissions: ["clipboard-read", "clipboard-write"],
  },
  projects: [{ name: "android", use: { ...devices["Pixel 7"] } }],
  webServer: {
    command: "node build.mjs && node server.mjs",
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { PORT: String(PORT), BROKEN: process.env.BROKEN ?? "0" },
  },
});
