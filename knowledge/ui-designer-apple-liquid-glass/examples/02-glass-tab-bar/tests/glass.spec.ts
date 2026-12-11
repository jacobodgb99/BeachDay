import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const URL = pathToFileURL(join(import.meta.dirname, "..", "page.html")).href;
const styles = (page: Page, sel: string) => page.locator(sel).evaluate((el) => {
  const s = getComputedStyle(el);
  return { bg: s.backgroundColor, backdrop: s.backdropFilter, transition: s.transitionDuration };
});
const alpha = (rgb: string) => { const m = rgb.match(/rgba?\(([^)]+)\)/)!; const p = m[1].split(/[ ,/]+/).filter(Boolean); return p.length > 3 ? Number(p[3]) : 1; };

test("glass only on the controls layer; content stays opaque", async ({ page }) => {
  await page.goto(URL);
  const bar = await styles(page, ".tabbar");
  expect(bar.backdrop).toContain("blur(20px)");
  expect(alpha(bar.bg)).toBeLessThan(1);
  expect(alpha(bar.bg)).toBeGreaterThanOrEqual(0.84); // matches the contrast-checked token
  const card = await styles(page, ".card");
  expect(card.backdrop).toBe("none");
  expect(alpha(card.bg)).toBe(1);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`increased contrast turns the glass solid (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, contrast: "more" });
    await page.goto(URL);
    const bar = await styles(page, ".tabbar");
    expect(bar.backdrop).toBe("none");
    expect(alpha(bar.bg)).toBe(1);
  });
}

test("reduced motion removes the transition", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(URL);
  expect(parseFloat((await styles(page, ".tabbar")).transition)).toBeLessThan(0.001);
});

test("every tab is at least 44×44 CSS px and the bar respects the safe area", async ({ page }) => {
  await page.goto(URL);
  for (const tab of await page.getByRole("navigation", { name: "Main" }).getByRole("link").all()) {
    const b = (await tab.boundingBox())!;
    expect(b.width).toBeGreaterThanOrEqual(44);
    expect(b.height).toBeGreaterThanOrEqual(44);
  }
  const css = await page.locator(".tabbar").evaluate((el) => getComputedStyle(el).bottom);
  expect(css).toBe("12px"); // 12px + env(safe-area-inset-bottom) (0 in emulation)
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`axe: no WCAG A/AA violations (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto(URL);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(r.violations.map((v) => v.id)).toEqual([]);
  });
}
