// Hourly score chart for one day: an SVG bar chart with the best window as a labelled band, a one-line text summary, and the same numbers
// in a real table (the long description). Skill: data-visualization. Notes: knowledge/frontend-engineer/docs/accessible-charts-*.md.
// Loaded lazily, when "Hourly details" is first opened. The SVG is one role="img" named by the figcaption; its shapes are a black box.
import type { DayForecast, DayScore, HourScore, HourlyPoint } from "../../types/forecast.ts";
import { labelFor } from "../../score/score.ts";
import { t } from "../copy.ts";
import { h, nextId, svgEl } from "../dom.ts";
import { fmtF, fmtFeet, fmtMph, fmtPct, hourLabel, windowEndLabel } from "../format.ts";

const W = 330;
const BASE = 150; // y of the zero line (the axis starts at zero)
const TOP = 34; // y of a score of 100
const PAD = 8;

const verdictKey = (score: number): string => `verdict.${labelFor(score).toLowerCase()}`;
const scoreClass = (score: number): string => `score--${labelFor(score).toLowerCase()}`;

/** The sentences of the text summary, one per entry (the figcaption shows each in its own paragraph; no sentence is glued in code). */
function summary(dayScore: DayScore, byTime: ReadonlyMap<string, HourlyPoint>): string[] {
  const result = dayScore.result;
  const parts: string[] = [];
  if (result) parts.push(t("chart.summary.best", { start: hourLabel(result.bestWindow.start), end: windowEndLabel(result.bestWindow.end) }));
  let peak: HourlyPoint | undefined;
  for (const hs of dayScore.hours) {
    const p = byTime.get(hs.time);
    if (p && (peak === undefined || p.precipProb > peak.precipProb)) peak = p;
  }
  parts.push(peak && peak.precipProb >= 30 ? t("chart.summary.rain", { pct: Math.round(peak.precipProb), time: hourLabel(peak.time) }) : t("chart.summary.rainLow"));
  return parts;
}

function bars(hours: readonly HourScore[], dayScore: DayScore, labelId: string): SVGSVGElement {
  const n = hours.length;
  const slot = (W - 2 * PAD) / n;
  const y = (score: number): number => BASE - (Math.max(0, Math.min(100, score)) / 100) * (BASE - TOP);
  const svg = svgEl("svg", { class: "hc", viewBox: `0 0 ${W} 180`, role: "img", "aria-labelledby": labelId, focusable: "false" });

  const result = dayScore.result;
  if (result) {
    const first = hours.findIndex((x) => x.time === result.bestWindow.start);
    const last = hours.findIndex((x) => x.time === result.bestWindow.end);
    if (first >= 0 && last >= first) {
      const x1 = PAD + first * slot;
      const x2 = PAD + (last + 1) * slot;
      svg.append(
        svgEl("rect", { class: "hc__band", x: x1, y: 20, width: x2 - x1, height: BASE - 20 }),
        svgEl("line", { class: "hc__band-edge", x1, x2: x1, y1: 20, y2: BASE }),
        svgEl("line", { class: "hc__band-edge", x1: x2, x2, y1: 20, y2: BASE }),
        svgEl("text", { class: "hc__band-label", x: (x1 + x2) / 2, y: 14, "text-anchor": "middle", "aria-hidden": "true" }, t("chart.band.best")),
      );
    }
  }
  svg.append(svgEl("line", { class: "hc__axis", x1: PAD, x2: W - PAD, y1: BASE, y2: BASE }));
  hours.forEach((hs, i) => {
    const x = PAD + i * slot;
    const top = y(hs.score);
    svg.append(
      svgEl("g", { class: scoreClass(hs.score), "aria-hidden": "true" },
        svgEl("rect", { class: "hc__bar", x: x + 3, y: top, width: Math.max(2, slot - 6), height: Math.max(0, BASE - top), rx: 3 }),
        svgEl("text", { class: "hc__value", x: x + slot / 2, y: top - 5, "text-anchor": "middle" }, String(hs.score)),
        i % 2 === 0 ? svgEl("text", { class: "hc__hour", x: x + slot / 2, y: 170, "text-anchor": "middle" }, hourLabel(hs.time)) : null,
      ),
    );
  });
  return svg;
}

function table(hours: readonly HourScore[], byTime: ReadonlyMap<string, HourlyPoint>, caption: string): HTMLElement {
  const head = (key: string, unit?: string) => h("th", { scope: "col" }, t(key), unit ? h("span", { class: "sr-only" }, ` (${t(unit)})`) : null);
  const dash = "—";
  const rows = hours.map((hs) => {
    const p = byTime.get(hs.time);
    return h("tr", {},
      h("th", { scope: "row" }, hourLabel(hs.time)),
      h("td", {}, t("score.display", { verdict: t(verdictKey(hs.score)), score: hs.score })),
      h("td", {}, p ? fmtPct(p.precipProb) : dash),
      h("td", {}, p ? fmtPct(p.cloud) : dash),
      h("td", {}, p ? fmtMph(p.windMph) : dash),
      h("td", {}, p?.waveFt != null ? fmtFeet(p.waveFt) : dash),
      h("td", {}, p?.waterF != null ? fmtF(p.waterF) : dash),
      h("td", {}, p ? fmtF(p.feelsF) : dash),
    );
  });
  const tbl = h("table", { class: "table" },
    h("caption", { class: "sr-only" }, caption),
    h("thead", {}, h("tr", {},
      head("hourly.col.time"), head("hourly.col.score"), head("hourly.col.rain"), head("hourly.col.clouds"),
      head("hourly.col.wind", "unit.mph.a11y"), head("hourly.col.waves", "unit.ft.a11y"), head("hourly.col.water", "unit.f.a11y"), head("hourly.col.feels", "unit.f.a11y"))),
    h("tbody", {}, rows),
  );
  return h("div", { class: "table-wrap", role: "region", tabindex: "0", "aria-label": caption }, tbl);
}

/** The chart, its text summary and the data table for one scored day. `dayLabel` is "Today", "Saturday"... */
export function renderHourly(day: DayForecast, dayScore: DayScore, dayLabel: string): HTMLElement {
  const byTime = new Map(day.hours.map((p) => [p.time, p] as const));
  const hours = dayScore.hours;
  const capId = nextId("hc-cap");
  const caption = t("hourly.table.caption", { day: dayLabel });
  const text = summary(dayScore, byTime);
  const figure = h("figure", { class: "hourly__figure" },
    bars(hours, dayScore, capId),
    h("figcaption", { id: capId }, h("p", { class: "hourly__chart-title" }, t("chart.label", { day: dayLabel })), ...text.map((sentence) => h("p", {}, sentence))),
  );
  return h("div", { class: "stack stack--tight" }, figure, table(hours, byTime, caption));
}
