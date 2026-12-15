// The Account sheet (forecast and info pages): signed out shows the sign-in view; signed in shows the email, Sign out and Sign out everywhere.
// Opened only by a tap on Account, so a signed-out visitor never triggers a Supabase request at launch (AC-A1).
// The "Open the Agents page" link is not shown: the browser can't know the role (the server decides), and Agents is in the header and footer.
import { holdUpdatePrompt } from "../../pwa/register.ts";
import { ta } from "../copy.ts";
import { h } from "../dom.ts";
import { createSheet, type Sheet } from "../sheet.ts";
import { alertRegion, describeError, submitButton } from "./parts.ts";
import { loadAuth, mountAuthView, type AuthViewHandle } from "./view.ts";

function announce(text: string): void {
  const el = document.getElementById("announce");
  if (el) el.textContent = text;
}

export function openAccountSheet(opener: HTMLElement): void {
  const sheet = createSheet(ta("auth.account.title"));
  let view: AuthViewHandle | null = null;
  holdUpdatePrompt(true); // a reload would lose a half-typed form or spend a one-time code
  sheet.onClose(() => {
    view?.destroy();
    holdUpdatePrompt(false);
  });
  sheet.body.append(h("p", { class: "auth-status", role: "status" }, ta("auth.status.checking")));
  sheet.open(opener);
  void loadAuth().then(async (auth) => {
    const s = await auth.getSessionSummary();
    if (s.signedIn) showSignedIn(sheet, s.email, (v) => (view = v));
    else showSignedOut(sheet, (v) => (view = v));
  });
}

function showSignedOut(sheet: Sheet, keep: (v: AuthViewHandle) => void): void {
  sheet.title.textContent = ta("auth.signIn.title");
  const host = h("div", { class: "stack" });
  sheet.body.replaceChildren(host);
  keep(mountAuthView({
    host, placement: "sheet", heading: sheet.title,
    onSignedIn: (info) => {
      sheet.close();
      announce(ta("auth.account.signedInAs", { email: info.email ?? "" }));
    },
    onBack: () => sheet.close(),
  }));
}

function showSignedIn(sheet: Sheet, email: string | null, keep: (v: AuthViewHandle | null) => void): void {
  keep(null);
  sheet.title.textContent = ta("auth.account.title");
  const alert = alertRegion();
  const status = h("p", { class: "auth-status", role: "status" });
  const out = submitButton(ta("auth.action.signOut"), { primary: false, type: "button" });
  const everywhere = submitButton(ta("auth.action.signOutEverywhere"), { primary: false, type: "button" });
  const run = async (scope: "local" | "global", button: typeof out): Promise<void> => {
    if (out.isBusy() || everywhere.isBusy()) return;
    alert.clear();
    button.busy(ta("auth.status.signingOut"));
    const auth = await loadAuth();
    const r = await auth.signOut(scope);
    button.busy(null);
    if (!r.ok) {
      const d = describeError(r.error);
      alert.show({ variant: d.variant, icon: d.icon, ...(d.title ? { title: d.title } : {}), text: d.text }); // the person stays signed in
      return;
    }
    showSignedOut(sheet, keep);
    status.textContent = "";
    announce(ta("auth.status.signedOut"));
    sheet.title.focus();
  };
  out.el.addEventListener("click", () => void run("local", out));
  everywhere.el.addEventListener("click", () => void run("global", everywhere));
  sheet.body.replaceChildren(
    h("p", { class: "mb-0" }, ta("auth.account.signedInAs", { email: email ?? "" })),
    alert.el, out.el, everywhere.el,
    h("p", { class: "field__hint mb-0" }, ta("auth.hint.signOutEverywhere")),
    status,
  );
}
