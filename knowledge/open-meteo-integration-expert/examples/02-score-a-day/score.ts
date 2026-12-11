// Beach Day scoring (spec: docs/01-use-case-and-beach-score.md §4). Pure functions, no I/O.
// Official thresholds: thunder codes 95–99 (WMO table, open-meteo.com/en/docs), heat danger ≥ 103 °F (NWS),
// UV ≥ 8 "very high" (EPA). Everything else is a product choice.
export type Hour = {
  time: string; precipProb: number; cloud: number; feelsF: number; windMph: number; gustMph: number;
  code: number; uv: number; isDay: 0 | 1; waveFt: number | null; waterF: number | null;
};
type Pt = readonly [number, number];
const lerp = (x: number, pts: readonly Pt[]): number => {
  if (x <= pts[0]![0]) return pts[0]![1];
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]!, [x1, y1] = pts[i]!;
    if (x <= x1) return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return pts[pts.length - 1]![1];
};
export const SUB = {
  rain: (p: number) => lerp(p, [[15, 1], [40, 0.5], [70, 0]]),
  sky: (c: number) => lerp(c, [[30, 1], [60, 0.5], [90, 0]]),
  air: (f: number) => lerp(f, [[64, 0], [72, 0.5], [80, 1], [90, 1], [96, 0.5], [103, 0]]),
  wind: (w: number) => lerp(w, [[10, 1], [15, 0.5], [22, 0]]),
  waves: (h: number) => lerp(h, [[2, 1], [3.5, 0.5], [6, 0]]),
  water: (t: number) => lerp(t, [[68, 0], [73, 0.5], [78, 1], [86, 1], [90, 0.8]]),
};
export const W = { rain: 0.25, sky: 0.1, air: 0.2, wind: 0.15, waves: 0.15, water: 0.15 };
const THUNDER = new Set([95, 96, 97, 99]);

export function scoreHour(h: Hour): number {
  const parts: [number, number][] = [
    [SUB.rain(h.precipProb), W.rain], [SUB.sky(h.cloud), W.sky], [SUB.air(h.feelsF), W.air], [SUB.wind(h.windMph), W.wind],
  ];
  if (h.waveFt != null) parts.push([SUB.waves(h.waveFt), W.waves]);
  if (h.waterF != null) parts.push([SUB.water(h.waterF), W.water]);
  const wsum = parts.reduce((s, [, w]) => s + w, 0);               // renormalise when marine is missing
  let score = (100 * parts.reduce((s, [v, w]) => s + v * w, 0)) / wsum;
  if (THUNDER.has(h.code)) score = Math.min(score, 15);
  if (h.gustMph >= 35) score = Math.min(score, 30);
  if (h.waveFt != null && h.waveFt >= 6) score = Math.min(score, 35);
  return Math.round(score);
}

export const label = (s: number) => (s >= 80 ? "Great" : s >= 60 ? "Good" : s >= 40 ? "Fair" : "Poor");

export type Advisory = { kind: "thunder" | "heat" | "uv" | "fog" | "surf"; text: string };

/** Score one day: hours must already be limited to max(sunrise, 9:00)…min(sunset, 18:00) with is_day = 1. */
export function scoreDay(hours: Hour[]) {
  const scores = hours.map(scoreHour);
  let best = { start: 0, end: -1, avg: -1 };
  for (let i = 0; i + 3 <= scores.length; i++)                         // best run of ≥ 3 consecutive hours
    for (let j = i + 3; j <= scores.length; j++) {
      const avg = scores.slice(i, j).reduce((a, b) => a + b, 0) / (j - i);
      const longer = j - 1 - i > best.end - best.start;                 // on a tie, prefer the longer window
      if (avg > best.avg + 1e-9 || (Math.abs(avg - best.avg) < 1e-9 && longer)) best = { start: i, end: j - 1, avg };
    }
  const score = Math.round(best.avg);
  const adv = new Map<Advisory["kind"], string>();
  for (const h of hours) {
    if (THUNDER.has(h.code)) adv.set("thunder", "Thunderstorms: lightning risk. Leave the beach when you hear thunder.");
    if (h.feelsF >= 103) adv.set("heat", "Heat danger (NWS): feels like 103 °F or more.");
    if (h.uv >= 8) adv.set("uv", "Very high UV (EPA): SPF 30+, shade 10 am–4 pm.");
    if (h.code === 45 || h.code === 48) adv.set("fog", "Fog.");
    if (h.waveFt != null && h.waveFt >= 6) adv.set("surf", "High surf: dangerous swimming.");
  }
  const marineMissing = hours.some(h => h.waveFt == null || h.waterF == null);
  return {
    score, label: label(score),
    bestWindow: { start: hours[best.start]!.time, end: hours[best.end]!.time },
    fullDayAvg: Math.round(scores.reduce((a, b) => a + b, 0) / scores.length),
    hourly: scores, advisories: [...adv].map(([kind, text]) => ({ kind, text })), marineMissing,
  };
}
