// axe-core on every page and every state, in light and dark, with reduced motion (skill accessibility-testing; doc 05 section 2).
// Gate: zero serious or critical violations (helpers/axe.ts); BD_AXE_STRICT=1 fails on any. Tags wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa.
// A state is only scanned once the screen it belongs to exists: each block is fixme while its entry HTML is the wave-0 stub.
// axe passing is necessary, not sufficient: the manual passes (keyboard, VoiceOver, TalkBack, zoom, contrast over glass) are in docs/05 section 2.1.
import type { Page } from "@playwright/test";
import { c } from "./helpers/copy.ts";
import { expectNoAxeViolations } from "./helpers/axe.ts";
import { alertText, composer, confirmApprove, heading, openAgent, openConfirm, reachProposal } from "./helpers/console-ui.ts";
import { expect, test } from "./helpers/fixtures.ts";
import { ANA, CODE, HASH, LEAD } from "./helpers/supabase.ts";
import { fixmeWhileStub } from "./helpers/ui-state.ts";
import { button, emailField, gotoConsoleAs, openAccountSheet, passwordField, SCORE_LABEL } from "./helpers/ui.ts";

const SCHEMES = ["light", "dark"] as const;
const NEW_PASSWORD = "a-long-enough-example-1";

for (const colorScheme of SCHEMES) {
  test.describe(`axe, ${colorScheme}, reduced motion`, () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    });

    test.describe("forecast", () => {
      test.beforeEach(() => fixmeWhileStub("index.html", "Remy"));

      test("loaded", async ({ page }) => {
        await page.goto("/");
        await expect(page.getByRole("main")).toContainText(SCORE_LABEL);
        await expectNoAxeViolations(page, "forecast, loaded");
      });
      test("marine data missing", async ({ page, openMeteo }) => {
        openMeteo.scenario = "marineNull";
        await page.goto("/");
        await expect(page.getByText(c("advisory.marine_missing.title"))).toBeVisible();
        await expectNoAxeViolations(page, "forecast, no marine data");
      });
      test("stormy day with advisories", async ({ page, openMeteo }) => {
        openMeteo.scenario = "stormy";
        await page.goto("/");
        await expect(page.getByText(/leave the beach when you hear thunder/i).first()).toBeVisible();
        await expectNoAxeViolations(page, "forecast, thunder advisory");
      });
      test("error", async ({ page, openMeteo }) => {
        openMeteo.forecastFails = 503;
        await page.goto("/");
        await expect(page.getByRole("button", { name: c("action.tryAgain"), exact: true })).toBeVisible();
        await expectNoAxeViolations(page, "forecast, error");
      });
      test.describe("first run", () => {
        test.use({ beachId: null });
        test("beach picker (no beach remembered yet)", async ({ page }) => {
          await page.goto("/");
          await expect(page.getByLabel(c("beach.pick.title"), { exact: true })).toBeEnabled();
          await expectNoAxeViolations(page, "forecast, first run, beach picker");
        });
      });

      test("hourly details open, and the about-the-score sheet", async ({ page }) => {
        await page.goto("/");
        await expect(page.getByRole("main")).toContainText(SCORE_LABEL);
        await page.getByText(c("hourly.title"), { exact: true }).click();
        await expect(page.getByRole("table")).toBeVisible();
        await expectNoAxeViolations(page, "forecast, hourly details open");
        await page.getByRole("button", { name: c("about.link"), exact: true }).click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await expectNoAxeViolations(page, "about the score sheet");
      });
    });

    test.describe("account sheet (every sign-in state)", () => {
      test.beforeEach(() => fixmeWhileStub("index.html", "Remy"));

      test("sign in, field errors, wrong credentials, create account, forgot password, check your email, new password, unavailable", async ({ page, supabase }) => {
        await page.goto("/");
        await openAccountSheet(page);
        await expectNoAxeViolations(page, "sign in, idle");
        await button(page, "auth.action.signIn").click();
        await expect(page.getByText(c("auth.error.emailRequired")).first()).toBeVisible();
        await expectNoAxeViolations(page, "sign in, field errors");
        await emailField(page).fill(ANA.email);
        await passwordField(page).fill("wrong-wrong-wrong");
        await button(page, "auth.action.signIn").click();
        await expect(page.getByRole("alert")).toHaveText(c("auth.error.signInFailed"));
        await expectNoAxeViolations(page, "sign in, wrong credentials");
        await button(page, "auth.action.createInstead").click();
        await expectNoAxeViolations(page, "create account");
        await button(page, "auth.action.signInInstead").click();
        await button(page, "auth.action.forgotPassword").click();
        await expectNoAxeViolations(page, "forgot password");
        await expect(emailField(page)).toHaveValue(ANA.email); // SC 3.3.7: the typed email is kept between views
        await emailField(page).fill("");
        await button(page, "auth.action.sendLink").click();
        await expect(page.getByText(c("auth.error.emailRequired")).first()).toBeVisible();
        await expectNoAxeViolations(page, "forgot password, field error");
        await emailField(page).fill(ANA.email);
        await button(page, "auth.action.sendLink").click();
        await expect(heading(page, "auth.checkEmail.title")).toBeFocused();
        await expectNoAxeViolations(page, "check your email");
        await page.getByLabel(c("auth.field.code"), { exact: true }).fill("000000");
        await button(page, "auth.action.confirmCode").click();
        await expect(page.getByText(c("auth.error.codeInvalid")).first()).toBeVisible();
        await expectNoAxeViolations(page, "check your email, wrong code");
        await page.getByLabel(c("auth.field.code"), { exact: true }).fill(CODE);
        await button(page, "auth.action.confirmCode").click();
        await expect(heading(page, "auth.recovery.title")).toBeFocused();
        await expectNoAxeViolations(page, "set a new password");
        await button(page, "auth.action.saveNewPassword").click();
        await expect(page.getByText(c("auth.error.passwordRequired")).first()).toBeVisible();
        await expectNoAxeViolations(page, "set a new password, field error");
        await passwordField(page, "auth.field.newPassword").fill(NEW_PASSWORD);
        await button(page, "auth.action.saveNewPassword").click();
        await expect(heading(page, "auth.recovery.done")).toBeFocused();
        await expectNoAxeViolations(page, "password updated");
        await button(page, "auth.close").click();
        await page.evaluate(() => localStorage.clear());
        supabase.behave.supabaseDown = true;
        await openAccountSheet(page);
        await button(page, "auth.action.forgotPassword").click();
        await emailField(page).fill(ANA.email);
        await button(page, "auth.action.sendLink").click();
        await expect(page.getByRole("alert")).toContainText(c("auth.unavailable.title"));
        await expectNoAxeViolations(page, "sign-in unavailable");
      });

      test("signed in", async ({ page, supabase }) => {
        await supabase.signedIn(LEAD);
        await page.goto("/");
        await openAccountSheet(page);
        await expect(page.getByText(LEAD.email).first()).toBeVisible();
        await expectNoAxeViolations(page, "account, signed in");
      });
    });

    test.describe("landing pages", () => {
      test.beforeEach(() => fixmeWhileStub("auth/index.html", "Remy"));

      test("/auth/confirm: ready, confirmed, used or expired, new password, done, unavailable", async ({ page, supabase }) => {
        const cont = () => page.getByRole("button", { name: c("auth.action.continue"), exact: true });
        await page.goto(`/auth/confirm?token_hash=${HASH.email}&type=email`);
        await expect(heading(page, "auth.confirm.title")).toBeVisible();
        await expectNoAxeViolations(page, "confirm, ready (email)");
        await cont().click();
        await expect(heading(page, "auth.confirmed.title")).toBeVisible();
        await expectNoAxeViolations(page, "confirm, confirmed");
        await page.goto(`/auth/confirm?token_hash=${HASH.email}&type=email`);
        await cont().click();
        await expect(heading(page, "auth.link.expired.title")).toBeVisible();
        await expectNoAxeViolations(page, "confirm, used or expired");
        await page.goto(`/auth/confirm?token_hash=${HASH.recovery}&type=recovery`);
        await expect(heading(page, "auth.forgot.title")).toBeVisible();
        await expectNoAxeViolations(page, "confirm, ready (recovery)");
        await cont().click();
        await expect(heading(page, "auth.recovery.title")).toBeVisible();
        await expectNoAxeViolations(page, "confirm, new password");
        await button(page, "auth.action.saveNewPassword").click();
        await expect(page.getByText(c("auth.error.passwordRequired")).first()).toBeVisible();
        await expectNoAxeViolations(page, "confirm, new password, field error");
        await passwordField(page, "auth.field.newPassword").fill(NEW_PASSWORD);
        await button(page, "auth.action.saveNewPassword").click();
        await expect(heading(page, "auth.recovery.doneLink")).toBeVisible();
        await expectNoAxeViolations(page, "confirm, password updated");
        supabase.behave.supabaseDown = true;
        await page.goto(`/auth/confirm?token_hash=${HASH.email}&type=email`);
        await cont().click();
        await expect(heading(page, "auth.unavailable.title")).toBeVisible();
        await expectNoAxeViolations(page, "confirm, unavailable");
      });

      test("/auth/callback: the other-browser screen", async ({ page }) => {
        await page.goto("/auth/callback?code=valid-code");
        await expect(heading(page, "auth.link.otherBrowser.title")).toBeVisible();
        await expectNoAxeViolations(page, "callback, other browser");
      });
    });

    test.describe("console", () => {
      test.beforeEach(() => fixmeWhileStub("console/index.html", "Otto"));

      test("signed out, the agent list, denied, expired, unavailable", async ({ page, supabase, consoleApi }) => {
        await page.goto("/console/");
        await expect(heading(page, "auth.signIn.title")).toBeVisible();
        await expectNoAxeViolations(page, "console, signed out");
        for (const [gate, expected] of [["ok", c("console.title")], ["not_super_admin", c("auth.denied.title")], ["invalid_token", c("auth.expired.title")], ["down", c("auth.unavailable.title")]] as const) {
          consoleApi.behave.gate = gate;
          await supabase.signedIn(LEAD);
          await page.goto("/console/");
          await expect(page.getByRole("heading", { name: expected })).toBeVisible();
          await expectNoAxeViolations(page, `console, gate ${gate}`);
        }
      });

      test("chat: replying, a reply, an in-stream error", async ({ page, supabase, consoleApi }) => {
        await gotoConsoleAs(page, supabase, LEAD);
        await openAgent(page, "Isobel");
        await expectNoAxeViolations(page, "chat, empty");
        await composer(page).fill("hello");
        await page.getByRole("button", { name: c("chat.send"), exact: true }).click();
        await expect(page.getByText("Hello from the agent.")).toBeVisible();
        await expectNoAxeViolations(page, "chat, a reply");
        consoleApi.behave.chat = "agent_busy";
        await composer(page).fill("again");
        await page.getByRole("button", { name: c("chat.send"), exact: true }).click();
        await expect(page.getByText(c("console.stream.agent_busy"))).toBeVisible();
        await expectNoAxeViolations(page, "chat, agent busy");
      });

      test("the review: diff view, approve confirmation, refusal, committed", async ({ page, supabase, consoleApi }) => {
        await reachProposal(page, consoleApi, supabase);
        await expectNoAxeViolations(page, "proposal, diff view");
        await openConfirm(page);
        await expectNoAxeViolations(page, "proposal, approve confirmation");
        consoleApi.behave.approve = ["commits_disabled", "ok"];
        await confirmApprove(page).click();
        await expect(page.getByText(c("console.error.commits_disabled"))).toBeVisible();
        expect(await alertText(page)).not.toBe("");
        await expectNoAxeViolations(page, "proposal, commits disabled");
        await page.getByRole("button", { name: c("console.cancel") }).click().catch(() => undefined);
        await openConfirm(page);
        await confirmApprove(page).click();
        await expect(heading(page, "commit.title")).toBeVisible();
        await expectNoAxeViolations(page, "proposal, committed");
      });

      test("the re-auth dialog", async ({ page, supabase, consoleApi }) => {
        consoleApi.behave.approve = ["reauth_required"];
        await reachProposal(page, consoleApi, supabase, { amrAgeS: 700 });
        await openConfirm(page);
        await confirmApprove(page).click();
        await expect(page.getByRole("dialog").getByRole("heading", { name: c("auth.reauth.title") })).toBeVisible();
        await expectNoAxeViolations(page, "re-auth dialog");
      });
    });

    for (const [path, entry, name] of [
      ["/how-it-works/", "how-it-works/index.html", "how it works"],
      ["/resources/", "resources/index.html", "resources"],
      ["/guide/", "guide/index.html", "guide"],
    ] as const) {
      test(`${name} page`, async ({ page }) => {
        fixmeWhileStub(entry, "Remy");
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expectNoAxeViolations(page, name);
      });
    }
  });
}
