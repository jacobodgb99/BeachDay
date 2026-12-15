// The forecast app (/): pick a beach, today's score with reasons, the next days, the NWS link (D-002), attribution (CC BY 4.0), the
// requests it makes, and the error states. Open-Meteo is served from tests/fixtures (or a synthetic day), never the network.
// Marked fixme only while index.html is the wave-0 stub; it switches on by itself when Remy replaces it. Finders live in helpers/ui.ts.
import { c, ATTRIBUTION, FLAGS_NOTICE, NWS_LINK_TEXT } from "./helpers/copy.ts";
import { expect, test } from "./helpers/fixtures.ts";
import { claimsSafeToSwim } from "./helpers/safety.ts";
import { fixmeWhileStub } from "./helpers/ui-state.ts";
import { pickBeach, SCORE_LABEL } from "./helpers/ui.ts";

test.beforeEach(() => fixmeWhileStub("index.html", "Remy"));

test.describe("forecast: today", () => {
  test("a beach shows its score as label and number, with reasons, and the app never says safe to swim", async ({ page, openMeteo }) => {
    await page.goto("/");
    const main = page.getByRole("main");
    await expect(main).toContainText(SCORE_LABEL); // colour is never the only signal: the label is text
    await expect(main.getByText(/\b(100|[1-9]?\d)\b/).first()).toBeVisible(); // and so is the number
    // The score reads out as "Great, score 86 of 100" (Wren's score.a11y): some element carries that accessible name.
    await expect(page.getByLabel(/^(Great|Good|Fair|Poor), score \d{1,3} of 100$/).first()).toBeAttached();
    expect(claimsSafeToSwim(await page.locator("body").innerText())).toBe(false); // D-002: a denial is fine, a promise is not
    expect(openMeteo.calls.some((x) => x.kind === "forecast")).toBe(true);
  });

  test("the NWS link has the exact text, an https href on weather.gov, and the lifeguard and flags notice sits beside it (D-002)", async ({ page }) => {
    await page.goto("/");
    const link = page.getByRole("link", { name: NWS_LINK_TEXT, exact: true });
    await expect(link.first()).toBeVisible();
    const href = (await link.first().getAttribute("href"))!;
    const u = new URL(href);
    expect(u.protocol).toBe("https:");
    expect(u.hostname).toMatch(/(^|\.)weather\.gov$/);
    if ((await link.first().getAttribute("target")) === "_blank") expect(await link.first().getAttribute("rel")).toMatch(/noopener[\s\S]*noreferrer|noreferrer[\s\S]*noopener/);
    await expect(page.getByText(FLAGS_NOTICE).first()).toBeVisible();
    await expect(page.getByText(c("notice.flags"), { exact: false }).first()).toBeVisible();
  });

  test("attribution: Open-Meteo is credited with a link, and the page says the score is our own", async ({ page }) => {
    await page.goto("/");
    const credit = page.getByRole("link", { name: ATTRIBUTION });
    await expect(credit.first()).toBeVisible();
    expect(new URL((await credit.first().getAttribute("href"))!).hostname).toBe("open-meteo.com");
    await expect(page.getByText(c("attribution.note")).first()).toBeVisible(); // "Beach Day turns this data into a score."
  });

  test("the app asks for what the contract says: one forecast and one marine request, imperial units, Miami time, no rip-current variable", async ({ page, openMeteo }) => {
    await page.goto("/");
    await expect.poll(() => openMeteo.calls.filter((x) => x.kind === "marine").length).toBeGreaterThan(0);
    const forecast = openMeteo.calls.filter((x) => x.kind === "forecast");
    const marine = openMeteo.calls.filter((x) => x.kind === "marine");
    expect(forecast).toHaveLength(1);
    expect(marine).toHaveLength(1);
    const f = forecast[0]!.params, m = marine[0]!.params;
    expect(f.timezone).toBe("America/New_York");
    expect([f.temperature_unit, f.wind_speed_unit, f.precipitation_unit]).toEqual(["fahrenheit", "mph", "inch"]);
    expect(Number(f.forecast_days)).toBeGreaterThanOrEqual(5);
    expect(Number(f.forecast_days)).toBeLessThanOrEqual(16);
    for (const v of ["apparent_temperature", "precipitation_probability", "wind_gusts_10m", "weather_code", "uv_index", "is_day"]) expect(f.hourly).toContain(v);
    expect(m.length_unit).toBe("imperial");
    for (const v of ["wave_height", "sea_surface_temperature"]) expect(m.hourly).toContain(v);
    expect(JSON.stringify(openMeteo.calls)).not.toMatch(/rip_current/i); // there is no such variable (D-002)
  });

  test("a stormy day shows the thunder advisory and is not Great", async ({ page, openMeteo }) => {
    openMeteo.scenario = "stormy";
    await page.goto("/");
    await expect(page.getByText(/leave the beach when you hear thunder/i).first()).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText(/\bGreat\b/);
  });

  test("marine data missing: the score still shows and the page says wave data is unavailable", async ({ page, openMeteo }) => {
    openMeteo.scenario = "marineNull";
    await page.goto("/");
    await expect(page.getByRole("main")).toContainText(SCORE_LABEL);
    await expect(page.getByText(c("status.marineMissing")).first()).toBeVisible();
  });

  test("signed out at launch: no request to Supabase, no dialog, no alert (AC-A1)", async ({ page, supabase }) => {
    await page.goto("/");
    await expect(page.getByRole("main")).toContainText(SCORE_LABEL);
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(supabase.calls).toEqual([]);
  });
});

test.describe("forecast: beaches and days", () => {
  test("pick another beach: the page asks again for that beach and remembers the choice after a reload (SC 3.3.7)", async ({ page, openMeteo }) => {
    await page.goto("/");
    await expect(page.getByRole("main")).toContainText(SCORE_LABEL);
    const before = openMeteo.calls.length;
    await pickBeach(page, /Fort Lauderdale/i);
    await expect.poll(() => openMeteo.calls.length).toBeGreaterThan(before);
    const asked = openMeteo.calls.slice(before).find((x) => x.kind === "forecast")!;
    expect(Number(asked.params.latitude)).toBeCloseTo(26.12, 1);
    await page.reload();
    await expect(page.getByText(/Fort Lauderdale/i).first()).toBeVisible();
  });

  test("the next days: five or more days, each with a verdict and a score", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("tab", { name: c("tab.days") }).or(page.getByRole("link", { name: c("tab.days") })).or(page.getByRole("button", { name: c("tab.days") })).first().click();
    const rows = page.getByLabel(/score \d{1,3} of 100|no score for this day/);
    expect(await rows.count()).toBeGreaterThanOrEqual(5);
  });
});

test.describe("forecast: when things go wrong", () => {
  test("a forecast error says so plainly, and Try again recovers", async ({ page, openMeteo }) => {
    openMeteo.forecastFails = 503;
    await page.goto("/");
    const retry = page.getByRole("button", { name: c("action.tryAgain"), exact: true });
    await expect(retry).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText(/NaN|undefined|null/);
    openMeteo.forecastFails = null;
    await retry.click();
    await expect(page.getByRole("main")).toContainText(SCORE_LABEL);
  });

  test("an Open-Meteo 429 is a calm message, not a crash", async ({ page, openMeteo }) => {
    openMeteo.forecastFails = 429;
    await page.goto("/");
    await expect(page.getByRole("button", { name: c("action.tryAgain"), exact: true })).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText(/NaN|undefined/);
  });
});
