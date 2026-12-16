// /resources/: every link the project relies on, grouped (pages.en.json `_structure.resources`). External links open in a new tab.
import { h, icon } from "../dom.ts";
import { externalLink, internalLink } from "../links.ts";
import { lp, structure, tp } from "./copy.ts";
import { mountFrame, section } from "./frame.ts";

const groupId = (g: string): string => `res-${g}`;

function row(item: string): HTMLElement {
  const title = tp(`res.${item}.title`);
  const url = lp(`res.${item}.url`);
  const note = h("span", { class: "link-row__text" }, tp(`res.${item}.note`));
  if (url.startsWith("/")) {
    const a = internalLink("", url, { class: "link-row" });
    a.append(h("span", {}, h("span", { class: "link-row__title" }, title), note), icon("chevron-right"));
    return h("li", {}, a);
  }
  const host = new URL(url).hostname;
  const a = externalLink(title, url, {
    class: "link-row",
    icon: true,
    exactName: true, // the name is the visible text (title, note, host); "opens in a new tab" is its description (WCAG 2.5.3)
    children: [h("span", {}, h("span", { class: "link-row__title" }, title), note, h("span", { class: "link-row__host" }, host))],
  });
  return h("li", {}, a);
}

const frame = mountFrame({
  current: "resources",
  titleKey: "page.resources.title",
  introKey: "page.resources.intro",
  toc: structure.resources.map((g) => ({ id: groupId(g.group), label: tp(`res.group.${g.group}.title`) })),
  numbered: true,
});

for (const g of structure.resources) {
  frame.body.append(section(groupId(g.group), tp(`res.group.${g.group}.title`), h("ul", { class: "link-list" }, ...g.items.map(row))));
}
