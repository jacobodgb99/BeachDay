import { defineConfig, devices } from "@playwright/test";
// Reuses example 01's site, server and fixtures.
const PORT = Number(process.env.PORT ?? 4174);
export default defineConfig({
  testDir: "./tests",
  use: { baseURL: `http://localhost:${PORT}`, timezoneId: "America/New_York", serviceWorkers: "block" },
  projects: [{ name: "android", use: { ...devices["Pixel 7"] } }],
  webServer: {
    command: "node ../01-e2e-mocked-forecast/server.mjs",
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    env: { PORT: String(PORT) },
  },
});
