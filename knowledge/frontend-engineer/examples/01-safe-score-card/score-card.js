// Renders the score card from data with createElement + textContent only. No HTML strings.
// Source: MDN textContent / innerHTML (see ../../docs/safe-rendering-textcontent-vs-innerhtml.md)

/** h("p", { class: "x" }, "text", childNode) → element. Strings become text nodes, never HTML. */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) throw new Error(`event handler attributes are not allowed: ${k}`);
    if ((k === "href" || k === "src") && !/^https:\/\//.test(String(v))) throw new Error(`only https: URLs: ${k}=${v}`);
    el.setAttribute(k, v === true ? "" : String(v));
  }
  el.append(...children.flat().filter((c) => c != null && c !== false)); // strings → text nodes
  return el;
}

const timeFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", timeZone: "America/New_York" });

/**
 * @param {{ beach: string, label: string, score: number, best?: { start: string, end: string },
 *           reasons: string[], advisories: string[], ripUrl: string }} d
 */
export function renderScoreCard(d) {
  const best = d.best ? `Best ${timeFmt.format(new Date(d.best.start))}–${timeFmt.format(new Date(d.best.end))}` : "No good window today";
  return h("section", { class: "card", "aria-labelledby": "card-h" },
    h("h2", { id: "card-h" }, d.beach),
    h("p", { class: "verdict" },
      h("span", { class: "label" }, d.label),
      h("span", { class: "score", "aria-hidden": "true" }, ` · ${d.score}`),
      h("span", { class: "visually-hidden" }, `, score ${d.score} of 100`)),
    h("p", { class: "best" }, best),
    d.reasons.length ? h("ul", { class: "reasons" }, d.reasons.slice(0, 3).map((r) => h("li", {}, r))) : null,
    d.advisories.map((a) => h("p", { class: "advisory" }, a)),
    h("p", {}, h("a", { href: d.ripUrl, rel: "noopener" }, "Official rip current forecast (National Weather Service)")),
  );
}
