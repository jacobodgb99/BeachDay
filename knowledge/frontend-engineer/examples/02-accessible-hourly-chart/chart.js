// Hourly score bar chart as SVG + a data table (two-part text alternative, W3C WAI complex images).
// The SVG is a single role="img" labelled by the short description; the table is the long description.
const NS = "http://www.w3.org/2000/svg";
const s = (tag, attrs = {}) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); return el; };
const e = (tag, attrs = {}, ...kids) => { const el = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); el.append(...kids); return el; };
const hourFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", timeZone: "America/New_York" });
export const label = (v) => (v >= 80 ? "Great" : v >= 60 ? "Good" : v >= 40 ? "Fair" : "Poor");

/** @param {{ day: string, hours: { time: string, score: number }[] }} d */
export function renderHourlyChart(d, id = "hourly") {
  const pts = d.hours;
  const hi = pts.reduce((a, b) => (b.score > a.score ? b : a));
  const lo = pts.reduce((a, b) => (b.score < a.score ? b : a));
  const fmt = (p) => hourFmt.format(new Date(p.time));
  const summary = `Hourly beach score for ${d.day}: highest ${hi.score} (${label(hi.score)}) at ${fmt(hi)}, lowest ${lo.score} (${label(lo.score)}) at ${fmt(lo)}.`;

  const W = 320, H = 140, pad = 24, bw = (W - pad) / pts.length;
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-labelledby": `${id}-cap`, width: "100%" });
  // y axis starts at zero (HIG Charts); 60 = "Good" threshold drawn and labelled in text
  const y = (v) => H - pad - (v / 100) * (H - 2 * pad);
  svg.append(s("line", { x1: pad, x2: W, y1: y(60), y2: y(60), stroke: "currentColor", "stroke-dasharray": "4 3", opacity: 0.6 }));
  // aria-hidden: Chromium still exposes <text> children of role="img" in the accessibility tree.
  const t = s("text", { x: 2, y: y(60) + 4, "font-size": 10, fill: "currentColor", "aria-hidden": "true" }); t.textContent = "60"; svg.append(t);
  pts.forEach((p, i) => {
    svg.append(s("rect", { x: pad + i * bw + 2, y: y(p.score), width: bw - 4, height: y(0) - y(p.score), rx: 3,
      fill: p.score >= 60 ? "var(--bar-good, #0a5fb4)" : "var(--bar-low, #8a96a3)" }));
  });

  const table = e("table", { id: `${id}-table` },
    e("caption", {}, `Hourly score, ${d.day}`),
    e("thead", {}, e("tr", {}, e("th", { scope: "col" }, "Hour"), e("th", { scope: "col" }, "Score"), e("th", { scope: "col" }, "Verdict"))),
    e("tbody", {}, ...pts.map((p) => e("tr", {}, e("th", { scope: "row" }, fmt(p)), e("td", {}, String(p.score)), e("td", {}, label(p.score))))));

  return e("figure", { class: "chart" },
    svg,
    e("figcaption", { id: `${id}-cap` }, summary, " ", e("a", { href: `#${id}-table` }, "Data table below")),
    table);
}
