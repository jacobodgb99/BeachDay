// The forecast app (/): pick a beach, today's score with reasons, the next days, the NWS link (D-002), attribution (CC BY 4.0), the
// requests it makes, and the error states. Open-Meteo is served from tests/fixtures (or a synthetic day), never the network.
// A returning visitor has a remembered beach (fixture option beachId, default south-beach); a first run shows the picker and no forecast.
// Marked fixme only while index.html is a stub. Finders live in helpers/ui.ts.
import { c, ATTRIBUTION, FLAGS_NOTICE, NWS_LINK_TEXT } from "./helpers/copy.ts";
import { expect, test } from "./helpers/fixtures.ts";
import { claimsSafeToSwim } from "./helpers/safety.ts";
import { fixmeWhileStub } from "./helpers/ui-state.ts";
import { beachPicker, dayChipDescription, dayChips, pickBeach, SCORE_LABEL, scoreHeading } from "./helpers/ui.ts";

test.beforeEach(() => fixmeWhileStub("index.html", "Remy"));

test.describe("forecast: first run", () => {
  test.use({ beachId: null });

  test("with no remembered beach the picker shows, takes focus, and no forecast is requested yet", async ({ page, openMeteo }) => {
    await page.goto("/");
    const picker = beachPicker(page);
    await expect(picker).toBeVisible();
    await expect(picker).toBeEnabled(); // enabled once the beach list has loaded
    await expect(picker).toBeFocused();
    await expect(page.getByText(c("beach.pick.intro"))).toBeVisible();
    await expect(scoreHeading(page)).toHaveCount(0);
    expect(openMeteo.calls).toEqual([]);
    // 12 beaches from public/data/beaches.json, grouped by county; the first option is the prompt.
    expect(await picker.locator("option").count()).toBeGreaterThanOrEqual(13);
  });

  test("choosing a beach loads its forecast, and the choice is remembered after a reload (SC 3.3.7)", async ({ page, openMeteo }) => {
    await page.goto("/");
    await expect(beachPicker(page)).toBeEnabled();
    await pickBeach(page, "Fort Lauderdale Beach");
    await expect(scoreHeading(page)).toBeVisible();
    const asked = openMeteo.calls.find((x) => x.kind === "forecast")!;
    expect(Number(asked.params.latitude)).toBeCloseTo(26.12, 1);
    await page.reload();
    await expect(scoreHeading(page)).toBeVisible();
    await expect(beachPicker(page)).toHaveValue("fort-lauderdale");
    expect(await page.evaluate(() => localStorage.getItem("beachday.beachId"))).toBe("fort-lauderdale");
  });
});

test.describe("forecast: today", () => {
  test("a beach shows its score as label and number, with reasons, and the app never says safe to swim", async ({ page, openMeteo }) => {
    await page.goto("/");
    const main = page.getByRole("main");
    await expect(main).toContainText(SCORE_LABEL); // colour is never the only signal: the label is text
    await expect(main.getByText(/\b(100|[1-9]?\d)\b/).first()).toBeVisible(); // and so is the number
    // The score reads out as "Great, score 86 of 100" (Wren's score.a11y): some element carries that accessible name.
    await expect(scoreHeading(page)).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: c("reasons.title") })).toBeVisible(); // "Why this score"
    expect(await page.locator(".reasons li").count()).toBeGreaterThan(0);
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
    // The National Weather Service: weather.gov, or its NOAA hosts (the beaches' surf-zone products live on tgftp.nws.noaa.gov).
    expect(u.hostname).toMatch(/(^|\.)(weather\.gov|noaa\.gov)$/);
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

  test("thunder at 2 pm: the advisory shows with the hour, and the best window moves to the hours before it", async ({ page, openMeteo }) => {
    openMeteo.scenario = "stormy";
    await page.goto("/");
    await expect(page.getByText(c("advisory.thunder.title"))).toBeVisible(); // "Lightning risk"
    await expect(page.getByText(/Thunderstorms likely from 2 pm\. Leave the beach when you hear thunder\./)).toBeVisible();
    // docs/01 section 3: the hours in the storm are capped, the day score is the best run of 3+ hours, so the window ends at 2 pm.
    await expect(page.getByText(/^Best 9 am–2 pm$/)).toBeVisible();
  });

  test("marine data missing: the score still shows and the page says wave data is unavailable", async ({ page, openMeteo }) => {
    openMeteo.scenario = "marineNull";
    await page.goto("/");
    await expect(page.getByRole("main")).toContainText(SCORE_LABEL);
    await expect(page.getByText(c("advisory.marine_missing.title"))).toBeVisible();
    await expect(page.getByText(c("advisory.marine_missing.body"))).toBeVisible();
  });

  test("a fresh forecast shows when it was updated, and no \"Old forecast\" chip", async ({ page }) => {
    await page.goto("/");
    await expect(scoreHeading(page)).toBeVisible();
    await expect(page.getByText(/^Updated /)).toBeVisible();
    await expect(page.getByText(c("status.stale"))).toBeHidden();
  });

  test("signed out at launch: no request to Supabase, no dialog, no alert (AC-A1)", async ({ page, supabase }) => {
    await page.goto("/");
    await expect(page.getByRole("main")).toContainText(SCORE_LABEL);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(supabase.calls).toEqual([]);
  });
});

test.describe("forecast: beaches and days", () => {
  test("change beach: the page asks again for that beach and keeps the choice after a reload (SC 3.3.7)", async ({ page, openMeteo }) => {
    await page.goto("/");
    await expect(scoreHeading(page)).toBeVisible();
    const before = openMeteo.calls.length;
    await pickBeach(page, "Fort Lauderdale Beach");
    await expect.poll(() => openMeteo.calls.length).toBeGreaterThan(before);
    const asked = openMeteo.calls.slice(before).find((x) => x.kind === "forecast")!;
    expect(Number(asked.params.latitude)).toBeCloseTo(26.12, 1);
    await page.reload();
    await expect(beachPicker(page)).toHaveValue("fort-lauderdale");
  });

  test("one scroll with a day strip: five or more day chips, each a pressed-state button with a verdict and a score", async ({ page }) => {
    await page.goto("/");
    await expect(scoreHeading(page)).toBeVisible();
    const chips = dayChips(page);
    expect(await chips.count()).toBeGreaterThanOrEqual(5);
    // exactly one chip is pressed (the day the card shows)
    await expect(page.locator('.day-chip[aria-pressed="true"]')).toHaveCount(1);
    await expect(page.getByRole("tab")).toHaveCount(0); // no tabs: one page, one scroll
  });

  test("choosing another day moves the score card to that day and the pressed state follows", async ({ page }) => {
    await page.goto("/");
    await expect(scoreHeading(page)).toBeVisible();
    const chips = dayChips(page);
    const second = chips.nth(1);
    await expect(second).toHaveAttribute("aria-pressed", "false");
    const label = await dayChipDescription(second); // "Sunday: Good, score 71 of 100, best 10 am to 3 pm"
    const [, verdict, score] = /^[^:]+: (\w+), score (\d+) of 100/.exec(label)!;
    await second.click();
    await expect(second).toHaveAttribute("aria-pressed", "true");
    await expect(chips.first()).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("heading", { level: 2, name: c("score.a11y", { verdict: verdict!, score: score! }) })).toBeVisible();
  });

  test("hourly details open as a table with a caption and the chart has a text summary", async ({ page }) => {
    await page.goto("/");
    await expect(scoreHeading(page)).toBeVisible();
    await page.getByText(c("hourly.title"), { exact: true }).click();
    await expect(page.getByRole("table")).toBeVisible();
    await expect(page.getByRole("table").locator("caption")).toContainText(/Hourly forecast for/);
    await expect(page.getByText(/Best time: /)).toBeVisible();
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
