import { defineConfig, devices } from "@playwright/test";
export default defineConfig({ testDir: "./tests", use: { timezoneId: "America/New_York" }, projects: [{ name: "android", use: { ...devices["Pixel 7"] } }] });
