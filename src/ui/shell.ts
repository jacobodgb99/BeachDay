// Shared page shell: skip link, sticky glass header (brand, site nav, Account), <main>, footer (links, Open-Meteo credit, Sunlight switch)
// and the "new version" prompt. Used by every page Remy owns and by the console and auth landing pages (Otto, Juno's screens).
// Visual spec: docs/design/visual/shell.md. Copy: src/copy/en.json.
//
// API
//   mountShell(options?): Shell         builds the whole <body>; call once from the page's entry script, then fill `shell.main`.
//   interface ShellOptions { current?: NavId; title?: string; wide?: boolean; nav?: boolean; account?: boolean; sunlight?: boolean;
//                            onAccount?: (opener: HTMLButtonElement) => void; hasDraft?: () => boolean; }
//   interface Shell { main: HTMLElement; header: HTMLElement; footer: HTMLElement; setTitle(title): void; }
//   NavId = "how-it-works" | "resources" | "guide" | "agents"   marks aria-current on the header and footer links.
import { initPwa, applyUpdate, onUpdateAvailable } from "../pwa/register.ts";
import { initAppearance, isSunlight, setSunlight } from "./appearance.ts";
import { t, ta } from "./copy.ts";
import { h, icon } from "./dom.ts";
import { externalLink, internalLink } from "./links.ts";
import "./tokens.css";

export type NavId = "how-it-works" | "resources" | "guide" | "agents";

export interface ShellOptions {
  /** The page you are on: marked aria-current="page" in the header and the footer. */
  current?: NavId;
  /** Page title without the app name; the document title becomes "<title> · Beach Day". Omit for just "Beach Day". */
  title?: string;
  /** 64 rem content width (console). */
  wide?: boolean;
  /** false: brand only, no site links (auth landing pages). Default true. */
  nav?: boolean;
  /** false: no Account button (auth landing pages). Default true. */
  account?: boolean;
  /** false: no Sunlight switch and the stored choice is ignored (console, auth). Default true. */
  sunlight?: boolean;
  /** Called by the Account button. Default: opens the Account sheet (lazy-loaded, so the forecast never waits for Supabase). */
  onAccount?: (opener: HTMLButtonElement) => void;
  /** Console: true while a message is being typed, so the update prompt warns that reloading clears it. */
  hasDraft?: () => boolean;
}

export interface Shell {
  readonly main: HTMLElement;
  readonly header: HTMLElement;
  readonly footer: HTMLElement;
  setTitle(title?: string): void;
}

const LINKS: readonly { id: NavId; href: string; label: () => string }[] = [
  { id: "how-it-works", href: "/how-it-works/", label: () => t("footer.howItWorks") },
  { id: "resources", href: "/resources/", label: () => t("footer.resources") },
  { id: "guide", href: "/guide/", label: () => t("footer.guide") },
  { id: "agents", href: "/console/", label: () => t("nav.agents") },
];

function linkList(current: NavId | undefined, listClass?: string): HTMLUListElement {
  return h("ul", { class: listClass }, ...LINKS.map((l) => h("li", {}, internalLink(l.label(), l.href, { current: l.id === current }))));
}

function setDocumentTitle(title?: string): void {
  document.title = title ? `${title} · ${t("app.name")}` : t("app.name");
}

function buildHeader(opts: ShellOptions): HTMLElement {
  const showNav = opts.nav !== false;
  const brand = h(
    "a",
    { class: "brand", href: "/" },
    h("img", { class: "brand__mark", src: "/icons/icon-192.png", alt: "", width: 32, height: 32 }),
    h("span", {}, t("app.name")),
  );
  const inner = h("div", { class: "site-header__inner" }, brand);
  if (showNav) inner.append(h("nav", { class: "site-nav", "aria-label": t("nav.site.a11y") }, linkList(opts.current)));
  inner.append(h("span", { class: "site-header__spacer" }));
  if (opts.account !== false) {
    const button = h("button", { class: "btn btn--quiet btn--icon", type: "button", "aria-label": ta("auth.account.button") }, icon("user"));
    button.addEventListener("click", () => {
      if (opts.onAccount) opts.onAccount(button);
      else void import("./auth/account-sheet.ts").then((m) => m.openAccountSheet(button));
    });
    inner.append(button);
  }
  return h("header", { class: "site-header glass" }, inner);
}

function buildFooter(opts: ShellOptions): HTMLElement {
  const attribution = h(
    "p",
    { class: "attribution" },
    externalLink(t("attribution"), t("attribution.url")),
    " · ",
    externalLink(t("attribution.license"), t("attribution.license.url")),
    " · ",
    t("attribution.note"),
  );
  const row = h("div", { class: "site-footer__row" }, attribution);
  if (opts.sunlight !== false) {
    const button = h("button", { class: "btn", type: "button", "aria-pressed": String(isSunlight()) }, icon("sun"), h("span", {}, t("sunlight.label")));
    const sync = () => {
      button.setAttribute("aria-pressed", String(isSunlight()));
      button.classList.toggle("is-on", isSunlight());
    };
    button.addEventListener("click", () => {
      setSunlight(!isSunlight());
      sync();
    });
    sync();
    row.append(button);
  }
  return h(
    "footer",
    { class: "site-footer" },
    h("div", { class: "container" }, h("nav", { "aria-label": t("footer.nav.a11y") }, linkList(opts.current, "site-footer__nav")), row),
  );
}

/** "A new version is ready" with Reload and Later. In flow (never fixed), so it can't cover a focused control. Never takes focus. */
function mountUpdatePrompt(slot: HTMLElement, hasDraft?: () => boolean): void {
  const LATER = "beachday.updateLater";
  const later = (): boolean => {
    try {
      return sessionStorage.getItem(LATER) === "1";
    } catch {
      return false;
    }
  };
  onUpdateAvailable(() => {
    if (later()) return;
    const body = h("div", { class: "banner__body" }, h("p", { class: "banner__text" }, t("update.message")));
    if (hasDraft?.()) body.append(h("p", { class: "banner__text" }, t("update.draftWarning")));
    const reload = h("button", { class: "btn btn--primary", type: "button" }, t("update.reload"));
    const dismiss = h("button", { class: "btn", type: "button" }, t("update.later"));
    reload.addEventListener("click", () => applyUpdate());
    dismiss.addEventListener("click", () => {
      try {
        sessionStorage.setItem(LATER, "1");
      } catch {
        // ignore
      }
      slot.replaceChildren();
    });
    body.append(h("div", { class: "banner__actions" }, reload, dismiss));
    slot.replaceChildren(h("div", { class: "banner banner--info" }, icon("refresh", "banner__icon"), body));
  });
}

export function mountShell(opts: ShellOptions = {}): Shell {
  if (opts.sunlight !== false) initAppearance();
  setDocumentTitle(opts.title);
  document.body.className = "page";

  const slot = h("div", { class: "update-slot", role: "status" });
  const main = h("main", { id: "main", class: opts.wide ? "container container--wide" : "container", tabindex: "-1" }, slot);
  const header = buildHeader(opts);
  const footer = buildFooter(opts);
  document.body.replaceChildren(h("a", { class: "skip-link", href: "#main" }, t("skip.toContent")), header, main, footer);
  document.body.append(h("div", { class: "sr-only", id: "announce", "aria-live": "polite" }));

  mountUpdatePrompt(slot, opts.hasDraft);
  void initPwa();
  return { main, header, footer, setTitle: setDocumentTitle };
}
