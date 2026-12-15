// The frame all three info pages share (docs/design/ux/info-pages.md section 1): back link, one h1, intro, "On this page", the sections,
// then Back to top and Back to the forecast. Every string is set with textContent; section links move focus to the section heading.
import { t } from "../copy.ts";
import { h } from "../dom.ts";
import { internalLink } from "../links.ts";
import { openAccount } from "../open-account.ts";
import { mountShell, type NavId, type Shell } from "../shell.ts";
import { tp } from "./copy.ts";
import "./pages.css";

export interface TocEntry { readonly id: string; readonly label: string }
export interface Frame {
  readonly shell: Shell;
  /** Append the page's sections here (inside .prose). */
  readonly body: HTMLElement;
  /** Append anything that belongs between the intro and the contents list (a warning, for instance). */
  readonly beforeToc: HTMLElement;
}

/** A section: <section id aria-labelledby> with an h2 that can take focus. */
export function section(id: string, title: string, ...children: (Node | null)[]): HTMLElement {
  const headingId = `${id}-h`;
  return h("section", { id, "aria-labelledby": headingId }, h("h2", { id: headingId, tabindex: "-1" }, title), ...children);
}

export function mountFrame(opts: { current: NavId; titleKey: string; introKey: string; toc: readonly TocEntry[]; numbered?: boolean }): Frame {
  const title = tp(opts.titleKey);
  const shell = mountShell({ current: opts.current, title, onAccount: openAccount });
  const list = h(opts.numbered ? "ol" : "ul", { class: "toc__list" }, ...opts.toc.map((e) => h("li", {}, h("a", { href: `#${e.id}`, "data-section": e.id }, e.label))));
  const beforeToc = h("div", { class: "stack" });
  const body = h("div", { class: "prose" });
  shell.main.append(
    h("p", { class: "page-back" }, internalLink(t("nav.backToForecast"), "/")),
    h("h1", { tabindex: "-1" }, title),
    h("p", { class: "lead" }, tp(opts.introKey)),
    beforeToc,
    h("nav", { class: "card toc", "aria-labelledby": "toc-title" }, h("h2", { class: "text-headline", id: "toc-title" }, tp("page.toc")), list),
    body,
    h("p", { class: "page-end cluster" }, h("a", { href: "#main", "data-top": "" }, tp("page.backToTop")), internalLink(t("nav.backToForecast"), "/")),
  );

  const focusSection = (id: string): void => {
    const heading = document.getElementById(`${id}-h`);
    if (!heading) return;
    heading.scrollIntoView({ block: "start" });
    heading.focus({ preventScroll: true });
  };
  shell.main.addEventListener("click", (e) => {
    const target = e.target instanceof Element ? e.target.closest("a") : null;
    if (!target) return;
    const id = target.getAttribute("data-section");
    if (id) {
      e.preventDefault();
      history.replaceState(null, "", `#${id}`);
      focusSection(id);
    } else if (target.hasAttribute("data-top")) {
      e.preventDefault();
      window.scrollTo({ top: 0 });
      shell.main.focus({ preventScroll: true });
    }
  });
  const fromHash = decodeURIComponent(location.hash.slice(1));
  if (fromHash) requestAnimationFrame(() => focusSection(fromHash));
  return { shell, body, beforeToc };
}
