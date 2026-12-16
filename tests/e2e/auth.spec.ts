// Sign-in flows against the real UI with Supabase mocked at the network layer (doc 05 section 1.5; acceptance criteria AC-A1 to AC-A13 of
// docs/design/ux/auth-flows.md section 8). Ported from knowledge/qa-engineer/examples/04-e2e-auth-mocked-supabase, whose stand-in app it replaces.
// Strings come from Wren's decks (src/copy/auth.en.json). The Account sheet lives in the forecast app (index.html, Remy); the landing pages
// /auth/callback and /auth/confirm are auth/index.html (Remy, on Juno's src/auth API). Each block is fixme only while its page is a stub.
import { createHash } from "node:crypto";
import type { Page } from "@playwright/test";
import { c } from "./helpers/copy.ts";
import { expect, test } from "./helpers/fixtures.ts";
import { ANA, CODE, HASH, PUBLISHABLE_KEY, STORAGE_KEY, type Call } from "./helpers/supabase.ts";
import { fixmeWhileStub } from "./helpers/ui-state.ts";
import { accountButton, button, emailField, openAccountSheet, passwordField, SCORE_LABEL } from "./helpers/ui.ts";

const NEW_PASSWORD = "a-long-enough-example-1"; // 23 characters, over the proposed minimum of 15
const heading = (page: Page, key: string) => page.getByRole("heading", { name: c(key) });
const code = (page: Page) => page.getByLabel(c("auth.field.code"), { exact: true });
const verifyCalls = (calls: Call[]) => calls.filter((x) => x.path === "/auth/v1/verify").map((x) => JSON.parse(x.body!));
const logoutScopes = (calls: Call[]) => calls.filter((x) => x.path === "/auth/v1/logout").map((x) => x.search);
const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY);
// The shell's one polite live region (#announce, aria-live=polite, visually hidden): completed actions are announced there, not in a role=status.
const announced = (page: Page) => page.locator("#announce");

test.describe("sheet: sign in and create account", () => {
  test.beforeEach(() => fixmeWhileStub("index.html", "Remy"));

  test("AC-A2 / SC 3.3.8: paste works, autocomplete values are right, nothing is autocomplete=off", async ({ page }) => {
    await page.goto("/");
    await openAccountSheet(page);
    await expect(emailField(page)).toHaveAttribute("autocomplete", "username");
    await expect(passwordField(page)).toHaveAttribute("autocomplete", "current-password");
    await page.evaluate(() => navigator.clipboard.writeText("pasted-from-a-password-manager"));
    await passwordField(page).focus();
    await page.keyboard.press("Control+V");
    await expect(passwordField(page)).toHaveValue("pasted-from-a-password-manager");
    await button(page, "auth.action.createInstead").click();
    await expect(passwordField(page, "auth.field.newPassword")).toHaveAttribute("autocomplete", "new-password");
    await passwordField(page, "auth.field.newPassword").focus();
    await page.keyboard.press("Control+V");
    await expect(passwordField(page, "auth.field.newPassword")).toHaveValue("pasted-from-a-password-manager");
    await button(page, "auth.action.signInInstead").click();
    await button(page, "auth.action.forgotPassword").click();
    await expect(emailField(page)).toHaveAttribute("autocomplete", "email");
    expect(await page.locator('input[autocomplete="off"]').count()).toBe(0);
  });

  test("AC-A5: Tab stays inside the sheet, Escape closes it, focus returns to Account", async ({ page }) => {
    await page.goto("/");
    await openAccountSheet(page);
    // A modal <dialog> makes the page behind it inert: Tab walks the sheet and then leaves the page (to the browser's own UI, where
    // document.activeElement is <body>). What must never happen is focus landing on a control of the page behind the sheet.
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press("Tab");
      const where = await page.evaluate(() => {
        const a = document.activeElement;
        return a === null || a === document.body ? "browser" : a.closest("dialog") ? "sheet" : `page: ${a.outerHTML.slice(0, 60)}`;
      });
      expect(["sheet", "browser"], `Tab ${i + 1} landed on ${where}`).toContain(where);
    }
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(accountButton(page)).toBeFocused();
  });

  test("sign in: the password grant with the publishable key only, the session kept, no secret anywhere, nothing blocked", async ({ page, supabase }) => {
    await page.goto("/");
    await openAccountSheet(page);
    await emailField(page).fill(ANA.email);
    await passwordField(page).fill(ANA.password);
    await button(page, "auth.action.signIn").click();
    await expect(announced(page)).toHaveText(c("auth.account.signedInAs", { email: ANA.email }));
    await expect(page.getByRole("dialog")).toBeHidden(); // the sheet closes on success
    const token = supabase.calls.find((x) => x.path === "/auth/v1/token")!;
    expect(token.search).toBe("?grant_type=password");
    expect(token.headers.apikey).toBe(PUBLISHABLE_KEY);
    expect(JSON.stringify(supabase.calls)).not.toMatch(/sb_secret_|service_role/);
    expect(JSON.parse((await stored(page))!).user.email).toBe(ANA.email);
  });

  test("AC-A4: a wrong password and an unknown email give the same alert, which never names the wrong part", async ({ page }) => {
    const texts: string[] = [];
    for (const [mail, pw] of [[ANA.email, "nope-nope-nope"], ["nobody@example.test", "whatever-long-1"]] as const) {
      await page.goto("/");
      await openAccountSheet(page);
      await emailField(page).fill(mail);
      await passwordField(page).fill(pw);
      await button(page, "auth.action.signIn").click();
      await expect(page.getByRole("alert")).toHaveText(c("auth.error.signInFailed"));
      texts.push((await page.getByRole("alert").textContent())!);
      await expect(passwordField(page)).toHaveValue(""); // the password is cleared, the email kept (SC 3.3.7)
      await expect(emailField(page)).toHaveValue(mail);
    }
    expect(texts[0]).toBe(texts[1]);
    expect(texts[0]).not.toMatch(/no account|not found|wrong password|already/i);
  });

  test("AC-A6: an invalid email moves focus to the field; aria-invalid and aria-describedby point at the error; nothing is sent", async ({ page, supabase }) => {
    await page.goto("/");
    await openAccountSheet(page);
    await emailField(page).fill("not-an-email");
    await button(page, "auth.action.signIn").click();
    await expect(emailField(page)).toBeFocused();
    await expect(emailField(page)).toHaveAttribute("aria-invalid", "true");
    const ids = (await emailField(page).getAttribute("aria-describedby"))!.split(/\s+/);
    const described = await page.evaluate((list) => list.map((id) => document.getElementById(id)?.textContent ?? "").join(" "), ids);
    expect(described).toContain(c("auth.error.emailInvalid"));
    expect(supabase.calls).toEqual([]);
  });

  test("AC-A3: reset and sign-up show the same screen for a known address, an unknown one and a per-address limit", async ({ page, supabase }) => {
    const seen: string[] = [];
    for (const [mode, who] of [["ok", ANA.email], ["ok", "nobody@example.test"], ["emailLimit", ANA.email]] as const) {
      supabase.behave.recover = mode;
      await page.goto("/");
      await openAccountSheet(page);
      await button(page, "auth.action.forgotPassword").click();
      await emailField(page).fill(who);
      await button(page, "auth.action.sendLink").click();
      await expect(heading(page, "auth.checkEmail.title")).toBeFocused();
      seen.push((await page.getByRole("dialog").innerText()).replaceAll(who, "<email>"));
    }
    expect(new Set(seen).size).toBe(1);
    const signup: string[] = [];
    for (const mode of ["new", "existing"] as const) {
      supabase.behave.signup = mode;
      await page.goto("/");
      await openAccountSheet(page);
      await button(page, "auth.action.createInstead").click();
      await emailField(page).fill("pat@example.test");
      await passwordField(page, "auth.field.newPassword").fill(NEW_PASSWORD);
      await button(page, "auth.action.createAccount").click();
      await expect(heading(page, "auth.checkEmail.title")).toBeVisible();
      signup.push(await page.getByRole("dialog").innerText());
    }
    expect(signup[0]).toBe(signup[1]);
  });

  test("a per-IP rate limit is an error, not a success screen", async ({ page, supabase }) => {
    supabase.behave.recover = "ipLimit";
    await page.goto("/");
    await openAccountSheet(page);
    await button(page, "auth.action.forgotPassword").click();
    await emailField(page).fill(ANA.email);
    await button(page, "auth.action.sendLink").click();
    await expect(page.getByRole("alert")).toHaveText(c("auth.error.rateLimited"));
  });

  test("AC-A7: Supabase unreachable: the sheet says unavailable and the forecast keeps working", async ({ page, supabase }) => {
    supabase.behave.supabaseDown = true;
    await page.goto("/");
    await openAccountSheet(page);
    await emailField(page).fill(ANA.email);
    await passwordField(page).fill(ANA.password);
    await button(page, "auth.action.signIn").click();
    await expect(page.getByRole("alert")).toContainText(c("auth.unavailable.title"));
    await button(page, "auth.close").click();
    await expect(page.getByRole("main")).toContainText(SCORE_LABEL);
  });

  test("sign out sends scope local; sign out everywhere sends scope global; the stored session goes (the scope is written out, the default is global)", async ({ page, supabase }) => {
    await supabase.signedIn(ANA);
    await page.goto("/");
    await openAccountSheet(page);
    await button(page, "auth.action.signOut").click();
    await expect(announced(page)).toHaveText(c("auth.status.signedOut"));
    expect(logoutScopes(supabase.calls)).toEqual(["?scope=local"]);
    expect(await stored(page)).toBeNull();
    await supabase.signedIn(ANA);
    await page.goto("/");
    await openAccountSheet(page);
    await button(page, "auth.action.signOutEverywhere").click();
    await expect(announced(page)).toHaveText(c("auth.status.signedOut"));
    expect(logoutScopes(supabase.calls)).toEqual(["?scope=local", "?scope=global"]);
  });

  test("AC-A11: the Google button's exact label, the G hidden from screen readers, at least 44 px, as wide as Sign in", async ({ page }) => {
    await page.goto("/");
    await openAccountSheet(page);
    const g = page.getByRole("button", { name: c("auth.google.button"), exact: true });
    await expect(g).toBeVisible();
    await expect(g.locator('[aria-hidden="true"], img[alt=""], svg[aria-hidden="true"]').first()).toBeAttached();
    const gb = (await g.boundingBox())!;
    const sb = (await button(page, "auth.action.signIn").boundingBox())!;
    expect(gb.height).toBeGreaterThanOrEqual(44);
    expect(Math.abs(gb.width - sb.width)).toBeLessThanOrEqual(1);
  });
});

test.describe("sheet: email codes (verifyOtp, no PKCE)", () => {
  test.beforeEach(() => fixmeWhileStub("index.html", "Remy"));

  const checkEmail = async (page: Page, kind: "reset" | "signUp", who: string) => {
    await page.goto("/");
    await openAccountSheet(page);
    if (kind === "reset") {
      await button(page, "auth.action.forgotPassword").click();
      await emailField(page).fill(who);
      await button(page, "auth.action.sendLink").click();
    } else {
      await button(page, "auth.action.createInstead").click();
      await emailField(page).fill(who);
      await passwordField(page, "auth.field.newPassword").fill(NEW_PASSWORD);
      await button(page, "auth.action.createAccount").click();
    }
    await expect(heading(page, "auth.checkEmail.title")).toBeFocused();
  };

  test("AC-A10b: the code field is one-time-code, accepts paste, and a wrong code reads the same for any address", async ({ page, supabase }) => {
    await checkEmail(page, "reset", ANA.email);
    await expect(code(page)).toHaveAttribute("autocomplete", "one-time-code");
    expect(await page.locator('input[autocomplete="off"]').count()).toBe(0);
    await page.evaluate(() => navigator.clipboard.writeText("987 654"));
    await code(page).focus();
    await page.keyboard.press("Control+V");
    await expect(code(page)).toHaveValue("987 654");
    const messages: string[] = [];
    for (const [who, kind] of [[ANA.email, "reset"], ["nobody@example.test", "reset"], ["pat@example.test", "signUp"]] as const) {
      supabase.behave.signup = "existing";
      await checkEmail(page, kind, who);
      await code(page).fill(who === ANA.email ? "000000" : CODE);
      await button(page, "auth.action.confirmCode").click();
      await expect(code(page)).toBeFocused();
      await expect(code(page)).toHaveAttribute("aria-invalid", "true");
      messages.push(await page.getByText(c("auth.error.codeInvalid")).first().innerText());
    }
    expect(new Set(messages).size).toBe(1);
    expect(verifyCalls(supabase.calls).every((v) => v.token_hash === undefined)).toBe(true);
  });

  test("sign-up code: verifyOtp type email signs the person in; the email link target is /auth/confirm", async ({ page, supabase }) => {
    await checkEmail(page, "signUp", "pat@example.test");
    const signup = supabase.calls.find((x) => x.path === "/auth/v1/signup")!;
    expect(new URLSearchParams(signup.search).get("redirect_to")).toBe(`${new URL(page.url()).origin}/auth/confirm`);
    await code(page).fill(CODE);
    await button(page, "auth.action.confirmCode").click();
    await expect(page.getByRole("dialog")).toBeHidden();
    expect(verifyCalls(supabase.calls)).toEqual([{ email: "pat@example.test", token: CODE, type: "email", gotrue_meta_security: {} }]);
    expect(supabase.calls.find((x) => x.path === "/auth/v1/verify")!.headers.apikey).toBe(PUBLISHABLE_KEY);
  });

  test("reset code: type recovery, the new-password form in the same sheet, then other sessions end (scope others) and this device stays in (D7)", async ({ page, supabase }) => {
    await checkEmail(page, "reset", ANA.email);
    const recover = supabase.calls.find((x) => x.path === "/auth/v1/recover")!;
    expect(new URLSearchParams(recover.search).get("redirect_to")).toBe(`${new URL(page.url()).origin}/auth/confirm`);
    await code(page).fill(CODE);
    await button(page, "auth.action.confirmCode").click();
    await expect(heading(page, "auth.recovery.title")).toBeFocused();
    await passwordField(page, "auth.field.newPassword").fill("too-short-1");
    await button(page, "auth.action.saveNewPassword").click();
    await expect(page.getByText(c("auth.error.passwordShort", { min: "15" }))).toBeVisible();
    expect(supabase.calls.filter((x) => x.method === "PUT")).toEqual([]);
    await passwordField(page, "auth.field.newPassword").fill(NEW_PASSWORD);
    await button(page, "auth.action.saveNewPassword").click();
    await expect(heading(page, "auth.recovery.done")).toBeFocused();
    const put = supabase.calls.find((x) => x.method === "PUT" && x.path === "/auth/v1/user")!;
    expect(JSON.parse(put.body!).password).toBe(NEW_PASSWORD);
    expect(put.headers.authorization).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
    expect(logoutScopes(supabase.calls)).toEqual(["?scope=others"]);
  });

  test("a refused new password (weak, same as old) is a field error, not a success, and signs nobody out", async ({ page, supabase }) => {
    for (const [mode, key] of [["weak", "auth.error.passwordWeak"], ["same", "auth.error.passwordSame"]] as const) {
      supabase.behave.updatePassword = mode;
      await checkEmail(page, "reset", ANA.email);
      await code(page).fill(CODE);
      await button(page, "auth.action.confirmCode").click();
      await passwordField(page, "auth.field.newPassword").fill(NEW_PASSWORD);
      await button(page, "auth.action.saveNewPassword").click();
      await expect(page.getByText(c(key))).toBeVisible();
      await expect(passwordField(page, "auth.field.newPassword")).toBeFocused();
      await page.evaluate((k) => localStorage.removeItem(k), STORAGE_KEY);
    }
    expect(logoutScopes(supabase.calls)).toEqual([]);
  });

  test("Send again repeats the request and says so", async ({ page, supabase }) => {
    await checkEmail(page, "reset", ANA.email);
    await expect(page.getByText(c("auth.checkEmail.resendWait", { seconds: "60" }))).toBeVisible(); // a 60 s cooldown (Supabase's own limit)
    await expect(button(page, "auth.action.sendAgain")).toHaveAttribute("aria-disabled", "true");
    await page.clock.runFor(61_000);
    await expect(page.getByText(c("auth.checkEmail.resendReady")).first()).toBeVisible(); // the hint line and the live status both say it
    await button(page, "auth.action.sendAgain").click();
    await expect(page.getByText(c("auth.checkEmail.resent"))).toBeVisible();
    expect(supabase.calls.filter((x) => x.path === "/auth/v1/recover")).toHaveLength(2);
  });
});

test.describe("/auth/confirm: every email link (verifyOtp behind a tap) and /auth/callback: Google only", () => {
  test.beforeEach(() => fixmeWhileStub("auth/index.html", "Remy"));
  const cont = (page: Page) => page.getByRole("button", { name: c("auth.action.continue"), exact: true });

  test("AC-A10: a good sign-up link verifies nothing until Continue; then it signs this browser out locally right after verifyOtp (D7)", async ({ page, supabase }) => {
    await page.goto(`/auth/confirm?token_hash=${HASH.email}&type=email`);
    await expect(heading(page, "auth.confirm.title")).toBeFocused();
    expect(page.url()).not.toContain("token_hash");
    expect(supabase.calls).toEqual([]); // a mail scanner opening the link verifies nothing
    await cont(page).click();
    await expect(heading(page, "auth.confirmed.title")).toBeFocused();
    await expect(page.getByText(c("auth.confirmed.linkBody"))).toBeVisible();
    await expect(page.getByRole("button", { name: c("auth.action.signIn"), exact: true })).toBeVisible(); // opens the form in place, so a button
    await expect(page.getByRole("link", { name: c("auth.action.backToForecast") })).toBeVisible();
    expect(verifyCalls(supabase.calls)).toEqual([{ token_hash: HASH.email, type: "email", gotrue_meta_security: {} }]);
    expect(supabase.calls.some((x) => x.path === "/auth/v1/token")).toBe(false); // no PKCE exchange
    const paths = supabase.calls.map((x) => `${x.path}${x.search}`);
    expect(paths.slice(paths.indexOf("/auth/v1/verify"))).toEqual(["/auth/v1/verify", "/auth/v1/logout?scope=local"]);
    expect(await stored(page)).toBeNull();
  });

  test("a recovery link: the session lives only for the form, then updateUser, then a global sign-out; paste works here too (D7, SC 3.3.8)", async ({ page, supabase }) => {
    await page.goto(`/auth/confirm?token_hash=${HASH.recovery}&type=recovery`);
    await expect(heading(page, "auth.forgot.title")).toBeFocused();
    expect(supabase.calls).toEqual([]);
    await cont(page).click();
    await expect(heading(page, "auth.recovery.title")).toBeFocused();
    expect(logoutScopes(supabase.calls)).toEqual([]);
    expect(await stored(page)).not.toBeNull();
    await page.evaluate(() => navigator.clipboard.writeText("pasted-from-a-password-manager"));
    await passwordField(page, "auth.field.newPassword").focus();
    await page.keyboard.press("Control+V");
    await expect(passwordField(page, "auth.field.newPassword")).toHaveValue("pasted-from-a-password-manager");
    await button(page, "auth.action.saveNewPassword").click();
    await expect(heading(page, "auth.recovery.doneLink")).toBeFocused();
    const paths = supabase.calls.map((x) => `${x.method} ${x.path}${x.search}`);
    expect(paths.slice(paths.indexOf("PUT /auth/v1/user"))).toEqual(["PUT /auth/v1/user", "POST /auth/v1/logout?scope=global"]);
    expect(await stored(page)).toBeNull();
  });

  test("a recovery link whose new password is refused signs nobody out and keeps the form", async ({ page, supabase }) => {
    supabase.behave.updatePassword = "weak";
    await page.goto(`/auth/confirm?token_hash=${HASH.recovery}&type=recovery`);
    await cont(page).click();
    await passwordField(page, "auth.field.newPassword").fill(NEW_PASSWORD);
    await button(page, "auth.action.saveNewPassword").click();
    await expect(page.getByText(c("auth.error.passwordWeak"))).toBeVisible();
    expect(logoutScopes(supabase.calls)).toEqual([]);
  });

  test("AC-A10: a used link, a missing token and a type we never sent all show the expired screen, strip the URL and verify nothing", async ({ page, supabase }) => {
    await page.goto(`/auth/confirm?token_hash=${HASH.email}&type=email`);
    await cont(page).click();
    await expect(heading(page, "auth.confirmed.title")).toBeVisible();
    await page.goto(`/auth/confirm?token_hash=${HASH.email}&type=email`); // the same link a second time
    await cont(page).click();
    await expect(heading(page, "auth.link.expired.title")).toBeFocused();
    expect(page.url()).not.toContain("token_hash");
    const before = verifyCalls(supabase.calls).length;
    for (const query of ["", "?token_hash=abc", "?type=email", "?token_hash=abc&type=magiclink", "?token_hash=abc&type=signup"]) {
      await page.goto(`/auth/confirm${query}`);
      await expect(heading(page, "auth.link.expired.title")).toBeFocused();
      expect(page.url()).not.toContain("token_hash");
    }
    expect(verifyCalls(supabase.calls)).toHaveLength(before);
  });

  test("Supabase unreachable on a link: the same unavailable screen as everywhere", async ({ page, supabase }) => {
    supabase.behave.supabaseDown = true;
    await page.goto(`/auth/confirm?token_hash=${HASH.email}&type=email`);
    await cont(page).click();
    await expect(heading(page, "auth.unavailable.title")).toBeFocused();
  });

  test("/auth/callback is the Google return only: a token_hash there verifies nothing and is stripped", async ({ page, supabase }) => {
    await page.goto(`/auth/callback?token_hash=${HASH.email}&type=email`);
    await expect(heading(page, "auth.link.expired.title")).toBeFocused();
    expect(page.url()).not.toContain("token_hash");
    expect(supabase.calls).toEqual([]);
  });

  test("AC-A10: a ?code= with no verifier here (another app or browser) shows Finish where you started, strips the code and makes no request", async ({ page, supabase }) => {
    await page.goto("/auth/callback?code=valid-code");
    await expect(heading(page, "auth.link.otherBrowser.title")).toBeFocused();
    await expect(page.getByRole("button", { name: c("auth.action.signIn"), exact: true })).toBeVisible();
    expect(page.url()).not.toContain("code=");
    expect(supabase.calls.filter((x) => x.path === "/auth/v1/token")).toEqual([]);
  });
});

test.describe("Continue with Google (PKCE, a top-level redirect)", () => {
  test.beforeEach(() => {
    fixmeWhileStub("index.html", "Remy");
    fixmeWhileStub("auth/index.html", "Remy");
  });

  test("the redirect is the exact allow-listed URL and a real S256 challenge that matches the verifier sent back", async ({ page, supabase }) => {
    await page.goto("/");
    await openAccountSheet(page);
    await page.getByRole("button", { name: c("auth.google.button"), exact: true }).click();
    await expect.poll(() => supabase.calls.some((x) => x.path === "/auth/v1/token" && x.search === "?grant_type=pkce")).toBe(true);
    const authorize = supabase.calls.find((x) => x.path === "/auth/v1/authorize")!;
    const q = new URLSearchParams(authorize.search);
    expect(q.get("provider")).toBe("google");
    expect(q.get("redirect_to")).toBe(`${new URL(page.url()).origin}/auth/callback`); // exact path, no wildcard, no query
    expect(q.get("code_challenge_method")).toBe("s256");
    const sent = JSON.parse(supabase.calls.find((x) => x.path === "/auth/v1/token" && x.search === "?grant_type=pkce")!.body!);
    expect(sent.auth_code).toBe("valid-code");
    // PKCE proof: SHA-256 of the verifier we send equals the challenge we announced. The implicit flow has neither.
    expect(createHash("sha256").update(sent.code_verifier).digest("base64url")).toBe(q.get("code_challenge"));
    expect(page.url()).not.toContain("code=");
  });
});
