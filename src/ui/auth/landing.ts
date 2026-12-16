// /auth/callback (the return from Google) and /auth/confirm (every email link). Full pages with a brand-only header
// (docs/design/visual/auth.md section 8, docs/design/ux/auth-flows.md 4.3, 4.4, 4.5, 4.9). Only /auth/callback exchanges a code;
// /auth/confirm only verifies, after a tap on Continue. Pip holds the update prompt on /auth/* so a reload never spends a single-use code.
import type { AuthErrorKind } from "../../auth/errors.ts";
import { t, ta } from "../copy.ts";
import { h } from "../dom.ts";
import { mountShell } from "../shell.ts";
import { alertRegion, backToForecastLink, describeError } from "./parts.ts";
import { loadAuth, mountAuthView } from "./view.ts";

const shell = mountShell({ nav: false, sunlight: false, title: ta("auth.signIn.title") });
const card = h("div", { class: "card auth-card stack" });
shell.main.append(card);

const setTitle = (key: string): void => shell.setTitle(ta(key));

function heading(key: string): HTMLElement {
  setTitle(key);
  const el = h("h1", { tabindex: "-1" }, ta(key));
  return el;
}
const focusAfter = (el: HTMLElement): void => { el.focus(); };
const block = (label: string, primary: boolean, onClick: () => void): HTMLButtonElement => {
  const b = h("button", { class: primary ? "btn btn--primary btn--block" : "btn btn--block", type: "button" }, label);
  b.addEventListener("click", onClick);
  return b;
};
const back = (): HTMLAnchorElement => backToForecastLink(true);

function signInInline(notice?: "google_cancelled" | "google_failed"): void {
  card.replaceChildren();
  mountAuthView({ host: card, placement: "page", ...(notice ? { notice } : {}), next: "/", onSignedIn: () => location.assign("/") });
}
function forgotInline(): void {
  // "Get a new link": the reset request, which ends in the check-your-email screen
  card.replaceChildren();
  const view = mountAuthView({ host: card, placement: "page", next: "/", onSignedIn: () => location.assign("/") });
  card.querySelector<HTMLButtonElement>(".link-action")?.click(); // Forgot password? is the first link-action of the sign-in view
  view.focusHeading();
}

function expiredCard(): void {
  const h1 = heading("auth.link.expired.title");
  card.replaceChildren(h1, h("p", {}, ta("auth.link.expired.body")),
    block(ta("auth.action.getNewLink"), true, forgotInline), block(ta("auth.action.backToSignIn"), false, () => signInInline()), back());
  focusAfter(h1);
}
function otherBrowserCard(): void {
  const h1 = heading("auth.link.otherBrowser.title");
  card.replaceChildren(h1, h("p", {}, ta("auth.link.otherBrowser.body")), block(ta("auth.action.signIn"), true, () => signInInline()), back());
  focusAfter(h1);
}
function unavailableCard(kind: AuthErrorKind): void {
  const d = describeError(kind);
  const h1 = heading("auth.unavailable.title");
  const alert = alertRegion();
  if (kind === "offline") alert.show({ variant: d.variant, icon: d.icon, text: d.text });
  card.replaceChildren(h1, kind === "offline" ? alert.el : h("p", {}, ta("auth.unavailable.body")),
    block(t("action.tryAgain"), false, () => location.reload()), back());
  focusAfter(h1);
}
function loadingCard(key: string): void {
  setTitle(key);
  card.replaceChildren(
    h("div", { class: "stack", "aria-hidden": "true" }, h("div", { class: "skeleton skeleton--line w-60" }), h("div", { class: "skeleton skeleton--line w-40" }), h("div", { class: "skeleton skeleton--line w-50" })),
    h("p", { class: "auth-status", role: "status" }, ta(key)),
  );
}

async function callback(): Promise<void> {
  // /auth/callback is the Google return only. An email link (token_hash) belongs on /auth/confirm: it is unusable here, and it is
  // dropped from the address bar without being read.
  if (new URLSearchParams(location.search).has("token_hash")) {
    history.replaceState(null, "", location.pathname);
    return expiredCard();
  }
  loadingCard("auth.callback.loading");
  const auth = await loadAuth();
  const r = await auth.completeOAuthCallback(); // strips ?code, ?error and ?next from the address bar first
  if (r.ok) { location.replace(r.next); return; }
  switch (r.error) {
    case "other_browser": return otherBrowserCard();
    case "provider_cancelled": return signInInline("google_cancelled");
    case "provider_failed": return signInInline("google_failed");
    case "signup_disabled": { card.replaceChildren(); mountAuthView({ host: card, placement: "page", start: "signup", onSignedIn: () => location.assign("/") }); return; }
    case "invalid_link": return expiredCard();
    case "expired_or_invalid": return otherBrowserCard();
    case "offline":
    case "unavailable":
    case "not_configured": return unavailableCard(r.error);
    default: return signInInline("google_failed");
  }
}

async function confirm(): Promise<void> {
  const auth = await loadAuth();
  const link = auth.readConfirmLink(); // strips ?token_hash and ?type at once; nothing is verified before the tap
  if (link === null) return expiredCard();
  const titleKey = link.type === "recovery" ? "auth.forgot.title" : "auth.confirm.title";
  const h1 = heading(titleKey);
  const go = block(ta("auth.action.continue"), true, () => {
    if (go.getAttribute("aria-disabled") === "true") return;
    go.setAttribute("aria-disabled", "true");
    go.textContent = ta("auth.status.sending");
    status.textContent = ta("auth.status.sending");
    void (link.type === "recovery" ? auth.verifyRecoveryLink(link) : auth.confirmSignUpLink(link)).then((r) => {
      if (r.ok) {
        if (link.type === "recovery") {
          card.replaceChildren();
          mountAuthView({ host: card, placement: "page", start: "newpw-link", next: "/", onSignedIn: () => location.assign("/") });
          return;
        }
        const done = heading("auth.confirmed.title");
        card.replaceChildren(done, h("p", {}, ta("auth.confirmed.linkBody")), block(ta("auth.action.signIn"), true, () => signInInline()), back());
        focusAfter(done);
        return;
      }
      if (r.error === "expired_or_invalid" || r.error === "invalid_link") return expiredCard();
      if (r.error === "offline" || r.error === "unavailable" || r.error === "not_configured") return unavailableCard(r.error);
      go.removeAttribute("aria-disabled");
      go.textContent = ta("auth.action.continue");
      status.textContent = ta("auth.error.unknown");
    });
  });
  const status = h("p", { class: "auth-status", role: "status" });
  card.replaceChildren(h1, h("p", {}, ta("auth.confirm.body")), go, back(), status);
  focusAfter(h1);
}

if (location.pathname.replace(/\/+$/, "") === "/auth/callback") void callback();
else void confirm();
