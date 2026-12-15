// /guide/: the setup guide, 15 steps from pages.en.json `_structure.guide`. Code blocks and environment notes are literal text
// (no {placeholder} filling), set with textContent. The page asks for no secret and shows no value.
import { t } from "../copy.ts";
import { h, icon, nextId, withCode } from "../dom.ts";
import { internalLink } from "../links.ts";
import { hasKey, lp, structure, tp, type CodeBlock, type GuideStep } from "./copy.ts";
import { mountFrame, section } from "./frame.ts";

const stepId = (id: string): string => `guide-${id}`;
const total = structure.guide.length;

const frame = mountFrame({
  current: "guide",
  titleKey: "page.guide.title",
  introKey: "page.guide.intro",
  toc: structure.guide.map((s) => ({ id: stepId(s.id), label: tp(`guide.${s.id}.title`) })),
  numbered: true,
});

frame.beforeToc.append(
  h("div", { class: "banner banner--warn" }, icon("alert", "banner__icon"), h("div", { class: "banner__body" }, h("p", { class: "banner__text" }, tp("guide.warning.secrets")))),
);

// one polite status for every Copy button
const copyStatus = h("p", { class: "sr-only", role: "status" });
frame.body.append(copyStatus);

function codeBlock(c: CodeBlock): HTMLElement {
  const labelId = nextId("code-label");
  const label = lp(c.label);
  const pre = h("pre", { tabindex: "0", role: "region", "aria-labelledby": labelId }, h("code", {}, c.lines.map((l) => lp(l)).join("\n")));
  const wrap = h("div", { class: "code-block" }, h("p", { class: "code-block__label", id: labelId }, label), pre);
  if (navigator.clipboard?.writeText) {
    const button = h("button", { class: "btn copy-btn", type: "button", "aria-label": tp("guide.copy.a11y", { what: label }) }, tp("guide.copy"));
    let timer: ReturnType<typeof setTimeout> | undefined;
    button.addEventListener("click", () => {
      void navigator.clipboard.writeText(pre.textContent ?? "").then(
        () => {
          button.textContent = tp("guide.copied");
          copyStatus.textContent = tp("guide.copied");
          clearTimeout(timer);
          timer = setTimeout(() => { button.textContent = tp("guide.copy"); copyStatus.textContent = ""; }, 2000);
        },
        () => { copyStatus.textContent = tp("guide.copyFailed"); },
      );
    });
    wrap.append(button);
  }
  return wrap;
}

function envTable(step: GuideStep): HTMLElement[] {
  const names = step.env ?? [];
  const caption = tp("guide.env.title");
  const table = h("table", { class: "table" },
    h("caption", { class: "sr-only" }, caption),
    h("thead", {}, h("tr", {}, h("th", { scope: "col" }, tp("guide.env.col.name")), h("th", { scope: "col" }, tp("guide.env.col.what")))),
    h("tbody", {}, ...names.map((n) => h("tr", {}, h("th", { scope: "row" }, h("code", {}, n)), h("td", {}, lp(`guide.env.${n}`))))));
  // under 30 rem the same facts show as a definition list (css), because a table that scrolls sideways is hard on a phone
  const dl = h("dl", { class: "env-dl" }, ...names.flatMap((n) => [h("dt", {}, h("code", {}, n)), h("dd", {}, lp(`guide.env.${n}`))]));
  return [h("div", { class: "table-wrap env-table", role: "region", tabindex: "0", "aria-label": caption }, table), dl];
}

function step(s: GuideStep, index: number): HTMLElement {
  const id = s.id;
  const nodes: Node[] = [h("p", { class: "text-footnote text-secondary mb-0" }, tp("guide.step.label", { n: index + 1, total }))];
  if (s.intro) nodes.push(h("p", {}, ...withCode(tp(`guide.${id}.intro`))));
  if (s.env) nodes.push(...envTable(s));
  if (s.steps > 0) {
    nodes.push(h("ol", {}, ...Array.from({ length: s.steps }, (_, i) => h("li", {}, ...withCode(tp(`guide.${id}.s${i + 1}`))))));
  }
  for (const c of s.code ?? []) nodes.push(codeBlock(c));
  if (s.check && hasKey(`guide.${id}.check`)) {
    nodes.push(h("div", { class: "banner banner--info" }, icon("check-circle", "banner__icon"),
      h("div", { class: "banner__body" }, h("p", { class: "banner__title" }, tp("guide.check.label")), h("p", { class: "banner__text" }, ...withCode(tp(`guide.${id}.check`))))));
  }
  if (index === total - 1) {
    nodes.push(h("ul", {}, h("li", {}, internalLink(t("footer.resources"), "/resources/")), h("li", {}, internalLink(t("nav.agents"), "/console/"))));
  }
  return section(stepId(id), tp(`guide.${id}.title`), ...nodes);
}

structure.guide.forEach((s, i) => frame.body.append(step(s, i)));
