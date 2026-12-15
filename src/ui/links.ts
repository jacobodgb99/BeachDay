// External links: new tab, rel="noopener noreferrer", and an accessible name that says so (link.external.a11y; the visible text stays first, WCAG 2.5.3).
import { t } from "./copy.ts";
import { h, icon, type Attrs, type Child } from "./dom.ts";

export function isExternal(href: string): boolean {
  return /^https:\/\//i.test(href);
}

export function externalLink(label: string, href: string, opts: { class?: string; icon?: boolean; attrs?: Attrs; children?: Child[] } = {}): HTMLAnchorElement {
  const a = h(
    "a",
    { href, target: "_blank", rel: "noopener noreferrer", "aria-label": t("link.external.a11y", { label }), class: opts.class, ...(opts.attrs ?? {}) },
    ...(opts.children ?? [label]),
    opts.icon ? icon("external", "icon--sm") : null,
  );
  return a;
}

export function internalLink(label: string, href: string, opts: { class?: string; current?: boolean } = {}): HTMLAnchorElement {
  return h("a", { href, class: opts.class, "aria-current": opts.current ? "page" : null }, label);
}
