import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.PORT ?? 4173);
export default defineConfig({
  testDir: "./tests",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  use: {
    baseURL: `http://localhost:${PORT}`,
    timezoneId: "America/New_York",
    serviceWorkers: "block",          // UI specs: predictable routing (SW has its own spec)
    trace: "on-first-retry",
  },
  projects: [
    { name: "android", use: { ...devices["Pixel 7"] } },             // Chromium
    { name: "iphone", use: { ...devices["iPhone 15"] } },            // WebKit: needs the webkit browser
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: `node server.mjs`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    env: { PORT: String(PORT) },
  },
});
