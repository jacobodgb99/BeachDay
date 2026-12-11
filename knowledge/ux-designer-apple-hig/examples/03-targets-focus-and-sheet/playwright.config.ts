import { defineConfig, devices } from "@playwright/test";
export default defineConfig({ testDir: "./tests", projects: [{ name: "android", use: { ...devices["Pixel 7"], hasTouch: true } }] });
