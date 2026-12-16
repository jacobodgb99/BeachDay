// The ONE place that knows how to find things in the real UI. The specs speak in user terms (pick a beach, open Account, send a chat
// message); when Remy's and Otto's screens land, only these finders change. They prefer roles and accessible names (Playwright's
// advice: a role locator that cannot find the element often means the accessibility is broken, so fix the markup, not the test).
// PROVISIONAL until wave 3: written from Wren's decks and flows (docs/design/ux/auth-flows.md, copy.en.json) before the screens exist.
import { expect, type Locator, type Page } from "@playwright/test";
import { c } from "./copy.ts";
import { ANA, LEAD, STORAGE_KEY, type SupabaseMock, type User } from "./supabase.ts";

export { ANA, LEAD, STORAGE_KEY };

/** The beach picker is the native <select id="beach"> labelled "Pick your beach" (beach.pick.title); options are the beach names. */
export const beachPicker = (page: Page): Locator => page.getByLabel(c("beach.pick.title"), { exact: true });

export async function pickBeach(page: Page, name: string): Promise<void> {
  // Once a beach is chosen the picker folds into a "{beach}, change beach" button (Wren's review); open it first.
  const change = page.getByRole("button", { name: /, change beach$/ });
  if (await change.isVisible()) await change.click();
  await beachPicker(page).selectOption({ label: name });
}

/** The score card heading: aria-label "Great, score 86 of 100" (score.a11y). */
export const scoreHeading = (page: Page): Locator => page.getByRole("heading", { level: 2, name: /^(Great|Good|Fair|Poor), score \d{1,3} of 100$/ });

/** One chip per day in the day strip: aria-pressed buttons named by their visible text (WCAG 2.5.3), described by days.row.a11y
 *  ("Friday: Good, score 71 of 100, best 10 am to 3 pm") through aria-describedby. */
export const dayChips = (page: Page): Locator => page.locator("button.day-chip[aria-pressed]");

/** The days.row.a11y sentence that describes a day chip. */
export async function dayChipDescription(chip: Locator): Promise<string> {
  const id = await chip.getAttribute("aria-describedby");
  return id ? ((await chip.page().locator(`[id="${id}"]`).textContent()) ?? "") : "";
}

/** The score as the person gets it: label, number out of 100. Wren's deck: "{verdict}, score {score} of 100". */
export const scoreRegion = (page: Page): Locator => page.getByRole("main");
// No \b: the card text is "74/ 100GoodBest 2 pm" once flattened, and a word boundary needs a non-word neighbour.
export const SCORE_LABEL = /(Great|Good|Fair|Poor)/;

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
