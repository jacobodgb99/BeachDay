// External links: new tab, rel="noopener noreferrer", and an accessible name that says so (link.external.a11y; the visible text stays first, WCAG 2.5.3).
import { t } from "./copy.ts";
import { h, icon, nextId, type Attrs, type Child } from "./dom.ts";

export function isExternal(href: string): boolean {
  return /^https:\/\//i.test(href);
}

/** `exactName`: the accessible name is exactly the visible text (used for the NWS link, D-002); "opens in a new tab" is its description instead. */
export function externalLink(label: string, href: string, opts: { class?: string; icon?: boolean; exactName?: boolean; attrs?: Attrs; children?: Child[] } = {}): HTMLAnchorElement {
  const hint = opts.exactName ? h("span", { hidden: true, id: nextId("ext") }, t("link.external.a11y", { label: "" }).replace(/^[,\s]+/, "")) : null;
  const a = h(
    "a",
    {
      href,
      target: "_blank",
      rel: "noopener noreferrer",
      "aria-label": opts.exactName ? null : t("link.external.a11y", { label }),
      "aria-describedby": hint ? hint.id : null,
      class: opts.class,
      ...(opts.attrs ?? {}),
    },
    ...(opts.children ?? [label]),
    opts.icon ? icon("external", "icon--sm") : null,
    hint,
  );
  return a;
}

export function internalLink(label: string, href: string, opts: { class?: string; current?: boolean } = {}): HTMLAnchorElement {
  return h("a", { href, class: opts.class, "aria-current": opts.current ? "page" : null }, label);
}
