import { test, expect } from "./fixtures.ts";

test("shows today's noon conditions from the recorded fixtures", async ({ page, blocked }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Today at noon" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Forecast for 2026-12-11 loaded.");
  await expect(page.locator("#air")).toHaveText(/^\d+ °F$/);
  await expect(page.locator("#waves")).toHaveText(/^\d+\.\d ft$/);
  await expect(page.getByRole("link", { name: "Official rip current forecast (National Weather Service)" })).toBeVisible();
  await expect(page.getByText("safe to swim", { exact: false })).toHaveCount(0); // D-002
  expect(blocked).toEqual([]); // no real network calls
});

test("API error shows a plain message and Try again recovers", async ({ page, context }) => {
  let fail = true;
  await context.route("https://api.open-meteo.com/v1/forecast?**", (r) =>
    fail ? r.fulfill({ status: 503, body: "{}" }) : r.fallback());
  await page.goto("/");
  await expect(page.getByText("Couldn't load the forecast. Check again in a minute.")).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Today at noon" })).toBeVisible();
});

test("offline shows the offline message", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Today at noon" })).toBeVisible();
  // Observed with Playwright 1.63: routes still fulfil requests while the context is offline,
  // so remove the mocks first. With no routes, the requests reach the (offline) network stack
  // and fail, which is what a real phone does. No real call can escape while offline.
  await context.unrouteAll({ behavior: "wait" });
  await context.setOffline(true);
  // The retry button is hidden after a successful load; call its handler the way the app's
  // refresh-on-focus code would.
  await page.evaluate(() => (document.getElementById("retry") as HTMLButtonElement).click());
  await expect(page.getByText("You're offline. Connect to load the forecast.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("'today' follows Miami time, not the runner's clock", async ({ page }) => {
  // 23:30 in Miami on Dec 10 is already Dec 11 in UTC. The page must still pick Dec 10.
  await page.clock.setFixedTime(new Date("2026-12-10T23:30:00-05:00"));
  await page.goto("/");
  await expect(page.getByRole("status")).toHaveText("Forecast for 2026-12-10 loaded.");
});
