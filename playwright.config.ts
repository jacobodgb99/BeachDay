// Playwright: end-to-end and accessibility tests in Chromium against the BUILT site (vite preview of dist/), so hashed assets and
// the service worker behave like production. Every outside service is mocked at the network layer (tests/e2e/helpers): Open-Meteo,
// Supabase, and our own /api/* console Functions. A catch-all route aborts and records any other off-origin request.
//
// Run (npm-free, see docs/05-testing-and-accessibility.md section 1):
//   npx playwright test --trace off                      all projects (the build runs first)
//   npx playwright test --project=phone --trace off      one project
//   BD_E2E_SKIP_BUILD=1 npx playwright test --trace off  reuse the snapshot of the last e2e build (no rebuild)
//
// Stability (lessons from knowledge/qa-engineer/examples/04, the 2026-12-14 flake): a free random port per run shared with the
// workers through process.env, reuseExistingServer false (a leftover server must never serve a later run), one worker, roomy
// timeouts, no retries (a retry would hide the next real flake).
import { createServer, type AddressInfo } from "node:net";
import { defineConfig, devices } from "@playwright/test";
import { E2E_BUILD_ENV, E2E_DIST } from "./tests/e2e/helpers/env.ts";

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const s = createServer();
    s.unref();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });

// Set once by the main process; the workers re-evaluate this file but inherit the value, so every process agrees.
process.env.BD_E2E_PORT ??= String(await freePort());
const PORT = Number(process.env.BD_E2E_PORT);
const ORIGIN = `http://127.0.0.1:${PORT}`;

// The suite serves its own snapshot of dist/ (node_modules/.cache/beachday-e2e/dist), never dist/ itself: other builds in the same
// checkout rewrite dist/ at any time. BD_E2E_SKIP_BUILD=1 reuses the previous snapshot (and fails loudly if there is none).
const build = process.env.BD_E2E_SKIP_BUILD === "1" ? "" : "BEACHDAY_LOCAL_BUILD=1 npm run build && node tests/e2e/helpers/snapshot-dist.mjs && ";

// Phone layout specs run on the two phone projects; everything else on desktop and the iPhone-like phone.
const PIXEL_ONLY = /(forecast|info-pages|layout|offline)\.spec\.ts$/;

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  outputDir: "./test-results",
  forbidOnly: !!process.env.CI,
  retries: 0,
  fullyParallel: false,
  workers: Number(process.env.BD_E2E_WORKERS ?? 1),
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: ORIGIN,
    locale: "en-US",
    timezoneId: "America/New_York",
    serviceWorkers: "block", // UI specs: predictable routing. offline.spec.ts turns the service worker on for itself.
    trace: "off", // traces hold request and response bodies: turn on only to debug, never with a real token (doc 05 section 1)
    screenshot: "off",
    video: "off",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    permissions: ["clipboard-read", "clipboard-write"], // paste tests (SC 3.3.8) use a real Control+V
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"] },
      testIgnore: /layout\.spec\.ts$/,
    },
    {
      // iPhone-like on Chromium: 390 x 844 CSS px, 3x, touch, mobile viewport behaviour. This is NOT Safari: WebKit is not installed
      // here, so Safari-only behaviour (standalone, Add to Home Screen, safe areas) stays on the real-device pass (device-release-testing).
      name: "phone",
      testIgnore: /pwa-proof\.spec\.ts$/, // Pip's proof is not viewport-dependent: once, on desktop
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      // Pixel-like, Chromium: Playwright's own Pixel 7 preset (412 x 915, 2.625x, touch).
      name: "pixel",
      use: { ...devices["Pixel 7"] },
      testMatch: PIXEL_ONLY,
    },
  ],
  webServer: {
    // The e2e build is a LOCAL build with a fake public pair (tests/e2e/helpers/env.ts): never deploy this dist/.
    command: `${build}npx vite preview --bypass-lock --outDir ${E2E_DIST} --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: ORIGIN,
    reuseExistingServer: false,
    timeout: 240_000,
    env: { ...E2E_BUILD_ENV, BD_E2E_PORT: String(PORT) },
    stdout: "ignore",
    stderr: "pipe",
  },
});
