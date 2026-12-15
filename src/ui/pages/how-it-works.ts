// /how-it-works/: the score, the data, the agents and privacy, in the order of pages.en.json `_structure.how`.
import { t } from "../copy.ts";
import { h, withCode } from "../dom.ts";
import { externalLink } from "../links.ts";
import { lp, structure, tp, type Block } from "./copy.ts";
import { mountFrame, section } from "./frame.ts";

const sectionId = (id: string): string => `how-${id}`;

function block(id: string, b: Block): Node {
  if (typeof b === "string") return h("p", {}, ...withCode(tp(`how.${id}.${b}`)));
  return h("ul", {}, ...b.map((k) => h("li", {}, ...withCode(tp(`how.${id}.${k}`)))));
}

const frame = mountFrame({
  current: "how-it-works",
  titleKey: "page.howItWorks.title",
  introKey: "page.howItWorks.intro",
  toc: structure.how.map((s) => ({ id: sectionId(s.id), label: tp(`how.${s.id}.title`) })),
  numbered: true,
});

for (const s of structure.how) {
  const nodes = s.blocks.map((b) => block(s.id, b));
  if (s.id === "rip") {
    // The exact link text (D-002) sits right after the sentence that promises it.
    nodes.splice(2, 0, h("p", {}, externalLink(t("link.rip"), lp("res.nwsSurfZone.url"), { icon: true, exactName: true })));
  }
  frame.body.append(section(sectionId(s.id), tp(`how.${s.id}.title`), ...nodes));
}
