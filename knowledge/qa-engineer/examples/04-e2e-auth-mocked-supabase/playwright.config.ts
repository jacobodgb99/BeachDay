import { defineConfig, devices } from "@playwright/test";
// Chromium only here (the iphone project needs WebKit, which this container lacks; see README).
const PORT = Number(process.env.PORT ?? 4175);
export default defineConfig({
  testDir: "./tests",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  use: {
    baseURL: `http://localhost:${PORT}`,
    timezoneId: "America/New_York",
    serviceWorkers: "block",
    trace: "on-first-retry",
    permissions: ["clipboard-read", "clipboard-write"],
  },
  projects: [{ name: "android", use: { ...devices["Pixel 7"] } }],
  webServer: {
    command: "node build.mjs && node server.mjs",
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    env: { PORT: String(PORT), BROKEN: process.env.BROKEN ?? "0" },
  },
});
