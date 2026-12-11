import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test as base, expect } from "../../01-e2e-mocked-forecast/tests/fixtures.ts";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

// Shared, pre-configured AxeBuilder (the fixture pattern from the Playwright a11y guide).
const test = base.extend<{ makeAxeBuilder: () => AxeBuilder }>({
  makeAxeBuilder: async ({ page }, use) => { await use(() => new AxeBuilder({ page }).withTags(TAGS)); },
});

const summary = (r: Awaited<ReturnType<AxeBuilder["analyze"]>>) =>
  r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} node(s)`);

for (const colorScheme of ["light", "dark"] as const) {
  test(`loaded state has no WCAG A/AA violations (${colorScheme})`, async ({ page, makeAxeBuilder }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Today at noon" })).toBeVisible();
    expect(summary(await makeAxeBuilder().analyze())).toEqual([]);
  });
}

test("error state has no violations", async ({ page, context, makeAxeBuilder }) => {
  await context.route("https://api.open-meteo.com/v1/forecast?**", (r) => r.fulfill({ status: 503, body: "{}" }));
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  expect(summary(await makeAxeBuilder().analyze())).toEqual([]);
});

test("the scan really catches problems (known-bad page)", async ({ page, makeAxeBuilder }) => {
  await page.setContent(readFileSync(join(import.meta.dirname, "..", "broken.html"), "utf8"));
  const ids = (await makeAxeBuilder().analyze()).violations.map((v) => v.id).sort();
  console.log("# axe found on broken.html:", ids.join(", "));
  for (const id of ["button-name", "color-contrast", "image-alt", "label"]) expect(ids).toContain(id);
});
