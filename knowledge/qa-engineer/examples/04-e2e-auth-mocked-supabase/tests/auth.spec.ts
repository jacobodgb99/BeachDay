import { createHash } from "node:crypto";
import { test, expect, ANA, LEAD, PUBLISHABLE, STORAGE_KEY, CODE, HASH, expectNoAxeViolations } from "./supabase-mock.ts";
import copy from "../../../../ux-designer-apple-hig/examples/02-copy-deck-lint/copy.auth.en.json" with { type: "json" };

// Copy comes from Wren's deck, so a reworded string fails here instead of drifting.
const c = (key: string, vars: Record<string, string> = {}) =>
  (copy as unknown as Record<string, { text: string }>)[key]!.text.replace(/\{(\w+)\}/g, (_, n) => vars[n] ?? `{${n}}`);

const openSheet = async (page: import("@playwright/test").Page) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Account" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
};
const email = (page: import("@playwright/test").Page) => page.getByLabel(c("auth.field.email"), { exact: true });
const password = (page: import("@playwright/test").Page, key = "auth.field.password") => page.getByLabel(c(key), { exact: true });
const submit = (page: import("@playwright/test").Page, key: string) => page.getByRole("button", { name: c(key), exact: true });

test.describe("sign-in screens (Supabase mocked, no live call)", () => {
  test("AC-A1: signed out at launch, no auth UI, no request to Supabase, forecast visible", async ({ page, supabase, blocked }) => {
    await page.goto("/");
    await expect(page.locator("#forecast")).toHaveText(/Great beach day/);
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(supabase.calls).toEqual([]);
    expect(blocked).toEqual([]);
  });

  test("AC-A2 / SC 3.3.8: paste works, autocomplete values are right, nothing is autocomplete=off", async ({ page }) => {
    await openSheet(page);
    await expect(email(page)).toHaveAttribute("autocomplete", "username");
    await expect(password(page)).toHaveAttribute("autocomplete", "current-password");
    await page.evaluate(() => navigator.clipboard.writeText("pasted-from-a-password-manager"));
    await password(page).focus();
    await page.keyboard.press("Control+V");
    await expect(password(page)).toHaveValue("pasted-from-a-password-manager");
    await page.getByRole("button", { name: c("auth.action.createInstead") }).click();
    await expect(password(page, "auth.field.newPassword")).toHaveAttribute("autocomplete", "new-password");
    await password(page, "auth.field.newPassword").focus();
    await page.keyboard.press("Control+V");
    await expect(password(page, "auth.field.newPassword")).toHaveValue("pasted-from-a-password-manager");
    await page.getByRole("button", { name: c("auth.action.signInInstead") }).click();
    await page.getByRole("button", { name: c("auth.action.forgotPassword") }).click();
    await expect(email(page)).toHaveAttribute("autocomplete", "email");
    expect(await page.locator('input[autocomplete="off"]').count()).toBe(0);
  });

  test("sign in: publishable key only, password grant, session kept, no secret anywhere", async ({ page, supabase, blocked }) => {
    await openSheet(page);
    await email(page).fill(ANA.email);
    await password(page).fill(ANA.password);
    await submit(page, "auth.action.signIn").click();
    await expect(page.locator("#page-status")).toHaveText(c("auth.account.signedInAs", { email: ANA.email }));
    const token = supabase.calls.find((x) => x.path === "/auth/v1/token");
    expect(token?.search).toBe("?grant_type=password");
    expect(token?.headers.apikey).toBe(PUBLISHABLE);
    const everything = JSON.stringify(supabase.calls);
    expect(everything).not.toMatch(/sb_secret_|service_role/);
    const stored = await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY);
    expect(JSON.parse(stored!).user.email).toBe(ANA.email);
    expect(blocked).toEqual([]);
  });

  test("AC-A4: wrong password and unknown email give the same alert, and it never names the wrong part", async ({ page }) => {
    const texts: string[] = [];
    for (const [mail, pw] of [[ANA.email, "nope-nope-nope"], ["nobody@example.test", "whatever-long-1"]] as const) {
      await openSheet(page);
      await email(page).fill(mail);
      await password(page).fill(pw);
      await submit(page, "auth.action.signIn").click();
      await expect(page.getByRole("alert")).toHaveText(c("auth.error.signInFailed"));
      texts.push((await page.getByRole("alert").textContent())!);
      await expect(password(page)).toHaveValue(""); // password cleared, email kept
      await expect(email(page)).toHaveValue(mail);
    }
    expect(texts[0]).toBe(texts[1]);
    expect(texts[0]).not.toMatch(/no account|not found|wrong password|already/i);
  });

  test("AC-A6: invalid email puts focus on the field, aria-invalid and aria-describedby point at the error", async ({ page, supabase }) => {
    await openSheet(page);
    await email(page).fill("not-an-email");
    await submit(page, "auth.action.signIn").click();
    await expect(email(page)).toBeFocused();
    await expect(email(page)).toHaveAttribute("aria-invalid", "true");
    const describedby = (await email(page).getAttribute("aria-describedby"))!;
    await expect(page.locator(`#${describedby}`)).toContainText(c("auth.error.emailInvalid"));
    expect(supabase.calls).toEqual([]); // nothing sent for an invalid form
  });

  test("AC-A3: reset and sign-up show the same screen for a known address, an unknown one and a per-address limit", async ({ page, supabase }) => {
    const seen: string[] = [];
    for (const [mode, who] of [["ok", ANA.email], ["ok", "nobody@example.test"], ["emailLimit", ANA.email]] as const) {
      supabase.behave.recover = mode;
      await openSheet(page);
      await page.getByRole("button", { name: c("auth.action.forgotPassword") }).click();
      await email(page).fill(who);
      await submit(page, "auth.action.sendLink").click();
      await expect(page.getByRole("heading", { name: c("auth.checkEmail.title") })).toBeFocused();
      const text = (await page.getByRole("dialog").innerText()).replaceAll(who, "<email>");
      seen.push(text);
      await page.getByRole("button", { name: c("auth.close") }).click();
    }
    expect(new Set(seen).size).toBe(1);
    expect(seen[0]).toContain("If an account exists for");
    // sign-up: a new address and an existing one
    const signup: string[] = [];
    for (const mode of ["new", "existing"] as const) {
      supabase.behave.signup = mode;
      await openSheet(page);
      await page.getByRole("button", { name: c("auth.action.createInstead") }).click();
      await email(page).fill("pat@example.test");
      await password(page, "auth.field.newPassword").fill("a-long-enough-example-1");
      await submit(page, "auth.action.createAccount").click();
      await expect(page.getByRole("heading", { name: c("auth.checkEmail.title") })).toBeVisible();
      signup.push(await page.getByRole("dialog").innerText());
      await page.getByRole("button", { name: c("auth.close") }).click();
    }
    expect(signup[0]).toBe(signup[1]);
  });

  test("rate limit per IP is an error, not a success screen", async ({ page, supabase }) => {
    supabase.behave.recover = "ipLimit";
    await openSheet(page);
    await page.getByRole("button", { name: c("auth.action.forgotPassword") }).click();
    await email(page).fill(ANA.email);
    await submit(page, "auth.action.sendLink").click();
    await expect(page.getByRole("alert")).toHaveText(c("auth.error.rateLimited"));
  });

  test("AC-A7: Supabase unreachable, the forecast still works and the sheet says unavailable", async ({ page, supabase, blocked }) => {
    supabase.behave.supabaseDown = true;
    await openSheet(page);
    await email(page).fill(ANA.email);
    await password(page).fill(ANA.password);
    await submit(page, "auth.action.signIn").click();
    await expect(page.getByRole("alert")).toContainText(c("auth.unavailable.title"));
    await expect(page.getByRole("alert")).toContainText(c("auth.unavailable.body"));
    await page.getByRole("button", { name: c("auth.close") }).click();
    await expect(page.locator("#forecast")).toHaveText(/Great beach day/);
    expect(blocked).toEqual([]);
  });

  test("log out sends scope local, log out everywhere sends scope global", async ({ page, supabase }) => {
    await supabase.signedIn(ANA);
    await openSheet(page);
    await page.getByRole("button", { name: c("auth.action.signOut"), exact: true }).click();
    await expect(page.locator("#page-status")).toHaveText(c("auth.status.signedOut"));
    expect(supabase.calls.filter((x) => x.path === "/auth/v1/logout").map((x) => x.search)).toEqual(["?scope=local"]);
    expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).toBeNull();
    await supabase.signedIn(ANA);
    await page.reload();
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByRole("button", { name: c("auth.action.signOutEverywhere") }).click();
    await expect(page.locator("#page-status")).toHaveText(c("auth.status.signedOut"));
    expect(supabase.calls.filter((x) => x.path === "/auth/v1/logout").map((x) => x.search)).toEqual(["?scope=local", "?scope=global"]);
  });
});

const NEW_PASSWORD = "a-long-enough-example-1"; // 23 characters, over the proposed minimum of 15
const sheetCheckEmail = async (page: import("@playwright/test").Page, kind: "reset" | "signUp", who: string) => {
  await openSheet(page);
  if (kind === "reset") {
    await page.getByRole("button", { name: c("auth.action.forgotPassword") }).click();
    await email(page).fill(who);
    await submit(page, "auth.action.sendLink").click();
  } else {
    await page.getByRole("button", { name: c("auth.action.createInstead") }).click();
    await email(page).fill(who);
    await password(page, "auth.field.newPassword").fill(NEW_PASSWORD);
    await submit(page, "auth.action.createAccount").click();
  }
  await expect(page.getByRole("heading", { name: c("auth.checkEmail.title") })).toBeFocused();
};
const code = (page: import("@playwright/test").Page) => page.getByLabel(c("auth.field.code"), { exact: true });
const verifyCalls = (calls: { path: string; body: string | null }[]) => calls.filter((x) => x.path === "/auth/v1/verify").map((x) => JSON.parse(x.body!));

test.describe("email codes: type the code where you started (verifyOtp, no PKCE)", () => {
  test("AC-A10b: the code field is one-time-code, accepts paste, and a wrong code reads the same for any address", async ({ page, supabase }) => {
    await sheetCheckEmail(page, "reset", ANA.email);
    await expect(code(page)).toHaveAttribute("autocomplete", "one-time-code");
    await expect(code(page)).toHaveAttribute("inputmode", "numeric");
    await expect(page.getByText(c("auth.checkEmail.codeHint"))).toBeVisible();
    expect(await page.locator('input[autocomplete="off"]').count()).toBe(0);
    await page.evaluate(() => navigator.clipboard.writeText("987 654"));
    await code(page).focus();
    await page.keyboard.press("Control+V");
    await expect(code(page)).toHaveValue("987 654"); // a real paste; spaces are stripped when it is sent, not blocked
    const alerts: string[] = [];
    for (const [who, kind] of [[ANA.email, "reset"], ["nobody@example.test", "reset"], ["pat@example.test", "signUp"]] as const) {
      supabase.behave.signup = "existing"; // sign-up for an address that already has an account: no code is ever valid
      await page.getByRole("button", { name: c("auth.close") }).click();
      await sheetCheckEmail(page, kind, who);
      await code(page).fill(who === ANA.email ? "000000" : CODE); // a wrong code for a real account; the "right" code for an address never sent one
      await submit(page, "auth.action.confirmCode").click();
      await expect(code(page)).toBeFocused();                      // focus stays on the field
      await expect(code(page)).toHaveAttribute("aria-invalid", "true");
      const described = (await code(page).getAttribute("aria-describedby"))!;
      expect(described).toContain("code-error");
      await expect(page.locator("#code-error")).toContainText(c("auth.error.codeInvalid"));
      alerts.push((await page.locator("#code-error").textContent())!);
    }
    expect(new Set(alerts).size).toBe(1);
    expect(alerts[0]).not.toMatch(/no account|not found|doesn't exist|already/i);
    expect(verifyCalls(supabase.calls).every((v) => v.token_hash === undefined)).toBe(true); // typed codes never send a token_hash
  });

  test("sign-up code: verifyOtp type email, signed in right there, link target is /auth/confirm", async ({ page, supabase, blocked }) => {
    await sheetCheckEmail(page, "signUp", "pat@example.test");
    const signup = supabase.calls.find((x) => x.path === "/auth/v1/signup")!;
    expect(new URLSearchParams(signup.search).get("redirect_to")).toBe(`${new URL(page.url()).origin}/auth/confirm`);
    await expect(page.getByText(c("auth.checkEmail.signUp", { email: "pat@example.test" }))).toBeVisible();
    await expect(page.getByText(c("auth.checkEmail.nothing"))).toBeVisible();
    await code(page).fill(CODE);
    await submit(page, "auth.action.confirmCode").click();
    await expect(page.locator("#page-status")).toHaveText(c("auth.account.signedInAs", { email: ANA.email }));
    await expect(page.getByRole("dialog")).toBeHidden();
    expect(verifyCalls(supabase.calls)).toEqual([{ email: "pat@example.test", token: CODE, type: "email", gotrue_meta_security: {} }]);
    expect(supabase.calls.find((x) => x.path === "/auth/v1/verify")!.headers.apikey).toBe(PUBLISHABLE);
    expect(blocked).toEqual([]);
  });

  test("reset code: verifyOtp type recovery, then the new-password form in the same sheet, then other sessions end", async ({ page, supabase }) => {
    await sheetCheckEmail(page, "reset", ANA.email);
    const recover = supabase.calls.find((x) => x.path === "/auth/v1/recover")!;
    expect(new URLSearchParams(recover.search).get("redirect_to")).toBe(`${new URL(page.url()).origin}/auth/confirm`);
    await expect(page.getByText(c("auth.checkEmail.reset", { email: ANA.email }))).toBeVisible();
    await code(page).fill(CODE);
    await submit(page, "auth.action.confirmCode").click();
    await expect(page.getByRole("heading", { name: c("auth.recovery.title") })).toBeFocused();
    expect(verifyCalls(supabase.calls).map((v) => v.type)).toEqual(["recovery"]);
    await expect(password(page, "auth.field.newPassword")).toHaveAttribute("autocomplete", "new-password");
    await expect(page.getByText(c("auth.hint.passwordLength", { min: "15" }))).toBeVisible();
    await password(page, "auth.field.newPassword").fill("too-short-1");
    await submit(page, "auth.action.saveNewPassword").click();
    await expect(page.locator("#password-error")).toContainText(c("auth.error.passwordShort", { min: "15" }));
    await expect(password(page, "auth.field.newPassword")).toBeFocused();
    expect(supabase.calls.filter((x) => x.method === "PUT")).toEqual([]);   // nothing sent for a short password
    await password(page, "auth.field.newPassword").fill(NEW_PASSWORD);
    await submit(page, "auth.action.saveNewPassword").click();
    await expect(page.getByRole("heading", { name: c("auth.recovery.done") })).toBeFocused();
    const put = supabase.calls.find((x) => x.method === "PUT" && x.path === "/auth/v1/user")!;
    expect(JSON.parse(put.body!).password).toBe(NEW_PASSWORD); // supabase-js also adds code_challenge: null here; only the password matters
    expect(put.headers.authorization).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
    expect(supabase.calls.filter((x) => x.path === "/auth/v1/logout").map((x) => x.search)).toEqual(["?scope=others"]);
  });

  test("new password: weak and same-as-old are field errors, not a success", async ({ page, supabase }) => {
    for (const [mode, key] of [["weak", "auth.error.passwordWeak"], ["same", "auth.error.passwordSame"]] as const) {
      supabase.behave.updatePassword = mode;
      await sheetCheckEmail(page, "reset", ANA.email);
      await code(page).fill(CODE);
      await submit(page, "auth.action.confirmCode").click();
      await password(page, "auth.field.newPassword").fill(NEW_PASSWORD);
      await submit(page, "auth.action.saveNewPassword").click();
      await expect(page.locator("#password-error")).toContainText(c(key));
      await expect(password(page, "auth.field.newPassword")).toBeFocused();
      await page.getByRole("button", { name: c("auth.close") }).click();
      await page.evaluate((k) => localStorage.removeItem(k), STORAGE_KEY); // the code just signed this browser in; start signed out again
    }
    expect(supabase.calls.filter((x) => x.path === "/auth/v1/logout")).toEqual([]);
  });

  test("Send again repeats the request and says so", async ({ page, supabase }) => {
    await sheetCheckEmail(page, "reset", ANA.email);
    await page.getByRole("button", { name: c("auth.action.sendAgain") }).click();
    await expect(page.locator("#status")).toHaveText(c("auth.checkEmail.resent"));
    expect(supabase.calls.filter((x) => x.path === "/auth/v1/recover")).toHaveLength(2);
  });
});

test.describe("email links: /auth/confirm is the one landing for every email link (verifyOtp, behind a tap)", () => {
  test("AC-A10: a good sign-up link verifies nothing until Continue, then says to sign in; the token is gone from the URL", async ({ page, supabase, blocked }) => {
    await page.goto(`/auth/confirm?token_hash=${HASH.email}&type=email`);
    await expect(page.getByRole("heading", { name: c("auth.confirm.title") })).toBeFocused();
    await expect(page.getByText(c("auth.confirm.body"))).toBeVisible();
    expect(page.url()).not.toContain("token_hash");
    expect(supabase.calls).toEqual([]);                                  // a mail scanner opening the link verifies nothing
    await page.getByRole("button", { name: c("auth.action.continue"), exact: true }).click();
    await expect(page.getByRole("heading", { name: c("auth.confirmed.title") })).toBeFocused();
    await expect(page.getByText(c("auth.confirmed.linkBody"))).toBeVisible();
    await expect(page.getByRole("link", { name: c("auth.action.signIn"), exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: c("auth.action.backToForecast") })).toBeVisible();
    expect(verifyCalls(supabase.calls)).toEqual([{ token_hash: HASH.email, type: "email", gotrue_meta_security: {} }]);
    expect(supabase.calls.some((x) => x.path === "/auth/v1/token")).toBe(false); // no PKCE exchange: it needs no verifier
    // D7: type=email signs this browser out locally right after verifyOtp (the page says "sign in"; the link may be open on someone else's device)
    const paths = supabase.calls.map((x) => `${x.path}${x.search}`);
    expect(paths.slice(paths.indexOf("/auth/v1/verify"))).toEqual(["/auth/v1/verify", "/auth/v1/logout?scope=local"]); // immediately after, nothing in between
    expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).toBeNull();
    expect(blocked).toEqual([]);
  });

  test("a recovery link: the session lives only for the form, then updateUser, then a global sign-out (D7)", async ({ page, supabase }) => {
    await page.goto(`/auth/confirm?token_hash=${HASH.recovery}&type=recovery`);
    await expect(page.getByRole("heading", { name: c("auth.forgot.title") })).toBeFocused();
    expect(supabase.calls).toEqual([]);
    await page.getByRole("button", { name: c("auth.action.continue"), exact: true }).click();
    await expect(page.getByRole("heading", { name: c("auth.recovery.title") })).toBeFocused();
    // verifyOtp stored a session so updateUser can run; nothing is signed out yet
    expect(supabase.calls.filter((x) => x.path === "/auth/v1/logout")).toEqual([]);
    expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).not.toBeNull();
    await expect(password(page, "auth.field.newPassword")).toHaveAttribute("autocomplete", "new-password");
    await page.evaluate(() => navigator.clipboard.writeText("pasted-from-a-password-manager"));
    await password(page, "auth.field.newPassword").focus();
    await page.keyboard.press("Control+V");                              // SC 3.3.8 on the page too
    await expect(password(page, "auth.field.newPassword")).toHaveValue("pasted-from-a-password-manager");
    await submit(page, "auth.action.saveNewPassword").click();
    await expect(page.getByRole("heading", { name: c("auth.recovery.doneLink") })).toBeFocused(); // "Password changed. Sign in with your new password."
    await expect(page.getByRole("link", { name: c("auth.action.signIn"), exact: true })).toBeVisible();
    expect(verifyCalls(supabase.calls)).toEqual([{ token_hash: HASH.recovery, type: "recovery", gotrue_meta_security: {} }]);
    // after updateUser succeeds: scope global (every device, this one too), never "others"
    const paths = supabase.calls.map((x) => `${x.method} ${x.path}${x.search}`);
    expect(paths.slice(paths.indexOf("PUT /auth/v1/user"))).toEqual(["PUT /auth/v1/user", "POST /auth/v1/logout?scope=global"]);
    expect(supabase.calls.filter((x) => x.path === "/auth/v1/logout").map((x) => x.search)).toEqual(["?scope=global"]);
    expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).toBeNull();
  });

  test("a recovery link whose new password is refused signs nobody out and keeps the form", async ({ page, supabase }) => {
    supabase.behave.updatePassword = "weak";
    await page.goto(`/auth/confirm?token_hash=${HASH.recovery}&type=recovery`);
    await page.getByRole("button", { name: c("auth.action.continue"), exact: true }).click();
    await password(page, "auth.field.newPassword").fill(NEW_PASSWORD);
    await submit(page, "auth.action.saveNewPassword").click();
    await expect(page.locator("#password-error")).toContainText(c("auth.error.passwordWeak"));
    expect(supabase.calls.filter((x) => x.path === "/auth/v1/logout")).toEqual([]); // the global sign-out runs only after updateUser succeeds
  });

  test("AC-A10: a used link, a missing token and a type we never sent all show the expired screen and strip the URL", async ({ page, supabase }) => {
    await page.goto(`/auth/confirm?token_hash=${HASH.email}&type=email`);
    await page.getByRole("button", { name: c("auth.action.continue"), exact: true }).click();
    await expect(page.getByRole("heading", { name: c("auth.confirmed.title") })).toBeVisible();
    await page.goto(`/auth/confirm?token_hash=${HASH.email}&type=email`);   // the same link a second time
    await page.getByRole("button", { name: c("auth.action.continue"), exact: true }).click();
    await expect(page.getByRole("heading", { name: c("auth.link.expired.title") })).toBeFocused();
    await expect(page.getByRole("link", { name: c("auth.action.getNewLink") })).toBeVisible();
    expect(page.url()).not.toContain("token_hash");
    const before = verifyCalls(supabase.calls).length;
    for (const query of ["", "?token_hash=abc", "?type=email", "?token_hash=abc&type=magiclink", "?token_hash=abc&type=signup"]) {
      await page.goto(`/auth/confirm${query}`);
      await expect(page.getByRole("heading", { name: c("auth.link.expired.title") })).toBeFocused();
      expect(page.url()).not.toContain("token_hash");
    }
    expect(verifyCalls(supabase.calls)).toHaveLength(before);                  // nothing was verified for a link we would not have sent
  });

  test("Get a new link opens the matching request in the app, and unavailable fails closed with the same screen as everywhere", async ({ page, supabase }) => {
    await page.goto("/auth/confirm?token_hash=old&type=recovery");
    await page.getByRole("button", { name: c("auth.action.continue"), exact: true }).click(); // a link we never sent: refused only after the tap
    await page.getByRole("link", { name: c("auth.action.getNewLink") }).click();
    await expect(page.getByRole("heading", { name: c("auth.forgot.title") })).toBeFocused(); // the reset request, in the sheet
    expect(page.url()).not.toContain("auth=");
    supabase.behave.supabaseDown = true;
    await page.goto(`/auth/confirm?token_hash=${HASH.email}&type=email`);
    await page.getByRole("button", { name: c("auth.action.continue"), exact: true }).click();
    await expect(page.getByRole("heading", { name: c("auth.unavailable.title") })).toBeFocused();
  });

  test("/auth/callback is the Google return only: a token_hash there verifies nothing and is stripped", async ({ page, supabase }) => {
    await page.goto(`/auth/callback?token_hash=${HASH.email}&type=email`);
    await expect(page.getByRole("heading", { name: c("auth.link.expired.title") })).toBeFocused();
    expect(page.url()).not.toContain("token_hash");
    expect(supabase.calls).toEqual([]);
  });
});

test.describe("Continue with Google (PKCE, top-level redirect)", () => {
  test("AC-A11: exact label, the G is hidden from screen readers, hit area at least 44 px, as wide as Sign in", async ({ page }) => {
    await openSheet(page);
    const g = page.getByRole("button", { name: c("auth.google.button"), exact: true });
    await expect(g).toBeVisible();
    await expect(g.locator('[aria-hidden="true"]')).toHaveText("G");
    const gb = (await g.boundingBox())!;
    const sb = (await submit(page, "auth.action.signIn").boundingBox())!;
    expect(gb.height).toBeGreaterThanOrEqual(44);
    expect(Math.abs(gb.width - sb.width)).toBeLessThanOrEqual(1);
  });

  test("redirect uses the exact allow-listed URL and a real S256 challenge that matches the verifier sent back", async ({ page, supabase }) => {
    await openSheet(page);
    await page.getByRole("button", { name: c("auth.google.button") }).click();
    await expect(page.getByRole("heading", { name: c("auth.confirmed.title") })).toBeFocused();
    const authorize = supabase.calls.find((x) => x.path === "/auth/v1/authorize")!;
    const q = new URLSearchParams(authorize.search);
    expect(q.get("provider")).toBe("google");
    expect(q.get("redirect_to")).toBe(`${new URL(page.url()).origin}/auth/callback`); // exact path, no wildcard, no query
    expect(q.get("code_challenge_method")).toBe("s256");
    const exchange = supabase.calls.find((x) => x.path === "/auth/v1/token" && x.search === "?grant_type=pkce")!;
    const sent = JSON.parse(exchange.body!);
    expect(sent.auth_code).toBe("valid-code");
    // PKCE proof: SHA-256 of the verifier we send equals the challenge we announced first. Implicit flow has neither.
    expect(createHash("sha256").update(sent.code_verifier).digest("base64url")).toBe(q.get("code_challenge"));
    expect(page.url()).not.toContain("code=");               // AC-A10: the one-time code is gone from the address bar
    expect(new URL(page.url()).pathname).toBe("/auth/callback");
  });

  test("AC-A10: a code with no verifier here (other app or browser) shows the right screen and strips the code", async ({ page, supabase }) => {
    await page.goto("/auth/callback?code=valid-code");
    await expect(page.getByRole("heading", { name: c("auth.link.otherBrowser.title") })).toBeFocused();
    await expect(page.getByRole("link", { name: c("auth.action.signIn") })).toBeVisible();
    expect(page.url()).not.toContain("code=");
    expect(supabase.calls.filter((x) => x.path === "/auth/v1/token")).toEqual([]); // the library stops before the network
    await expectNoAxeViolations(page, "callback, other browser");
  });
});

test.describe("Agents page: the server decides (/api/agents mocked)", () => {
  test("signed out: sign-in prompt, no /api/agents call, no console content", async ({ page, agentCalls }) => {
    await page.goto("/agents");
    await expect(page.getByRole("heading", { name: c("auth.signIn.title") })).toBeFocused();
    await expect(page.getByText(c("auth.console.signInPrompt"))).toBeVisible();
    expect(agentCalls).toEqual([]);
  });

  test("AC-A8: signed-in user gets 403 and sees only the denied screen", async ({ page, supabase, agentCalls }) => {
    supabase.behave.agents = 403;
    await supabase.signedIn(ANA);
    await page.goto("/agents");
    await expect(page.getByRole("heading", { name: c("auth.denied.title") })).toBeFocused();
    await expect(page.getByText(c("auth.denied.body", { email: ANA.email }))).toBeVisible();
    await expect(page.getByText("Isobel")).toHaveCount(0);
    expect(agentCalls).toHaveLength(1);
    expect(agentCalls[0]!.headers.authorization).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/); // bearer header, never a cookie
    expect(agentCalls[0]!.headers.cookie).toBeUndefined();
  });

  test("super_admin gets 200 and the list; a 401 signs the device out locally and says so", async ({ page, supabase, agentCalls }) => {
    await supabase.signedIn(LEAD);
    await page.goto("/agents");
    await expect(page.getByRole("listitem")).toHaveText(["Isobel", "Otto"]);
    supabase.behave.agents = 401;
    await page.reload();
    await expect(page.getByRole("heading", { name: c("auth.expired.title") })).toBeFocused();
    expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).toBeNull();
    expect(agentCalls).toHaveLength(2);
  });

  test("AC-A7: /api/agents unreachable shows only the unavailable screen and nothing from the console", async ({ page, supabase, agentCalls }) => {
    supabase.behave.agents = "down";
    await supabase.signedIn(LEAD);
    await page.goto("/agents");
    await expect(page.getByRole("heading", { name: c("auth.unavailable.title") })).toBeFocused();
    await expect(page.getByText("Isobel")).toHaveCount(0);
    expect(agentCalls).toHaveLength(1);
  });
});

test.describe("no live calls (the guard itself)", () => {
  test("a request to an unmocked host is aborted and recorded, so a forgotten real call fails loudly", async ({ page, blocked }) => {
    await page.goto("/");
    const failed = await page.evaluate(() => fetch("https://api.anthropic.com/v1/messages").then(() => false, () => true));
    expect(failed).toBe(true);
    expect(blocked).toEqual(["https://api.anthropic.com/v1/messages"]);
    blocked.length = 0; // the point was made; keep the fixture's own end-of-test check quiet
  });
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`axe: every auth state, ${colorScheme}`, async ({ page, supabase }) => {
    await page.emulateMedia({ colorScheme });
    await openSheet(page);
    await expectNoAxeViolations(page, "sign in, idle");
    await submit(page, "auth.action.signIn").click();
    await expect(page.locator("#email-error")).toContainText(c("auth.error.emailRequired"));
    await expectNoAxeViolations(page, "sign in, field errors");
    await email(page).fill(ANA.email);
    await password(page).fill("wrong-wrong-wrong");
    await submit(page, "auth.action.signIn").click();
    await expect(page.getByRole("alert")).toHaveText(c("auth.error.signInFailed"));
    await expectNoAxeViolations(page, "sign in, wrong credentials");
    await page.getByRole("button", { name: c("auth.action.createInstead") }).click();
    await expectNoAxeViolations(page, "create account");
    await page.getByRole("button", { name: c("auth.action.signInInstead") }).click();
    await page.getByRole("button", { name: c("auth.action.forgotPassword") }).click();
    await expectNoAxeViolations(page, "forgot password");
    await expect(email(page)).toHaveValue(ANA.email); // WCAG 3.3.7: the typed email is kept between views
    await email(page).fill("");
    await submit(page, "auth.action.sendLink").click();
    await expect(page.locator("#email-error")).toContainText(c("auth.error.emailRequired"));
    await expectNoAxeViolations(page, "forgot password, field error");
    await email(page).fill(ANA.email);
    await submit(page, "auth.action.sendLink").click();
    await expect(page.getByRole("heading", { name: c("auth.checkEmail.title") })).toBeFocused();
    await expectNoAxeViolations(page, "check your email");
    await code(page).fill("000000");
    await submit(page, "auth.action.confirmCode").click();
    await expect(page.locator("#code-error")).toContainText(c("auth.error.codeInvalid"));
    await expectNoAxeViolations(page, "check your email, wrong code");
    await code(page).fill(CODE);
    await submit(page, "auth.action.confirmCode").click();
    await expect(page.getByRole("heading", { name: c("auth.recovery.title") })).toBeFocused();
    await expectNoAxeViolations(page, "set a new password");
    await submit(page, "auth.action.saveNewPassword").click();
    await expect(page.locator("#password-error")).toContainText(c("auth.error.passwordRequired"));
    await expectNoAxeViolations(page, "set a new password, field error");
    await password(page, "auth.field.newPassword").fill(NEW_PASSWORD);
    await submit(page, "auth.action.saveNewPassword").click();
    await expect(page.getByRole("heading", { name: c("auth.recovery.done") })).toBeFocused();
    await expectNoAxeViolations(page, "password updated");
    await page.getByRole("button", { name: c("auth.close") }).click();
    await page.evaluate((k) => localStorage.removeItem(k), STORAGE_KEY); // the code just signed this browser in; start signed out again
    supabase.behave.supabaseDown = true;
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByRole("button", { name: c("auth.action.forgotPassword") }).click();
    await email(page).fill(ANA.email);
    await submit(page, "auth.action.sendLink").click();
    await expect(page.getByRole("alert")).toContainText(c("auth.unavailable.title"));
    await expectNoAxeViolations(page, "unavailable");
  });

  test(`axe: signed-in sheet and Agents states, ${colorScheme}`, async ({ page, supabase, agentCalls }) => {
    void agentCalls;
    await page.emulateMedia({ colorScheme });
    await supabase.signedIn(LEAD);
    await openSheet(page);
    await expect(page.locator("#who")).toHaveText(c("auth.account.signedInAs", { email: LEAD.email }));
    await expectNoAxeViolations(page, "signed in");
    for (const [status, heading] of [[200, "Agents"], [403, c("auth.denied.title")], [401, c("auth.expired.title")], ["down", c("auth.unavailable.title")]] as const) {
      supabase.behave.agents = status;
      await supabase.signedIn(LEAD);
      await page.goto("/agents");
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
      await expectNoAxeViolations(page, `agents ${status}`);
    }
    await page.goto("/auth/callback?code=valid-code");
    await expect(page.getByRole("heading", { name: c("auth.link.otherBrowser.title") })).toBeVisible();
    await expectNoAxeViolations(page, "callback, other browser");
  });

  test(`axe: /auth/confirm states, ${colorScheme}`, async ({ page, supabase }) => {
    await page.emulateMedia({ colorScheme });
    const cont = () => page.getByRole("button", { name: c("auth.action.continue"), exact: true });
    await page.goto(`/auth/confirm?token_hash=${HASH.email}&type=email`);
    await expect(page.getByRole("heading", { name: c("auth.confirm.title") })).toBeVisible();
    await expectNoAxeViolations(page, "confirm, ready (email)");
    await cont().click();
    await expect(page.getByRole("heading", { name: c("auth.confirmed.title") })).toBeVisible();
    await expectNoAxeViolations(page, "confirm, confirmed");
    await page.goto(`/auth/confirm?token_hash=${HASH.email}&type=email`);
    await cont().click();
    await expect(page.getByRole("heading", { name: c("auth.link.expired.title") })).toBeVisible();
    await expectNoAxeViolations(page, "confirm, used or expired");
    await page.goto(`/auth/confirm?token_hash=${HASH.recovery}&type=recovery`);
    await expect(page.getByRole("heading", { name: c("auth.forgot.title") })).toBeVisible();
    await expectNoAxeViolations(page, "confirm, ready (recovery)");
    await cont().click();
    await expect(page.getByRole("heading", { name: c("auth.recovery.title") })).toBeVisible();
    await expectNoAxeViolations(page, "confirm, new password");
    await submit(page, "auth.action.saveNewPassword").click();
    await expect(page.locator("#password-error")).toContainText(c("auth.error.passwordRequired"));
    await expectNoAxeViolations(page, "confirm, new password, field error");
    await password(page, "auth.field.newPassword").fill(NEW_PASSWORD);
    await submit(page, "auth.action.saveNewPassword").click();
    await expect(page.getByRole("heading", { name: c("auth.recovery.doneLink") })).toBeVisible();
    await expectNoAxeViolations(page, "confirm, password updated");
    supabase.behave.supabaseDown = true;
    await page.goto(`/auth/confirm?token_hash=${HASH.email}&type=email`);
    await cont().click();
    await expect(page.getByRole("heading", { name: c("auth.unavailable.title") })).toBeVisible();
    await expectNoAxeViolations(page, "confirm, unavailable");
  });
}
