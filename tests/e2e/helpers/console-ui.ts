// Finders and flows for the Agent Console, shared by console.spec.ts and a11y.spec.ts. Names come from src/copy/console.en.json (Wren).
// PROVISIONAL until wave 3, like helpers/ui.ts: when Otto's screens land, adjust here only.
import { expect, type Page } from "@playwright/test";
import { c } from "./copy.ts";
import type { ConsoleApiMock } from "./console-api.ts";
import { LEAD, type SupabaseMock } from "./supabase.ts";
import { gotoConsoleAs } from "./ui.ts";

export const heading = (page: Page, key: string, vars?: Record<string, string>) => page.getByRole("heading", { name: c(key, vars) });
export const openAgent = async (page: Page, persona: string) => {
  const card = page.getByRole("listitem").filter({ hasText: persona }).first();
  await card.getByRole("button", { name: /chat/i }).or(card.getByRole("link", { name: /chat/i })).first().click();
};
export const composer = (page: Page) => page.getByLabel(/^Message to /);
export const alerts = (page: Page) => page.locator('[role=alert], [role=alertdialog], dialog[open]');
export const alertText = async (page: Page) => (await alerts(page).allInnerTexts()).join("\n");


export async function reachProposal(page: Page, api: ConsoleApiMock, supabase: SupabaseMock, opts: { amrAgeS?: number } = {}): Promise<void> {
  api.behave.jobScript = ["done"];
  await gotoConsoleAs(page, supabase, LEAD, opts);
  await openAgent(page, "Isobel");
  await page.getByRole("button", { name: c("job.start"), exact: true }).click();
  await page.getByLabel(c("job.instruction.label")).fill("Make the sand colour a bit warmer.");
  await page.getByRole("button", { name: c("job.submit"), exact: true }).click();
  await page.getByRole("button", { name: c("job.review") }).or(page.getByRole("link", { name: c("job.review") })).first().click();
  await expect(heading(page, "proposal.title")).toBeVisible();
}
export const openConfirm = async (page: Page) => {
  await page.getByRole("button", { name: c("proposal.approve"), exact: true }).click();
};
export const confirmApprove = (page: Page) => page.getByRole("dialog").getByRole("button", { name: /^approve/i });

