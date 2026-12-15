import { defineConfig, devices } from "@playwright/test";
// Chromium only here (the iphone project needs WebKit, which this container lacks; see README).
//
// Robust under load and under concurrent runs (the full runner failed 8 of 33 on the android project once, 33/33 alone,
// 2026-12-14; later AC-A2 failed with autocomplete="off" in a normal run):
// - a free random port per run, shared with the workers through process.env (PORT overrides it). With a fixed port, two
//   runners at once (or a leftover server) answer for each other, and the BROKEN=1 server (autocomplete="off", paste blocked)
//   can serve a normal run, which is exactly the AC-A2 failure;
// - reuseExistingServer is false: a busy port fails loudly instead of testing somebody else's build;
// - one worker and roomy timeouts: 34 short tests run in under a minute, and Chromium + axe + a CPU-bound neighbour need
//   more than the 5 s expect default; a retry would only hide a flake, so there is none.
process.env.QA04_PORT ??= process.env.PORT ?? String(20000 + Math.floor(Math.random() * 30000));
const PORT = Number(process.env.QA04_PORT);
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
