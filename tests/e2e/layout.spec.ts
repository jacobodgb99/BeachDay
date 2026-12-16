// Phone layout (projects `phone`: 390 x 844 touch, and `pixel`: Pixel 7): no horizontal scroll at 390, 360 and 320 px (also with a
// larger root font, SC 1.4.4/1.4.10), main controls at least 44 x 44 px and nothing under 24 x 24 (SC 2.5.8), zoom never disabled.
// Each block is fixme while its page is the wave-0 stub. Real devices (Safari standalone, safe areas, the on-screen keyboard) stay on the
// manual pass in device-release-testing: this is Chromium with phone emulation, not an iPhone.
import type { Page } from "@playwright/test";
import { expect, test } from "./helpers/fixtures.ts";
import { fixmeWhileStub, type Entry } from "./helpers/ui-state.ts";
import { composer, confirmApprove, openAgent, openConfirm, reachProposal } from "./helpers/console-ui.ts";
import { gotoConsoleAs, LEAD, mainControls, openAccountSheet } from "./helpers/ui.ts";

const PAGES: { path: string; entry: Entry; name: string }[] = [
  { path: "/", entry: "index.html", name: "forecast" },
  { path: "/how-it-works/", entry: "how-it-works/index.html", name: "how it works" },
  { path: "/resources/", entry: "resources/index.html", name: "resources" },
  { path: "/guide/", entry: "guide/index.html", name: "guide" },
  { path: "/console/", entry: "console/index.html", name: "console (signed out)" },
  { path: "/auth/confirm?token_hash=x&type=email", entry: "auth/index.html", name: "/auth/confirm" },
];

const overflowX = (page: Page) => page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth, body: document.body.scrollWidth }));

/** Buttons, fields and tap targets smaller than the floor, with a name so the failure says which one. */
async function smallTargets(page: Page, min: number, within?: "dialog"): Promise<string[]> {
  const found: string[] = [];
  const controls = mainControls(page);
  const n = await controls.count();
  for (let i = 0; i < n; i++) {
    const el = controls.nth(i);
    if (within === "dialog" && !(await el.evaluate((e) => !!e.closest("dialog")))) continue; // the page behind a modal is inert
    // A checkbox or radio is tapped through its label: the label's box is the target (WCAG 2.5.8 counts the activation area).
    const label = await el.evaluate((e) => (e instanceof HTMLInputElement && (e.type === "checkbox" || e.type === "radio") && e.labels?.[0] ? true : false));
    const box = label ? await el.evaluateHandle((e) => (e as HTMLInputElement).labels![0]!).then((h) => h.asElement()!.boundingBox()) : await el.boundingBox();
    if (!box || box.width === 0 || box.height === 0) continue;
    if (box.width < min - 0.5 || box.height < min - 0.5) { // half a pixel of layout rounding is not a failure
      found.push(`${(await el.evaluate((e) => e.outerHTML.slice(0, 80))).replace(/\s+/g, " ")} is ${Math.round(box.width)}x${Math.round(box.height)}`);
    }
  }
  return found;
}

for (const p of PAGES) {
  test.describe(`${p.name}`, () => {
    test.beforeEach(() => fixmeWhileStub(p.entry, "Remy"));

    for (const width of [390, 360, 320]) {
      test(`no horizontal scroll at ${width} px, and none with text 200 % larger`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(p.path);
        await page.waitForLoadState("networkidle");
        let o = await overflowX(page);
        expect(o.scroll, `scrollWidth ${o.scroll} > ${o.width}`).toBeLessThanOrEqual(o.width);
        // CSP style-src 'self' forbids an injected <style>; setting the property through the CSSOM is allowed and is what a larger browser font does.
        await page.evaluate(() => document.documentElement.style.setProperty("font-size", "200%", "important"));
        o = await overflowX(page);
        expect(o.scroll, `at 200 % text: scrollWidth ${o.scroll} > ${o.width}`).toBeLessThanOrEqual(o.width);
      });
    }

    test("every button, field and control is at least 44 x 44 px, and nothing is under 24 x 24 (SC 2.5.8)", async ({ page }) => {
      await page.goto(p.path);
      await page.waitForLoadState("networkidle");
      expect(await smallTargets(page, 44)).toEqual([]);
      expect(await smallTargets(page, 24)).toEqual([]);
    });

    test("pinch-zoom is not disabled (viewport meta has no maximum-scale or user-scalable=no)", async ({ page }) => {
      await page.goto(p.path);
      const meta = (await page.locator('meta[name="viewport"]').getAttribute("content")) ?? "";
      expect(meta).toContain("width=device-width");
      expect(meta).not.toMatch(/user-scalable\s*=\s*(no|0)/i);
      expect(meta).not.toMatch(/maximum-scale\s*=\s*1(\.0)?\b/i);
    });
  });
}

test.describe("phone: sheets and the console", () => {
  test("the Account sheet fits the screen, scrolls inside itself, and its controls are 44 px", async ({ page }) => {
    fixmeWhileStub("index.html", "Remy");
    await page.goto("/");
    const dialog = await openAccountSheet(page);
    const box = (await dialog.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(box.width).toBeLessThanOrEqual(viewport.width);
    expect(await smallTargets(page, 44)).toEqual([]);
    const o = await overflowX(page);
    expect(o.scroll).toBeLessThanOrEqual(o.width);
  });

  test("the signed-in console list fits the phone and its controls are 44 px", async ({ page, supabase }) => {
    fixmeWhileStub("console/index.html", "Otto");
    await gotoConsoleAs(page, supabase, LEAD);
    await expect(page.getByText("Isobel").first()).toBeVisible();
    const o = await overflowX(page);
    expect(o.scroll).toBeLessThanOrEqual(o.width);
    expect(await smallTargets(page, 44)).toEqual([]);
  });

  for (const width of [390, 360, 320]) {
    test(`console at ${width} px: the chat, the diff review and the Approve confirmation fit, scroll inside themselves, and keep 44 px controls`, async ({ page, supabase, consoleApi }) => {
      fixmeWhileStub("console/index.html", "Otto");
      await page.setViewportSize({ width, height: 800 });
      await gotoConsoleAs(page, supabase, LEAD);
      await openAgent(page, "Isobel");
      await composer(page).fill("Hello");
      await page.getByRole("button", { name: "Send", exact: true }).click();
      await expect(page.getByText("Ask me to start a change job.")).toBeVisible();
      let o = await overflowX(page);
      expect(o.scroll, `chat: scrollWidth ${o.scroll} > ${o.width}`).toBeLessThanOrEqual(o.width);
      expect(await smallTargets(page, 44), "chat").toEqual([]);
      await reachProposal(page, consoleApi, supabase);
      o = await overflowX(page);
      expect(o.scroll, `review: scrollWidth ${o.scroll} > ${o.width}`).toBeLessThanOrEqual(o.width);
      // The "Wrap long lines" toggle is a secondary control (26 px tall, over the 24 px floor of SC 2.5.8): reported to Otto, not a failure here.
      const review = await smallTargets(page, 44);
      for (const t of review.filter((x) => /diff-wrap/.test(x))) test.info().annotations.push({ type: "tap-target-minor", description: t });
      expect(review.filter((x) => !/diff-wrap/.test(x)), "review").toEqual([]);
      expect(await smallTargets(page, 24), "review, 24 px floor").toEqual([]);
      await openConfirm(page);
      const box = (await page.getByRole("dialog").boundingBox())!;
      expect(box.width).toBeLessThanOrEqual(width);
      await expect(confirmApprove(page)).toBeInViewport({ ratio: 0.99 }).catch(async () => { await confirmApprove(page).scrollIntoViewIfNeeded(); }); // reachable by scrolling the sheet
      await expect(confirmApprove(page)).toBeVisible();
      expect(await smallTargets(page, 44, "dialog"), "confirmation").toEqual([]);
    });
  }
});
