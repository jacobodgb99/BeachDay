import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const dir = join(import.meta.dirname, "..");
const ATTACK = `<img src=x onerror="window.__pwned=1">"><script>window.__pwned=2</script>`;

test.beforeEach(async ({ page }) => {
  // No server needed: every request to the fake origin is fulfilled from this folder.
  await page.route("http://localhost:4175/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    const file = p === "/" ? "page.html" : p.slice(1);
    await route.fulfill({ path: join(dir, file) });
  });
  await page.goto("http://localhost:4175/");
  await page.waitForFunction(() => typeof (window as any).renderScoreCard === "function");
});

test("hostile strings render as text, never as HTML", async ({ page }) => {
  const result = await page.evaluate((attack) => {
    const card = (window as any).renderScoreCard({
      beach: attack, label: "Great", score: 86, reasons: [attack], advisories: [attack],
      best: { start: "2026-12-12T15:00:00Z", end: "2026-12-12T19:00:00Z" },
      ripUrl: "https://www.weather.gov/mfl/beachforecast",
    });
    document.getElementById("root")!.append(card);
    return { imgs: card.querySelectorAll("img, script").length, heading: card.querySelector("h2")!.textContent };
  }, ATTACK);
  await page.waitForTimeout(200); // give any onerror a chance to fire
  expect(result.imgs).toBe(0);
  expect(result.heading).toBe(ATTACK);
  expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(ATTACK);
});

test("rejects javascript: links and on* attributes", async ({ page }) => {
  const errs = await page.evaluate(() => {
    const out: string[] = [];
    try { (window as any).renderScoreCard({ beach: "x", label: "Good", score: 70, reasons: [], advisories: [], ripUrl: "javascript:alert(1)" }); }
    catch (e) { out.push(String(e)); }
    return out;
  });
  expect(errs[0]).toContain("only https: URLs");
});

test("card is accessible and reads verdict before the number", async ({ page }) => {
  await page.evaluate(() => document.getElementById("root")!.append((window as any).renderScoreCard({
    beach: "Miami Beach", label: "Great", score: 86, reasons: ["Light wind", "Waves 1–2 ft"], advisories: ["UV 7 at midday. Use sunscreen and find shade."],
    best: { start: "2026-12-12T15:00:00Z", end: "2026-12-12T19:00:00Z" }, ripUrl: "https://www.weather.gov/mfl/beachforecast" })));
  await expect(page.locator(".best")).toHaveText("Best 10 AM–2 PM"); // UTC 15:00 → 10 AM in Miami
  expect(await page.locator(".verdict").evaluate((el) => (el as HTMLElement).innerText)).toContain("Great");
  await expect(page.locator(".card")).toMatchAriaSnapshot(`
    - region "Miami Beach":
      - heading "Miami Beach" [level=2]
      - paragraph: Great , score 86 of 100
      - paragraph: Best 10 AM–2 PM
      - list:
        - listitem: Light wind
        - listitem: Waves 1–2 ft
      - paragraph: UV 7 at midday. Use sunscreen and find shade.
      - paragraph:
        - link "Official rip current forecast (National Weather Service)"
  `);
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => v.id)).toEqual([]);
});

test("the sink scanner passes this example and fails a file that uses innerHTML", async () => {
  const run = (target: string) => { try { execFileSync("node", ["check-no-html-sinks.mjs", target], { cwd: dir }); return 0; } catch (e: any) { return e.status; } };
  expect(run("score-card.js")).toBe(0);
  expect(run("tests/fixtures/unsafe.js")).toBe(1);
});
