// The Agent Console page (/console/). States, drawn before coded:
//
//   checking ──(auth not configured / load failed)──────────────► unavailable
//      │
//      ├─(no session; a refused refresh during load → expired)───► signed-out | expired ──(sign in)──► checking
//      │
//      └─(session) GET /api/agents ─┬─ 200 ─────────────────────► console (hash routes: #/, #/agents/<id>, #/jobs/<id>,
//                                   │                                        #/proposals/<id>, #/credits)
//                                   ├─ 401 (signs out locally) ──► expired
//                                   ├─ 403 not_super_admin ──────► denied
//                                   ├─ 503, network, offline ────► unavailable
//                                   ├─ 500 misconfigured ────────► misconfigured
//                                   └─ anything else ────────────► load failed (Try again)
//   console ──(any later 401 or 403 not_super_admin)──► expired | denied
//
// Nothing from the console is drawn until GET /api/agents answers 200 (console-flows §3). The server decides; the page never
// reads a role. Imports stay inside deny-listed paths (review F-01): src/console, src/auth (lazy), src/types/console.ts,
// src/pwa, Remy's sign-in view src/ui/auth/**, and the deny-listed shared modules src/ui/{shell,dom,copy,sheet,links}.ts,
// plus JSON copy and CSS. tests/unit/security/entry-import-graph.test.ts walks this graph.
import type { AgentsResponse, AgentSummary } from "../types/console.ts";
import { holdUpdatePrompt } from "../pwa/register.ts";
import { t } from "../ui/copy.ts";
import { h } from "../ui/dom.ts";
import { createSheet } from "../ui/sheet.ts";
import { createApi, type Api, type Failure } from "./api.ts";
import { ta, tc } from "./copy.ts";
import { loadAuth, mountAuthView, mountShell, type AuthModule, type AuthViewHandle, type Shell } from "./ports.ts";
import { banner, button, type Ctx, type View } from "./ui.ts";
import { agentsView } from "./views/agents.ts";
import { chatView, type ChatView } from "./views/chat.ts";
import { creditsView } from "./views/credits.ts";
import { jobView } from "./views/job.ts";
import { proposalView } from "./views/proposal.ts";

type Phase = "checking" | "signed-out" | "expired" | "denied" | "unavailable" | "console";

const ROUTE = {
  agent: /^#\/agents\/([a-z0-9][a-z0-9-]{0,63})$/,
  job: /^#\/jobs\/([A-Za-z0-9_-]{1,80})$/,
  proposal: /^#\/proposals\/([A-Za-z0-9_-]{1,80})$/,
  credits: /^#\/credits$/,
};
const NEXT = "/console/";

export async function startConsole(): Promise<void> {
  let phase: Phase = "checking";
  let auth: AuthModule | null = null;
  let api: Api | null = null;
  let agents: readonly AgentSummary[] = [];
  let current: View | null = null;
  const chats = new Map<string, ChatView>();
  const holds = new Set<string>();
  let listening: (() => void) | null = null;
  let sawSignedOut = false;
  let signIn: AuthViewHandle | null = null;

  // No onAccount: the Account sheet stays out of the console's module graph (review F-01). Sign out lives on the gate screens.
  const shell: Shell = mountShell({
    current: "agents",
    title: tc("console.title"),
    wide: true,
    sunlight: false,
    // The update prompt warns that a reload clears what is typed: a chat draft, an open job or revise sheet, an Approve in flight.
    hasDraft: () =>
      [...chats.values()].some((c) => c.hasDraft()) ||
      [...document.querySelectorAll<HTMLTextAreaElement>("dialog[open] textarea")].some((t) => t.value.trim() !== "") ||
      holds.has("approve"),
  });
  const root = h("div", { class: "stack" });
  shell.main.append(root);
  const announcer = document.getElementById("announce");

  const announce = (text: string) => {
    if (!announcer) return;
    announcer.textContent = "";
    setTimeout(() => (announcer.textContent = text), 50); // a fresh text node so a repeated message is read again
  };
  const hold = (reason: string, on: boolean) => {
    if (on) holds.add(reason);
    else holds.delete(reason);
    holdUpdatePrompt(holds.size > 0);
  };
  const leaveView = () => {
    current?.dispose?.();
    current = null;
    signIn?.destroy();
    signIn = null;
  };
  const show = (nodes: readonly Node[], focus: HTMLElement | null, title: string) => {
    leaveView();
    root.replaceChildren(...nodes);
    shell.setTitle(title === tc("console.title") ? title : `${title} · ${tc("console.title")}`);
    focus?.focus();
  };
  const card = (...nodes: (Node | null)[]) => h("div", { class: "card auth-card stack" }, ...nodes);
  const backToForecast = () => h("a", { class: "btn btn--block", href: "/" }, ta("auth.action.backToForecast"));

  // ─── Gate screens ────────────────────────────────────────────────────────

  function showChecking(): void {
    phase = "checking";
    show([card(h("div", { class: "skeleton" }), h("div", { class: "skeleton" }), h("p", { role: "status", class: "auth-status" }, ta("auth.status.checking")))], null, tc("console.title"));
  }

  /** Signed out: Remy's sign-in view as the page (its own h1, intro and "Back to the forecast"). Expired: our h1 and the panel,
   *  then the same view in a card under an h2. Either way a successful sign-in goes back through GET /api/agents. */
  function signInCard(expired: boolean): void {
    if (!auth) return showUnavailable();
    const host = h("div", { class: "card auth-card stack", "data-testid": "console-signin" });
    const onSignedIn = () => void openConsole();
    if (expired) {
      const title = h("h1", { tabindex: "-1" }, ta("auth.expired.title"));
      const subhead = h("h2", { class: "card__title" });
      const form = h("div", { class: "stack" });
      host.append(subhead, form);
      show([banner("warn", null, [title, ta("auth.expired.body")], { role: "alert" }), host, backToForecast()], title, ta("auth.expired.title"));
      phase = "expired";
      signIn = mountAuthView({ host: form, placement: "sheet", heading: subhead, intro: "console", next: NEXT, onSignedIn, onBack: () => location.assign("/") });
    } else {
      show([host], null, ta("auth.signIn.title"));
      phase = "signed-out";
      signIn = mountAuthView({ host, placement: "page", intro: "console", next: NEXT, onSignedIn, onBack: () => location.assign("/") });
    }
  }

  async function showDenied(): Promise<void> {
    phase = "denied";
    chats.clear();
    const email = auth ? (await auth.getSessionSummary()).email : null;
    const title = h("h1", { tabindex: "-1" }, ta("auth.denied.title"));
    const signOut = button(ta("auth.action.signOut"), "btn btn--block");
    signOut.addEventListener("click", () => {
      void auth?.signOut("local").then(() => signInCard(false));
    });
    show([card(title, h("p", {}, ta("auth.denied.body", { email: email ?? "" })), backToForecast(), signOut)], title, ta("auth.denied.title"));
  }

  function showUnavailable(): void {
    phase = "unavailable";
    const title = h("h1", { tabindex: "-1" }, ta("auth.unavailable.title"));
    const retry = button(t("action.tryAgain"), "btn btn--primary btn--block");
    retry.addEventListener("click", () => void boot());
    show([card(title, h("p", {}, ta("auth.unavailable.body")), h("p", {}, ta("auth.unavailable.console")), retry, backToForecast())], title, ta("auth.unavailable.title"));
  }

  function showPageError(misconfigured: boolean): void {
    phase = "unavailable";
    const title = h("h1", { tabindex: "-1" }, tc("console.title"));
    const retry = button(t("action.tryAgain"), "btn btn--primary");
    retry.addEventListener("click", () => void openConsole());
    const message = misconfigured
      ? banner("danger", null, [tc("console.error.misconfigured")], { role: "alert", actions: [retry] })
      : banner("danger", tc("agents.loadFailed.title"), [tc("agents.loadFailed.body")], { role: "alert", actions: [retry] });
    show([title, message], title, tc("console.title"));
  }

  async function expire(): Promise<void> {
    if (phase === "expired") return;
    phase = "expired";
    chats.clear();
    // A 401 from /api ends the local session (auth-flows §4.8): sign out on this device, then offer sign-in.
    if (auth) await auth.signOut("local");
    signInCard(true);
  }

  /** Page-level answers to a refused call. True when the page took over. */
  function takeOver(f: Failure): boolean {
    if (f.kind !== "code") return false;
    if (f.code === "no_token" || f.code === "invalid_token") {
      void expire();
      return true;
    }
    if (f.code === "not_super_admin") {
      void showDenied();
      return true;
    }
    return false;
  }

  // ─── Re-auth (Approve and the credit baseline) ───────────────────────────

  /** "Confirm it's you" (auth-flows §4.7): the sheet keeps its own title; the view's headings are an h3 under it. Resolves true
   *  after a fresh password sign-in, false when cancelled. The caller never re-sends Approve: the lead taps it again. */
  function reauth(opener: HTMLElement | null): Promise<boolean> {
    return new Promise((resolve) => {
      if (!auth) return resolve(false);
      let done = false;
      const sheet = createSheet(ta("auth.reauth.title"));
      sheet.dialog.dataset.testid = "console-reauth";
      const subhead = h("h3", { class: "card__title" });
      const form = h("div", { class: "stack" });
      const view = mountAuthView({
        host: form, placement: "sheet", heading: subhead, next: NEXT,
        onSignedIn: () => {
          done = true;
          sheet.close();
        },
      });
      const cancel = button(ta("auth.action.cancel"));
      cancel.addEventListener("click", () => sheet.close());
      sheet.body.append(h("p", {}, ta("auth.reauth.body")), subhead, form, h("div", { class: "cluster" }, cancel));
      sheet.onClose(() => {
        view.destroy();
        resolve(done);
      });
      sheet.open(opener);
    });
  }

  // ─── The console ─────────────────────────────────────────────────────────

  const ctx: Ctx = {
    get api(): Api {
      if (!api) throw new Error("console: api before sign-in");
      return api;
    },
    get auth(): AuthModule {
      if (!auth) throw new Error("console: auth not loaded");
      return auth;
    },
    shell,
    agents: () => agents,
    agent: (id) => agents.find((a) => a.id === id),
    go: (hash) => {
      if (location.hash === hash) route();
      else location.hash = hash;
    },
    takeOver,
    announce,
    hold,
    reauth,
  };

  function route(): void {
    if (phase !== "console") return;
    const hash = location.hash;
    let view: View;
    let m: RegExpMatchArray | null;
    if ((m = hash.match(ROUTE.agent)) && ctx.agent(m[1] ?? "")) {
      const id = m[1] ?? "";
      let chat = chats.get(id);
      if (!chat) {
        chat = chatView(ctx, ctx.agent(id) as AgentSummary);
        chats.set(id, chat);
      }
      view = chat;
    } else if ((m = hash.match(ROUTE.job))) {
      view = jobView(ctx, m[1] ?? "");
    } else if ((m = hash.match(ROUTE.proposal))) {
      view = proposalView(ctx, m[1] ?? "");
    } else if (ROUTE.credits.test(hash)) {
      view = creditsView(ctx);
    } else if (hash === "" || hash === "#" || hash === "#/") {
      view = agentsView(ctx);
    } else {
      const back = h("a", { class: "btn", href: "#/" }, tc("console.back.agents"));
      const title = h("h1", { tabindex: "-1" }, tc("console.title"));
      view = { element: h("div", { class: "stack" }, title, banner("warn", null, [tc("console.error.not_found")], { role: "alert", actions: [back] })), heading: title, title: tc("console.title") };
    }
    show([view.element], view.heading, view.title);
    current = view; // chat views have no dispose: they are kept, with their draft, while the page is open
  }

  async function openConsole(): Promise<void> {
    if (!auth) return showUnavailable();
    showChecking();
    api ??= createApi({ getToken: () => (auth ? auth.getAccessToken() : Promise.resolve(null)) });
    const r = await api.get<AgentsResponse>("/api/agents");
    if (!r.ok) {
      const f = r.failure;
      if (f.kind === "code" && (f.code === "no_token" || f.code === "invalid_token")) return void (await expire());
      if (f.kind === "code" && f.code === "not_super_admin") return void (await showDenied());
      if (f.kind === "code" && f.code === "misconfigured") return showPageError(true);
      if ((f.kind === "code" && f.code === "auth_unavailable") || f.kind === "network" || f.kind === "offline" || f.kind === "timeout") return showUnavailable();
      return showPageError(false);
    }
    agents = Array.isArray(r.data) ? r.data : [];
    phase = "console";
    route();
  }

  async function boot(): Promise<void> {
    showChecking();
    try {
      auth ??= await loadAuth();
    } catch {
      return showUnavailable();
    }
    if (!auth.isConfigured()) return showUnavailable();
    sawSignedOut = false;
    if (!listening) listening = auth.onAuthChange((e) => {
      if (e.event !== "signed_out") return;
      if (phase === "checking") sawSignedOut = true; // a refused refresh while loading: the session was there and ended
      else if (phase === "console") void expire(); // signed out in another tab
    });
    const token = await auth.getAccessToken();
    if (!token) return signInCard(sawSignedOut);
    await openConsole();
  }

  window.addEventListener("hashchange", route);
  await boot();
}
