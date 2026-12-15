// The ONE place that knows how to find things in the real UI. The specs speak in user terms (pick a beach, open Account, send a chat
// message); when Remy's and Otto's screens land, only these finders change. They prefer roles and accessible names (Playwright's
// advice: a role locator that cannot find the element often means the accessibility is broken, so fix the markup, not the test).
// PROVISIONAL until wave 3: written from Wren's decks and flows (docs/design/ux/auth-flows.md, copy.en.json) before the screens exist.
import { expect, type Locator, type Page } from "@playwright/test";
import { c } from "./copy.ts";
import { ANA, LEAD, STORAGE_KEY, type SupabaseMock, type User } from "./supabase.ts";

export { ANA, LEAD, STORAGE_KEY };

/** The beach picker is a native <select> or a combobox/button that opens a list (doc 05 section 2, "Forms"). */
export async function pickBeach(page: Page, name: string | RegExp): Promise<void> {
  const select = page.getByRole("combobox", { name: /beach/i });
  if (await select.count()) {
    const tag = await select.first().evaluate((el) => el.tagName);
    if (tag === "SELECT") return void (await select.first().selectOption({ label: String(name) }).catch(() => select.first().selectOption({ index: 1 })));
    await select.first().click();
  } else {
    await page.getByRole("button", { name: /beach/i }).first().click();
  }
  await page.getByRole("option", { name }).or(page.getByRole("button", { name })).or(page.getByRole("link", { name })).first().click();
}

/** The score as the person gets it: label, number out of 100. Wren's deck: "{verdict}, score {score} of 100". */
export const scoreRegion = (page: Page): Locator => page.getByRole("main");
export const SCORE_LABEL = /\b(Great|Good|Fair|Poor)\b/;

export const accountButton = (page: Page): Locator => page.getByRole("button", { name: c("auth.account.button"), exact: true });

export async function openAccountSheet(page: Page): Promise<Locator> {
  await accountButton(page).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

export const emailField = (page: Page): Locator => page.getByLabel(c("auth.field.email"), { exact: true });
export const passwordField = (page: Page, key = "auth.field.password"): Locator => page.getByLabel(c(key), { exact: true });
export const button = (page: Page, key: string): Locator => page.getByRole("button", { name: c(key), exact: true });

export async function signInThroughSheet(page: Page, u: User): Promise<void> {
  await openAccountSheet(page);
  await emailField(page).fill(u.email);
  await passwordField(page).fill(u.password);
  await button(page, "auth.action.signIn").click();
}

/** Open the console already signed in as `u` (a seeded session, never a real sign-in). */
export async function gotoConsoleAs(page: Page, supabase: SupabaseMock, u: User, opts: { amrAgeS?: number } = {}): Promise<void> {
  await supabase.signedIn(u, opts);
  await page.goto("/console/");
}

/** Every visible control that should be a main tap target: buttons, links, form fields (not inline links inside running text). */
export const mainControls = (page: Page): Locator => page.locator("button:visible, [role=button]:visible, select:visible, input:not([type=hidden]):visible, summary:visible");

/** No snake_case API code ever reaches the screen: `proposal_changed` must be Wren's words (doc 04 section 5.2, contract codes are not copy). */
export const RAW_CODE = /\b[a-z]+(?:_[a-z]+)+\b/;
