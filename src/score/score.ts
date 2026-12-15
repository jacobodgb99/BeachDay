// Beach Day score: pure functions, no I/O, no wording (the copy deck words reasons and advisories).
// Spec: docs/01-use-case-and-beach-score.md §4. Contract: src/types/forecast.ts. Thresholds: ./config.ts.
//
// PUBLIC API (what the UI uses)
//   scoreForecast(forecast, options?): DayScore[]          one DayScore per day, in the same order as forecast.days
//   scoreDay(day, marine, options?): DayScore              marine = forecast.marine (ok | far | missing)
//   scoreHour(hour, { useMarine }?): HourDetail            one hour with caps and sub-scores
//   beachWindowHours(day, notBefore?): HourlyPoint[]       the hours that are scored
//   labelFor(score): ScoreLabel
//   localNowHour(nowMs): LocalDateTime                     "2026-12-15T14:00" in America/New_York, for options.notBefore
//
// OPTIONS
//   farMarine: "use" (default) | "drop"
//       "use": a marine cell more than ~10 km away still feeds waves and water, and the result carries a
//              "marine_far" advisory with the distance (docs/05 §1.1: "distance note flag").
//       "drop": waves and water are dropped and the weights renormalised (doc 01 §4.2 wording).
//   notBefore: LocalDateTime   ignore hours earlier than this, so "today" looks forward (use localNowHour(Date.now())).
//
// A day has `result: null` when the window holds no run of >= 3 consecutive scored hours.
// Nothing here says or implies "safe to swim" (D-002): a high score means good conditions, not safe water.

import type {
  Advisory,
  DayForecast,
  DayScore,
  BeachForecast,
  HourScore,
  HourlyPoint,
  LocalDateTime,
  MarineSource,
  ScoreCap,
  ScoreFactor,
  ScoreLabel,
  ScoreReason,
  ScoreResult,
  TimeWindow,
} from "../types/forecast.ts";
import {
  ADVISORY_RULES,
  BAD_SUB_SCORE,
  CAP_ORDER,
  CAP_RULES,
  CURVES,
  FACTOR_ORDER,
  LABEL_MIN,
  WEIGHTS,
  WINDOW_RULES,
  type Anchor,
} from "./config.ts";

export interface ScoreOptions {
  farMarine?: "use" | "drop";
  notBefore?: LocalDateTime;
}

export interface HourDetail extends HourScore {
  /** Sub-scores 0..1 for the factors that were scored; waves and water are absent when not used. */
  readonly subs: Readonly<Partial<Record<ScoreFactor, number>>>;
}

// ─── Curves ─────────────────────────────────────────────────────────────────

/** Piecewise-linear interpolation; clamped to the first and last anchor. */
export function interpolate(x: number, pts: readonly Anchor[]): number {
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (first === undefined || last === undefined) return 0;
  if (x <= first[0]) return first[1];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (a === undefined || b === undefined) continue;
    if (x <= b[0]) return a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
  }
  return last[1];
}

export const subScore = (factor: ScoreFactor, x: number): number => interpolate(x, CURVES[factor]);

export function labelFor(score: number): ScoreLabel {
  for (const [min, label] of LABEL_MIN) if (score >= min) return label;
  return "Poor";
}

// ─── One hour ───────────────────────────────────────────────────────────────

function factorValue(h: HourlyPoint, factor: ScoreFactor, useMarine: boolean): number | null {
  switch (factor) {
    case "rain": return h.precipProb;
    case "sky": return h.cloud;
    case "air": return h.feelsF;
    case "wind": return h.windMph;
    case "waves": return useMarine ? h.waveFt : null;
    case "water": return useMarine ? h.waterF : null;
  }
}

/** Score one hour 0-100 (integer, after caps). Missing marine values drop that factor and renormalise the weights. */
export function scoreHour(h: HourlyPoint, opts: { useMarine?: boolean } = {}): HourDetail {
  const useMarine = opts.useMarine ?? true;
  const subs: Partial<Record<ScoreFactor, number>> = {};
  let weighted = 0;
  let weightSum = 0;
  for (const f of FACTOR_ORDER) {
    const v = factorValue(h, f, useMarine);
    if (v === null) continue;
    const s = subScore(f, v);
    subs[f] = s;
    weighted += s * WEIGHTS[f];
    weightSum += WEIGHTS[f];
  }
  const raw = weightSum > 0 ? (100 * weighted) / weightSum : 0;

  let capped = raw;
  const caps: ScoreCap[] = [];
  const apply = (cap: ScoreCap, max: number) => {
    if (capped > max) {
      capped = max;
      caps.push(cap);
    }
  };
  if (CAP_RULES.thunder.codes.includes(h.code)) apply("thunder", CAP_RULES.thunder.max);
  if (h.gustMph >= CAP_RULES.gusts.mph) apply("gusts", CAP_RULES.gusts.max);
  if (useMarine && h.waveFt !== null && h.waveFt >= CAP_RULES.surf.ft) apply("surf", CAP_RULES.surf.max);
  caps.sort((a, b) => CAP_ORDER.indexOf(a) - CAP_ORDER.indexOf(b));
  return { time: h.time, score: Math.round(capped), caps, subs };
}

// ─── Window ──────────────────────────────────────────────────────────────────

const pad2 = (n: number) => String(n).padStart(2, "0");
const hourOf = (t: LocalDateTime): number => Number(t.slice(11, 13));

/**
 * Hours of the day that count: hour start >= max(sunrise rounded down to the hour, 09:00) and < min(sunset, 18:00),
 * with is_day = 1. Compared as fixed-width local strings, never through Date. (product, doc 01 §4.1)
 */
export function beachWindowHours(day: DayForecast, notBefore?: LocalDateTime): HourlyPoint[] {
  const sunriseHour = `${day.sunrise.slice(0, 13)}:00`;
  const earliest = `${day.date}T${pad2(WINDOW_RULES.earliestHour)}:00`;
  const latest = `${day.date}T${pad2(WINDOW_RULES.latestHour)}:00`;
  const start = sunriseHour > earliest ? sunriseHour : earliest;
  const end = day.sunset < latest ? day.sunset : latest;
  return day.hours.filter(
    (h) => h.isDay === 1 && h.time >= start && h.time < end && (notBefore === undefined || h.time >= notBefore),
  );
}

/** Local wall-clock hour in America/New_York as "YYYY-MM-DDTHH:00", for ScoreOptions.notBefore. */
export function localNowHour(nowMs: number): LocalDateTime {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
  }).formatToParts(new Date(nowMs));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:00`;
}

interface Run {
  start: number; // index into hours, inclusive
  end: number; // inclusive
  sum: number;
}

/** Best run of >= minRunHours consecutive hours (a gap in the hours breaks a run). Ties: higher average, longer, earlier. */
function bestRun(scores: readonly number[], hours: readonly HourlyPoint[]): Run | null {
  const min = WINDOW_RULES.minRunHours;
  let best: Run | null = null;
  let segStart = 0;
  for (let i = 0; i <= hours.length; i++) {
    const prev = hours[i - 1];
    const cur = hours[i];
    const breaks = i === hours.length || (prev !== undefined && cur !== undefined && hourOf(cur.time) !== hourOf(prev.time) + 1);
    if (!breaks) continue;
    for (let a = segStart; a < i; a++) {
      let sum = 0;
      for (let b = a; b < i; b++) {
        sum += scores[b] ?? 0;
        const len = b - a + 1;
        if (len < min) continue;
        if (best === null) {
          best = { start: a, end: b, sum };
          continue;
        }
        const bestLen = best.end - best.start + 1;
        // compare averages by cross-multiplication: no floating point
        const lhs = sum * bestLen;
        const rhs = best.sum * len;
        if (lhs > rhs || (lhs === rhs && len > bestLen)) best = { start: a, end: b, sum };
      }
    }
    segStart = i;
  }
  return best;
}

// ─── Reasons and advisories ─────────────────────────────────────────────────

function buildReasons(hours: readonly HourlyPoint[], details: readonly HourDetail[], run: Run, useMarine: boolean): ScoreReason[] {
  const windowStart = hours[run.start]?.time ?? null;
  const reasons: ScoreReason[] = [];
  for (const f of FACTOR_ORDER) {
    type Cand = { time: LocalDateTime; value: number; sub: number; inWindow: boolean };
    const cands: Cand[] = [];
    for (let i = run.start; i < hours.length; i++) {
      const h = hours[i];
      const d = details[i];
      if (h === undefined || d === undefined) continue;
      const value = factorValue(h, f, useMarine);
      const sub = d.subs[f];
      if (value === null || sub === undefined) continue;
      cands.push({ time: h.time, value, sub, inWindow: i <= run.end });
    }
    const firstBad = cands.find((c) => c.sub < BAD_SUB_SCORE);
    const pool = firstBad !== undefined ? cands : cands.filter((c) => c.inWindow);
    let worst: Cand | undefined;
    for (const c of pool) if (worst === undefined || c.sub < worst.sub) worst = c;
    if (worst === undefined) continue;
    reasons.push({
      factor: f,
      value: worst.value,
      subScore: Math.round(worst.sub * 1000) / 1000,
      from: firstBad !== undefined && firstBad.time !== windowStart ? firstBad.time : null,
    });
  }
  // most important first: worst sub-score, then heavier weight, then fixed factor order
  return reasons.sort(
    (a, b) =>
      a.subScore - b.subScore || WEIGHTS[b.factor] - WEIGHTS[a.factor] || FACTOR_ORDER.indexOf(a.factor) - FACTOR_ORDER.indexOf(b.factor),
  );
}

function buildAdvisories(hours: readonly HourlyPoint[], marine: MarineSource, marineUsedAnyHour: boolean, useMarine: boolean): Advisory[] {
  const out: Advisory[] = [];
  const firstTime = (pred: (h: HourlyPoint) => boolean): LocalDateTime | null => hours.find(pred)?.time ?? null;
  const peak = (pick: (h: HourlyPoint) => number | null, pred: (h: HourlyPoint) => boolean): number | null => {
    let p: number | null = null;
    for (const h of hours) {
      const v = pick(h);
      if (pred(h) && v !== null && (p === null || v > p)) p = v;
    }
    return p;
  };

  const thunder = firstTime((h) => CAP_RULES.thunder.codes.includes(h.code));
  if (thunder !== null) out.push({ kind: "thunder", value: null, from: thunder });

  if (useMarine) {
    const surf = firstTime((h) => h.waveFt !== null && h.waveFt >= CAP_RULES.surf.ft);
    if (surf !== null) out.push({ kind: "surf", value: peak((h) => h.waveFt, (h) => h.waveFt !== null && h.waveFt >= CAP_RULES.surf.ft), from: surf });
  }

  const heat = firstTime((h) => h.feelsF >= ADVISORY_RULES.heatF);
  if (heat !== null) out.push({ kind: "heat", value: peak((h) => h.feelsF, (h) => h.feelsF >= ADVISORY_RULES.heatF), from: heat });

  const uv = firstTime((h) => h.uv >= ADVISORY_RULES.uv);
  if (uv !== null) out.push({ kind: "uv", value: peak((h) => h.uv, (h) => h.uv >= ADVISORY_RULES.uv), from: uv });

  const fog = firstTime((h) => ADVISORY_RULES.fogCodes.includes(h.code));
  if (fog !== null) out.push({ kind: "fog", value: null, from: fog });

  if (marine.state === "far") out.push({ kind: "marine_far", value: marine.distanceKm, from: null });
  if (marine.state === "missing" || (useMarine && !marineUsedAnyHour)) out.push({ kind: "marine_missing", value: null, from: null });
  return out;
}

// ─── Day and forecast ───────────────────────────────────────────────────────

export function scoreDay(day: DayForecast, marine: MarineSource, options: ScoreOptions = {}): DayScore {
  const hours = beachWindowHours(day, options.notBefore);
  const useMarine = marine.state === "ok" || (marine.state === "far" && (options.farMarine ?? "use") === "use");
  const details = hours.map((h) => scoreHour(h, { useMarine }));
  const hourScores: HourScore[] = details.map(({ time, score, caps }) => ({ time, score, caps }));

  const run = bestRun(details.map((d) => d.score), hours);
  const marineUsedAnyHour = useMarine && hours.some((h) => h.waveFt !== null || h.waterF !== null);
  if (run === null) return { date: day.date, result: null, hours: hourScores };

  const first = hours[run.start];
  const last = hours[run.end];
  if (first === undefined || last === undefined) return { date: day.date, result: null, hours: hourScores };

  const len = run.end - run.start + 1;
  const score = Math.round(run.sum / len);
  const bestWindow: TimeWindow = { start: first.time, end: last.time };
  const total = details.reduce((s, d) => s + d.score, 0);
  const caps = CAP_ORDER.filter((c) => details.some((d) => d.caps.includes(c)));
  const result: ScoreResult = {
    score,
    label: labelFor(score),
    bestWindow,
    fullDayAvg: Math.round(total / details.length),
    reasons: buildReasons(hours, details, run, useMarine),
    advisories: buildAdvisories(hours, marine, marineUsedAnyHour, useMarine),
    caps,
    marineUsed: marineUsedAnyHour,
  };
  return { date: day.date, result, hours: hourScores };
}

export function scoreForecast(forecast: BeachForecast, options: ScoreOptions = {}): DayScore[] {
  return forecast.days.map((d) => scoreDay(d, forecast.marine, options));
}
