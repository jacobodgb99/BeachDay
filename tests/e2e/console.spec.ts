// The Agent Console (/console/): sign-in gate, the agent list, chat (SSE), change jobs, the review diff, Approve and its refusals.
// Supabase and /api/* are mocked (helpers/supabase.ts, helpers/console-api.ts); there is no Claude, no GitHub, no Blobs and no secret.
// Marked fixme only while console/index.html is the wave-0 stub; it switches on by itself when Otto replaces it.
// Acceptance: docs/design/ux/auth-flows.md section 8 (AC-A7 to A9), docs/04-agent-console.md sections 3 to 5, doc 05 section 1.5 and SEC-12/15/20.
import type { Page } from "@playwright/test";
import { c } from "./helpers/copy.ts";
import { API_ERROR_STATUS, COMMIT_SHA, REPO_URL, type ApiErrorCode, type ConsoleApiMock } from "./helpers/console-api.ts";
import { expect, test } from "./helpers/fixtures.ts";
import { ANA, LEAD, STORAGE_KEY, SUPABASE_REF } from "./helpers/supabase.ts";
import { fixmeWhileStub } from "./helpers/ui-state.ts";
import { alertText, composer, confirmApprove, heading, openAgent, openConfirm, reachProposal } from "./helpers/console-ui.ts";
import { button, emailField, gotoConsoleAs, passwordField, RAW_CODE } from "./helpers/ui.ts";

// The console never reads the forecast app's remembered beach, and the storage test below wants only Supabase's own key.
test.use({ beachId: null });
test.beforeEach(() => fixmeWhileStub("console/index.html", "Otto"));

/** Every /api/* request the console made carries one bearer JWT, no cookie, no job MAC, no credential in the URL (doc 04 section 5.2). */
function expectBearerOnly(api: ConsoleApiMock): void {
  for (const call of api.calls) {
    expect(call.headers.authorization, `${call.method} ${call.path}`).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
    expect(call.headers.cookie).toBeUndefined();
    expect(call.headers["x-job-mac"]).toBeUndefined();
    expect(call.search).not.toMatch(/token|jwt|apikey|code=/i);
  }
}

// ---- the gate ----
test.describe("console: the gate (the server decides)", () => {
  test("signed out: only the sign-in view, no /api call, nothing from the console (AC-A1/A7 on the Agents page)", async ({ page, consoleApi }) => {
    await page.goto("/console/");
    await expect(heading(page, "auth.signIn.title")).toBeFocused();
    await expect(page.getByText(c("auth.console.signInPrompt"))).toBeVisible();
    await expect(page.getByText("Isobel")).toHaveCount(0);
    expect(consoleApi.calls).toEqual([]);
    await expect(page.getByRole("link", { name: c("auth.action.backToForecast") }).or(page.getByRole("link", { name: c("console.back.forecast") })).first()).toBeVisible();
  });

  test("sign in on the page: the lead gets the agent list, with one bearer call and no cookie", async ({ page, consoleApi }) => {
    await page.goto("/console/");
    await emailField(page).fill(LEAD.email);
    await passwordField(page).fill(LEAD.password);
    await button(page, "auth.action.signIn").click();
    await expect(heading(page, "console.title")).toBeVisible();
    await expect(page.getByText("Isobel")).toBeVisible();
    expect(consoleApi.calls.map((x) => `${x.method} ${x.path}`)).toEqual(["GET /api/agents"]);
    expectBearerOnly(consoleApi);
  });

  test("AC-A8: a signed-in user gets 403 and sees only the denied screen", async ({ page, supabase, consoleApi }) => {
    consoleApi.behave.gate = "not_super_admin";
    await gotoConsoleAs(page, supabase, ANA);
    await expect(heading(page, "auth.denied.title")).toBeFocused();
    await expect(page.getByText(c("auth.denied.body", { email: ANA.email }))).toBeVisible();
    await expect(page.getByText(/Isobel|Ellis|Tess/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: c("auth.action.signOut"), exact: true })).toBeVisible();
    expect(consoleApi.calls).toHaveLength(1);
    expectBearerOnly(consoleApi);
  });

  test("a 401 from /api ends the local session and shows the expired panel (the person signs in again)", async ({ page, supabase, consoleApi }) => {
    consoleApi.behave.gate = "invalid_token";
    await gotoConsoleAs(page, supabase, LEAD);
    await expect(heading(page, "auth.expired.title")).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).toBeNull();
    await expect(page.getByText("Isobel")).toHaveCount(0);
  });

  test("the Functions are unreachable: only the unavailable screen, nothing from the console (AC-A7)", async ({ page, supabase, consoleApi }) => {
    consoleApi.behave.gate = "down";
    await gotoConsoleAs(page, supabase, LEAD);
    await expect(heading(page, "auth.unavailable.title")).toBeVisible();
    await expect(page.getByText("Isobel")).toHaveCount(0);
  });

  test("AC-A9: a refused refresh token ends the session; a network failure alone keeps the person signed in", async ({ page, supabase, consoleApi }) => {
    // An access token that has already expired, so the page must refresh it on load. (supabase-js 2.120 keeps a session whose token is
    // still inside its real lifetime after a refused proactive refresh; the session ends at the next refresh once the token expires.)
    supabase.behave.refresh = "refresh_token_not_found";
    await supabase.signedIn(LEAD, { lifetimeS: -5 });
    await page.goto("/console/");
    await expect(heading(page, "auth.expired.title")).toBeVisible();
    expect(consoleApi.approveCalls()).toEqual([]); // nothing is retried for the person
    expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).toBeNull();
  });

  test("AC-A9: only the network failed, so the session stays", async ({ page, supabase }) => {
    supabase.behave.refresh = "network";
    await supabase.signedIn(LEAD, { lifetimeS: 30 });
    await page.goto("/console/");
    await expect(page.getByRole("heading", { name: c("auth.expired.title") })).toHaveCount(0);
    expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).not.toBeNull();
  });
});

// ---- the agent list ----
test.describe("console: agents", () => {
  test("each agent shows its name, model, personality, skills and knowledge files; the list is the server's, not a hard-coded one", async ({ page, supabase }) => {
    await gotoConsoleAs(page, supabase, LEAD);
    for (const persona of ["Isobel", "Ellis", "Tess"]) await expect(page.getByText(persona).first()).toBeVisible();
    const isobel = page.getByRole("listitem").filter({ hasText: "Isobel" }).first();
    await expect(isobel).toContainText(/sonnet|claude-sonnet-5-5/i);
    await expect(isobel).toContainText("Careful with units");
    await expect(isobel).toContainText("open-meteo-apis");
    await expect(isobel).toContainText("Forecast API");
    await expect(page.getByText(c("agents.count.other", { count: "3" }))).toBeVisible();
  });

  test("the agent list is rendered as text: markup in a field never becomes an element (SEC)", async ({ page, supabase, consoleApi }) => {
    // The mock list is constant; this test replaces the route answer for one call with hostile text.
    await page.route("**/api/agents", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify([{ id: "x", name: "x", persona: "<img src=x onerror=window.__pwned=1>", description: "<script>window.__pwned=2</script>", model: "sonnet", modelId: "claude-sonnet-5-5", effort: null, personality: "<b>bold</b>", skills: [], knowledge: [] }]) }));
    await gotoConsoleAs(page, supabase, LEAD);
    await expect(page.getByText("<img src=x", { exact: false }).first()).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    await expect(page.locator("img[src='x'], main b")).toHaveCount(0);
    void consoleApi;
  });
});

// ---- chat ----
test.describe("console: chat", () => {
  test("a message streams in: the request is exactly {agentId, conversationId, text}, the reply is shown, the next message continues the conversation", async ({ page, supabase, consoleApi }) => {
    await gotoConsoleAs(page, supabase, LEAD);
    await openAgent(page, "Isobel");
    await composer(page).fill("What does the gust cap do?");
    await page.getByRole("button", { name: c("chat.send"), exact: true }).click();
    await expect(page.getByText("Hello from the agent. Ask me to start a change job.")).toBeVisible();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0); // finished
    const first = consoleApi.calls.find((x) => x.path === "/api/chat")!;
    expect(first.body).toEqual({ agentId: "open-meteo-integration-expert", conversationId: null, text: "What does the gust cap do?" });
    await composer(page).fill("And the surf cap?");
    await page.getByRole("button", { name: c("chat.send"), exact: true }).click();
    await expect.poll(() => consoleApi.calls.filter((x) => x.path === "/api/chat").length).toBe(2);
    expect(consoleApi.calls.filter((x) => x.path === "/api/chat")[1]!.body).toEqual({ agentId: "open-meteo-integration-expert", conversationId: "conv-1", text: "And the surf cap?" });
    expectBearerOnly(consoleApi);
  });

  test("model output with markup renders as text, never as elements (the SEC rule for model output)", async ({ page, supabase, consoleApi }) => {
    consoleApi.behave.chatReply = ['<img src=x onerror="window.__pwned=1">', "<script>window.__pwned=2</script>", " **not bold** [x](javascript:alert(1))"];
    await gotoConsoleAs(page, supabase, LEAD);
    await openAgent(page, "Isobel");
    await composer(page).fill("hi");
    await page.getByRole("button", { name: c("chat.send"), exact: true }).click();
    await expect(page.getByText("<img src=x onerror", { exact: false })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    await expect(page.locator("img[src='x'], main script, main strong, main a[href^='javascript:']")).toHaveCount(0);
  });

  for (const code of ["agent_busy", "agent_failed"] as const) {
    test(`an in-stream ${code} shows Wren's message, not the code`, async ({ page, supabase, consoleApi }) => {
      consoleApi.behave.chat = code;
      await gotoConsoleAs(page, supabase, LEAD);
      await openAgent(page, "Isobel");
      await composer(page).fill("hi");
      await page.getByRole("button", { name: c("chat.send"), exact: true }).click();
      await expect(page.getByText(c(`console.stream.${code}`))).toBeVisible();
      expect(await alertText(page)).not.toMatch(RAW_CODE);
    });
  }

  test("a refusal before the stream (rate limited) shows its message and keeps the typed text", async ({ page, supabase, consoleApi }) => {
    consoleApi.behave.chat = "rate_limited";
    await gotoConsoleAs(page, supabase, LEAD);
    await openAgent(page, "Isobel");
    await composer(page).fill("keep this text");
    await page.getByRole("button", { name: c("chat.send"), exact: true }).click();
    await expect(page.getByText(c("console.error.rate_limited"))).toBeVisible();
    await expect(composer(page)).toHaveValue("keep this text");
  });
});

// ---- jobs, proposals, Approve ----
test.describe("console: a change job, the review, and Approve", () => {
  test("propose, read the diff, approve: one request with the shown diffHash, then the commit link and Live", async ({ page, supabase, consoleApi }) => {
    await reachProposal(page, consoleApi, supabase);
    const p = consoleApi.proposal();
    expect(consoleApi.calls.find((x) => x.path === "/api/jobs")!.body).toEqual({ agentId: "open-meteo-integration-expert", instruction: "Make the sand colour a bit warmer." });
    // the review: summary, both files with their action, the diff as text with + and - (colour is never the only signal), and "none" for sensitive paths
    await expect(page.getByText(p.summary)).toBeVisible();
    await expect(page.getByText("src/ui/tokens.css").first()).toBeVisible();
    await expect(page.getByText("docs/design/visual/notes.md").first()).toBeVisible();
    await expect(page.getByText("--sand: #f4e3b2").first()).toBeVisible(); // the old line
    await expect(page.getByText("--sand: #f2dfa8").first()).toBeVisible(); // the new line
    await expect(page.getByText(c("proposal.sensitive.none"))).toBeVisible();
    await expect(page.getByText(/^\s*[+−-]\s/).first()).toBeVisible();
    await openConfirm(page);
    // the confirmation names the files before anything is sent (SEC-12), and nothing has been sent yet
    await expect(page.getByRole("dialog")).toContainText("src/ui/tokens.css");
    expect(consoleApi.approveCalls()).toHaveLength(0);
    await confirmApprove(page).click();
    await expect(heading(page, "commit.title")).toBeVisible();
    expect(consoleApi.approveCalls()).toHaveLength(1);
    expect(consoleApi.approveCalls()[0]!.body).toEqual({ diffHash: p.diffHash }); // SEC-20 / AUTH-APR-18: the hash the screen showed
    const link = page.getByRole("link", { name: /View commit .* on GitHub/ });
    expect(await link.getAttribute("href")).toBe(`${REPO_URL}/commit/${COMMIT_SHA}`);
    expect(await link.getAttribute("rel")).toMatch(/noopener/);
    await expect(page.getByText(c("commit.live"))).toBeVisible({ timeout: 40_000 }); // /version.json now answers the commit
    expectBearerOnly(consoleApi);
  });

  test("the console wrote nothing to web storage except Supabase's own key, and set no cookie (SEC-15)", async ({ page, context, supabase, consoleApi }) => {
    await reachProposal(page, consoleApi, supabase);
    await openConfirm(page);
    await confirmApprove(page).click();
    await expect(heading(page, "commit.title")).toBeVisible();
    const stored = await page.evaluate(async () => ({
      local: Object.keys(localStorage), session: Object.keys(sessionStorage),
      idb: ((await indexedDB.databases?.()) ?? []).map((d) => d.name),
    }));
    for (const k of stored.local) expect(k.startsWith(`sb-${SUPABASE_REF}-`), `localStorage key ${k}`).toBe(true);
    expect(stored.session).toEqual([]);
    expect(stored.idb).toEqual([]);
    expect(await context.cookies()).toEqual([]);
  });

  test("a change flagged for a closer look says so, and the confirmation names the flag (SEC-12)", async ({ page, supabase, consoleApi }) => {
    consoleApi.behave.proposal = "redFlag";
    await reachProposal(page, consoleApi, supabase);
    await expect(page.getByText(c("proposal.flags.title"))).toBeVisible();
    await expect(page.getByText(c("flag.storage")).first()).toBeVisible();
    await expect(page.getByText(c("proposal.sensitive.none"))).toHaveCount(0);
    await openConfirm(page);
    await expect(page.getByRole("dialog")).toContainText(c("flag.storage"));
  });

  test("Reject sends one request, says nothing was committed, and offers no Approve afterwards", async ({ page, supabase, consoleApi }) => {
    await reachProposal(page, consoleApi, supabase);
    await page.getByRole("button", { name: c("proposal.reject"), exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: /^reject/i }).click();
    await expect(page.getByText(c("proposal.reject.done"))).toBeVisible();
    expect(consoleApi.calls.filter((x) => /\/reject$/.test(x.path))).toHaveLength(1);
    expect(consoleApi.approveCalls()).toHaveLength(0);
    await expect(page.getByRole("button", { name: c("proposal.approve"), exact: true })).toHaveCount(0);
  });

  test("job states: paused offers Continue, failed says nothing changed", async ({ page, supabase, consoleApi }) => {
    consoleApi.behave.jobScript = ["needs_continue"];
    await gotoConsoleAs(page, supabase, LEAD);
    await openAgent(page, "Isobel");
    await page.getByRole("button", { name: c("job.start"), exact: true }).click();
    await page.getByLabel(c("job.instruction.label")).fill("x");
    await page.getByRole("button", { name: c("job.submit"), exact: true }).click();
    await expect(page.getByRole("button", { name: c("job.continue") })).toBeVisible();
    await expect(page.getByText(c("job.paused.body"))).toBeVisible();
  });

  test("a job that fails says nothing was changed and offers no proposal", async ({ page, supabase, consoleApi }) => {
    consoleApi.behave.jobScript = ["failed"];
    await gotoConsoleAs(page, supabase, LEAD);
    await openAgent(page, "Isobel");
    await page.getByRole("button", { name: c("job.start"), exact: true }).click();
    await page.getByLabel(c("job.instruction.label")).fill("x");
    await page.getByRole("button", { name: c("job.submit"), exact: true }).click();
    await expect(page.getByText(c("job.error.agent_failed"))).toBeVisible();
    await expect(page.getByRole("button", { name: c("job.review") })).toHaveCount(0);
  });
});

test.describe("console: reauth_required and commits_disabled", () => {
  test("reauth_required: the confirm-it's-you dialog opens, nothing is retried for the person, the same proposal and hash go again after sign-in", async ({ page, supabase, consoleApi }) => {
    consoleApi.behave.approve = ["reauth_required", "ok"];
    await reachProposal(page, consoleApi, supabase, { amrAgeS: 700 }); // a sign-in older than 600 s
    const hash = consoleApi.proposal().diffHash;
    await openConfirm(page);
    await confirmApprove(page).click();
    await expect(page.getByRole("dialog").getByRole("heading", { name: c("auth.reauth.title") })).toBeVisible();
    await expect(page.getByText(c("auth.reauth.body"))).toBeVisible();
    expect(consoleApi.approveCalls()).toHaveLength(1);
    // sign in again inside the dialog (the mock's password grant)
    await emailField(page).fill(LEAD.email);
    await passwordField(page).fill(LEAD.password);
    await page.getByRole("dialog").getByRole("button", { name: c("auth.action.signIn"), exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText(c("proposal.approve.confirm.title")); // the confirmation opens as before
    expect(consoleApi.approveCalls()).toHaveLength(1); // Approve is NOT sent for the person (auth-flows 4.7)
    await confirmApprove(page).click();
    await expect(heading(page, "commit.title")).toBeVisible();
    expect(consoleApi.approveCalls().map((x) => x.body)).toEqual([{ diffHash: hash }, { diffHash: hash }]);
  });

  test("commits_disabled: the message and its hint show, nothing is committed, no commit link, the proposal stays", async ({ page, supabase, consoleApi }) => {
    consoleApi.behave.approve = ["commits_disabled"];
    await reachProposal(page, consoleApi, supabase);
    await openConfirm(page);
    await confirmApprove(page).click();
    await expect(page.getByText(c("console.error.commits_disabled"))).toBeVisible();
    await expect(page.getByText(c("console.error.commits_disabled.hint"))).toBeVisible();
    await expect(page.getByRole("link", { name: /View commit/ })).toHaveCount(0);
    expect(consoleApi.approveCalls()).toHaveLength(1);
    expect(await alertText(page)).not.toMatch(RAW_CODE);
  });
});

// ---- the credit budget (D-004: a production deploy costs 15 of 300 monthly credits) ----
test.describe("console: the credit budget behind Approve", () => {
  test("credits are low: Approve stays off until the person ticks that they know, then exactly one request goes", async ({ page, supabase, consoleApi }) => {
    consoleApi.behave.budget = "confirm";
    await reachProposal(page, consoleApi, supabase);
    await expect(page.getByText(c("proposal.credits.low", { left: "45" }))).toBeVisible(); // on the review screen too
    await openConfirm(page);
    const dialog = page.getByRole("dialog");
    const box = dialog.getByRole("checkbox", { name: c("proposal.approve.confirm.lowCredits") });
    await expect(box).not.toBeChecked();
    await confirmApprove(page).click({ force: true }); // a click on a disabled-looking button must do nothing
    expect(consoleApi.approveCalls(), "nothing is sent before the box is ticked").toHaveLength(0);
    await box.check();
    await confirmApprove(page).click();
    await expect(heading(page, "commit.title")).toBeVisible();
    expect(consoleApi.approveCalls()).toHaveLength(1);
  });

  test("enough credits: no extra tick is asked for", async ({ page, supabase, consoleApi }) => {
    await reachProposal(page, consoleApi, supabase);
    await openConfirm(page);
    await expect(page.getByRole("dialog").getByRole("checkbox")).toHaveCount(0);
    await expect(page.getByRole("dialog").getByText(c("proposal.deploy.credits"))).toBeVisible();
  });

  test("no recent number saved: the screen says the estimate is unavailable and links to the credit page", async ({ page, supabase, consoleApi }) => {
    consoleApi.behave.budget = "unknown";
    await reachProposal(page, consoleApi, supabase);
    await openConfirm(page);
    await expect(page.getByRole("dialog").getByText(c("proposal.credits.unknown"))).toBeVisible();
    await expect(page.getByRole("dialog").getByRole("link", { name: c("budget.link") })).toBeVisible();
  });

  test("the credit page: shows the estimate, refuses a number out of range without a request, saves a good one once", async ({ page, supabase, consoleApi }) => {
    await gotoConsoleAs(page, supabase, LEAD);
    await page.getByRole("link", { name: c("budget.link") }).or(page.getByRole("button", { name: c("budget.link") })).first().click();
    await expect(heading(page, "budget.title")).toBeVisible();
    await expect(page.getByText(c("budget.estimate", { left: "240" }))).toBeVisible();
    const field = page.getByLabel(c("budget.field.label"));
    for (const bad of ["301", "-1", "12.5", "abc", ""]) {
      await field.fill(bad);
      await page.getByRole("button", { name: c("budget.action.save"), exact: true }).click();
      await expect(page.getByRole("alert").filter({ hasText: c("budget.error.range") })).toBeVisible();
      await expect(field).toHaveAttribute("aria-invalid", "true");
    }
    expect(consoleApi.calls.filter((x) => x.method === "POST" && x.path === "/api/budget"), "a bad number never reaches the server").toEqual([]);
    await field.fill("60");
    await page.getByRole("button", { name: c("budget.action.save"), exact: true }).click();
    await expect(page.getByText(c("budget.saved"))).toBeVisible();
    expect(consoleApi.calls.filter((x) => x.method === "POST" && x.path === "/api/budget").map((x) => x.body)).toEqual([{ creditsUsed: 60 }]);
    expectBearerOnly(consoleApi);
  });

  test("a refusal from /api/budget reaches Wren's words, not the code", async ({ page, supabase, consoleApi }) => {
    consoleApi.behave.budget = "rate_limited";
    await gotoConsoleAs(page, supabase, LEAD);
    await page.goto("/console/#/credits");
    await expect(page.getByText(c("console.error.rate_limited")).first()).toBeVisible();
    expect(await alertText(page)).not.toMatch(RAW_CODE);
  });
});

// ---- every code in the contract ----
// Table-driven from API_ERROR_STATUS itself: a code added to src/types/console.ts adds a test here, and the deck must have its copy.
const SHOWN_AS: Partial<Record<ApiErrorCode, (page: Page) => Promise<void>>> = {
  reauth_required: async (page) => { await expect(page.getByRole("dialog").getByRole("heading", { name: c("auth.reauth.title") })).toBeVisible(); },
  mfa_required: async (page) => { await expect(page.getByRole("dialog").getByRole("heading", { name: c("auth.mfa.title") })).toBeVisible(); },
  not_super_admin: async (page) => { await expect(page.getByRole("heading", { name: c("auth.denied.title") })).toBeVisible(); },
  invalid_token: async (page) => { await expect(page.getByRole("heading", { name: c("auth.expired.title") })).toBeVisible(); },
  no_token: async (page) => { await expect(page.getByText(c("console.error.no_token")).or(page.getByRole("heading", { name: c("auth.signIn.title") })).first()).toBeVisible(); },
};

test.describe("console: every error code from the contract reaches Wren's words, never the code", () => {
  for (const code of Object.keys(API_ERROR_STATUS) as ApiErrorCode[]) {
    test(`Approve answers ${code} (${API_ERROR_STATUS[code]})`, async ({ page, supabase, consoleApi }) => {
      await reachProposal(page, consoleApi, supabase);
      consoleApi.behave.approve = [code];
      await openConfirm(page);
      await confirmApprove(page).click();
      await (SHOWN_AS[code] ?? (async (p: Page) => { await expect(p.getByText(c(`console.error.${code}`)).first()).toBeVisible(); }))(page);
      expect(consoleApi.approveCalls(), "an Approve is never retried automatically").toHaveLength(1);
      await expect(page.getByRole("link", { name: /View commit/ })).toHaveCount(0);
      expect(await alertText(page)).not.toMatch(RAW_CODE);
      expect(await page.getByRole("main").innerText()).not.toContain(code);
    });
  }
});
