import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { join } from "node:path";

const dir = join(import.meta.dirname, "..");
test.beforeEach(async ({ page }) => {
  await page.route("http://chart.test/**", (r) => {
    const p = new URL(r.request().url()).pathname;
    return r.fulfill({ path: join(dir, p === "/" ? "page.html" : p.slice(1)) });
  });
  await page.goto("http://chart.test/");
  await expect(page.locator("figure")).toBeVisible();
});

test("chart is one image whose name is the short description", async ({ page }) => {
  const img = page.getByRole("img");
  await expect(img).toHaveCount(1);
  await expect(img).toHaveAccessibleName(
    "Hourly beach score for Saturday: highest 88 (Great) at 12 PM, lowest 41 (Fair) at 8 AM. Data table below");
});

test("long description: a captioned table with every hour", async ({ page }) => {
  const table = page.getByRole("table", { name: "Hourly score, Saturday" });
  await expect(table.getByRole("row")).toHaveCount(11); // header + 10 hours
  await expect(table.getByRole("rowheader", { name: "12 PM" })).toBeVisible();
  await expect(table.getByRole("row", { name: "12 PM 88 Great" })).toBeVisible();
});

test("the SVG's shapes and text stay out of the accessibility tree", async ({ page }) => {
  // toMatchAriaSnapshot() tolerates extra children, so compare the image's exact snapshot string.
  const snap = await page.getByRole("img").ariaSnapshot();
  expect(snap).toBe(
    `- 'img "Hourly beach score for Saturday: highest 88 (Great) at 12 PM, lowest 41 (Fair) at 8 AM. Data table below"'`); // YAML-quoted (name has a colon)
  await expect(page.locator("figure")).toMatchAriaSnapshot(`
    - figure:
      - img
      - text: "Hourly beach score for Saturday: highest 88 (Great) at 12 PM, lowest 41 (Fair) at 8 AM."
      - link "Data table below"
      - table "Hourly score, Saturday"
  `);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`axe clean (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(r.violations.map((v) => v.id)).toEqual([]);
  });
}
