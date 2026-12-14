import { createHash } from "node:crypto";
import { test, expect, ANA, LEAD, PUBLISHABLE, STORAGE_KEY, SUPA, expectNoAxeViolations } from "./supabase-mock.ts";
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
    await page.getByRole("button", { name: c("auth.close") }).click();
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
}
