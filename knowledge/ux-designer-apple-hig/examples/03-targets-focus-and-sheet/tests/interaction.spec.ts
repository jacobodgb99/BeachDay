import { test, expect, type Page } from "@playwright/test";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const URL = pathToFileURL(join(import.meta.dirname, "..", "page.html")).href;

async function tabUntilDone(page: Page, max = 40) {
  // Walk the whole focus order; return what was hidden behind the fixed bar, if anything.
  const hidden: string[] = [];
  for (let n = 0; n < max; n++) {
    await page.keyboard.press("Tab");
    const r = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const bar = document.querySelector(".bar")!.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      const inBar = el.closest(".bar") !== null;
      const visibleTop = Math.max(b.top, 0), visibleBottom = Math.min(b.bottom, bar.top);
      return { label: el.textContent?.trim() || el.getAttribute("aria-label") || el.tagName, inBar,
               entirelyHidden: !inBar && visibleBottom <= visibleTop };
    });
    if (!r) break;
    if (r.entirelyHidden) hidden.push(r.label);
    if (r.inBar && r.label === "Beaches") break;
  }
  return hidden;
}

test("every interactive element is at least 44×44 CSS px", async ({ page }) => {
  await page.goto(URL);
  const small = await page.$$eval("a, button, [role=button]", (els) => els
    .filter((e) => (e as HTMLElement).offsetParent !== null)
    .map((e) => ({ t: e.textContent?.trim() || e.getAttribute("aria-label"), ...e.getBoundingClientRect().toJSON() }))
    .filter((r) => r.width < 44 || r.height < 44));
  expect(small).toEqual([]);
});

test("keyboard focus is never entirely hidden behind the fixed tab bar (WCAG 2.4.11)", async ({ page }) => {
  await page.goto(URL);
  expect(await tabUntilDone(page)).toEqual([]);
});

test("…and the check really catches it when scroll-padding is removed", async ({ page }) => {
  await page.goto(URL + "?nopad");
  const hidden = await tabUntilDone(page);
  console.log(`# without scroll-padding, hidden behind the bar: ${hidden.join(" | ")}`);
  expect(hidden.length).toBeGreaterThan(0);
});

test("days change with buttons, no swipe needed (WCAG 2.5.7)", async ({ page }) => {
  await page.goto(URL);
  await page.getByRole("button", { name: "Next day" }).tap();
  await expect(page.getByRole("heading", { name: "Friday" })).toBeVisible();
  await page.getByRole("button", { name: "Previous day" }).tap();
  await expect(page.getByRole("heading", { name: "Thursday" })).toBeVisible();
});

test("sheet: opens modal, grabber resizes without dragging, Esc closes, focus returns", async ({ page }) => {
  await page.goto(URL);
  const opener = page.getByRole("button", { name: "Change beach" });
  await opener.focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Choose a beach" });
  await expect(sheet).toBeVisible();
  const grab = sheet.getByRole("button", { name: "Expand sheet" });
  await grab.click();
  await expect(sheet.getByRole("button", { name: "Shrink sheet" })).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(opener).toBeFocused();
});
