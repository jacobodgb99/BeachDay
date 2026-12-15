// Unit tests for src/score (docs/05 §1.1). Pure functions, no network.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normaliseForecast } from "../../../src/api/openMeteo.ts";
import { parseBeaches } from "../../../src/api/beaches.ts";
import {
  ADVISORY_RULES, BAD_SUB_SCORE, CAP_RULES, CURVES, LABEL_MIN, THRESHOLD_SOURCES, WEIGHTS, WINDOW_RULES,
} from "../../../src/score/config.ts";
import {
  beachWindowHours, labelFor, localNowHour, scoreDay, scoreForecast, scoreHour, subScore,
} from "../../../src/score/score.ts";
import { MARINE_FAR, MARINE_MISSING, MARINE_OK, hour, makeDay } from "./helpers.ts";

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`../../fixtures/${name}`, import.meta.url), "utf8"));
const kinds = (r: { advisories: readonly { kind: string }[] } | null | undefined) => (r?.advisories ?? []).map((a) => a.kind);

describe("thresholds are pinned (change them on purpose, with a note on official vs product)", () => {
  it("weights sum to 1", () => {
    expect(Object.values(WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    expect(WEIGHTS).toEqual({ rain: 0.25, sky: 0.1, air: 0.2, wind: 0.15, waves: 0.15, water: 0.15 });
  });
  it("anchors", () => {
    expect(CURVES.rain).toEqual([[15, 1], [40, 0.5], [70, 0]]);
    expect(CURVES.sky).toEqual([[30, 1], [60, 0.5], [90, 0]]);
    expect(CURVES.air).toEqual([[64, 0], [72, 0.5], [80, 1], [90, 1], [96, 0.5], [103, 0]]);
    expect(CURVES.wind).toEqual([[10, 1], [15, 0.5], [22, 0]]);
    expect(CURVES.waves).toEqual([[2, 1], [3.5, 0.5], [6, 0]]);
    expect(CURVES.water).toEqual([[68, 0], [73, 0.5], [78, 1], [86, 1], [90, 0.8]]);
  });
  it("caps, advisories, window, labels", () => {
    expect(CAP_RULES).toEqual({ thunder: { codes: [95, 96, 97, 99], max: 15 }, gusts: { mph: 35, max: 30 }, surf: { ft: 6, max: 35 } });
    expect(ADVISORY_RULES).toEqual({ heatF: 103, uv: 8, fogCodes: [45, 48] });
    expect(WINDOW_RULES).toEqual({ earliestHour: 9, latestHour: 18, minRunHours: 3 });
    expect(BAD_SUB_SCORE).toBe(0.5);
    expect(LABEL_MIN.map(([m]) => m)).toEqual([80, 60, 40, 0]);
  });
  it("official thresholds are tagged official, the rest product", () => {
    expect(THRESHOLD_SOURCES).toMatchObject({
      thunderCodes: "official", fogCodes: "official", heatF: "official", uv: "official", curves: "product", weights: "product",
    });
  });
});

describe("sub-scores (table-driven)", () => {
  const rows: Array<[Parameters<typeof subScore>[0], number, number]> = [
    ["rain", 0, 1], ["rain", 15, 1], ["rain", 27.5, 0.75], ["rain", 40, 0.5], ["rain", 70, 0], ["rain", 100, 0],
    ["sky", 30, 1], ["sky", 60, 0.5], ["sky", 90, 0], ["sky", 75, 0.25],
    ["air", 64, 0], ["air", 60, 0], ["air", 72, 0.5], ["air", 80, 1], ["air", 85, 1], ["air", 90, 1], ["air", 96, 0.5], ["air", 103, 0], ["air", 110, 0], ["air", 68, 0.25],
    ["wind", 5, 1], ["wind", 10, 1], ["wind", 15, 0.5], ["wind", 22, 0], ["wind", 30, 0],
    ["waves", 1, 1], ["waves", 2, 1], ["waves", 3.5, 0.5], ["waves", 6, 0], ["waves", 8, 0],
    ["water", 68, 0], ["water", 73, 0.5], ["water", 78, 1], ["water", 82, 1], ["water", 86, 1], ["water", 90, 0.8], ["water", 95, 0.8],
  ];
  it.each(rows)("%s at %s is %s", (factor, x, expected) => {
    expect(subScore(factor, x)).toBeCloseTo(expected, 10);
  });
});

describe("labels", () => {
  it.each([[100, "Great"], [80, "Great"], [79, "Good"], [60, "Good"], [59, "Fair"], [40, "Fair"], [39, "Poor"], [0, "Poor"]] as const)(
    "%s is %s",
    (score, label) => expect(labelFor(score)).toBe(label),
  );
});

describe("scoring cases from docs/05 §1.1", () => {
  it("a perfect day (78-86 °F feels-like, 10 % rain, 5 mph, 1 ft waves, 82 °F water) is Great", () => {
    const d = scoreDay(makeDay((i) => ({ feelsF: 78 + (i % 9), windMph: 5 })), MARINE_OK);
    expect(d.result?.label).toBe("Great");
    expect(d.result?.score).toBeGreaterThanOrEqual(80);
    expect(scoreDay(makeDay(), MARINE_OK).result?.score).toBe(100);
    expect(kinds(d.result)).toEqual([]);
  });

  it("thunder at 2 pm: that hour <= 15, the best window moves to the morning, advisory present", () => {
    const d = scoreDay(makeDay((i) => (i >= 14 ? { code: 95, precipProb: 70 } : {})), MARINE_OK);
    const h14 = d.hours.find((h) => h.time.endsWith("T14:00"));
    expect(h14?.score).toBeLessThanOrEqual(15);
    expect(h14?.caps).toContain("thunder");
    expect(d.result?.bestWindow).toEqual({ start: "2026-12-12T09:00", end: "2026-12-12T13:00" });
    expect(d.result?.advisories[0]).toEqual({ kind: "thunder", value: null, from: "2026-12-12T14:00" });
    expect(d.result?.caps).toContain("thunder");
    expect(d.result?.fullDayAvg).toBeLessThan(d.result?.score ?? 0);
  });

  it("every thunder code caps the hour", () => {
    for (const code of [95, 96, 97, 99]) expect(scoreHour(hour("t", { code })).score).toBeLessThanOrEqual(15);
    expect(scoreHour(hour("t", { code: 80 })).score).toBe(100); // rain showers are not a thunder cap
  });

  it("gusts of 40 mph cap the hour at 30; 34 mph does not", () => {
    const h = scoreHour(hour("t", { gustMph: 40 }));
    expect(h.score).toBeLessThanOrEqual(30);
    expect(h.caps).toEqual(["gusts"]);
    expect(scoreHour(hour("t", { gustMph: 34 })).score).toBe(100);
    expect(scoreHour(hour("t", { gustMph: 35 })).score).toBe(30);
  });

  it("waves of 6 ft or more cap the hour at 35 and add a surf advisory with the peak", () => {
    expect(scoreHour(hour("t", { waveFt: 6.2 })).score).toBeLessThanOrEqual(35);
    expect(scoreHour(hour("t", { waveFt: 5.9 })).caps).toEqual([]);
    const d = scoreDay(makeDay((i) => (i === 12 ? { waveFt: 7.1 } : { waveFt: 6.5 })), MARINE_OK);
    const surf = d.result?.advisories.find((a) => a.kind === "surf");
    expect(surf).toEqual({ kind: "surf", value: 7.1, from: "2026-12-12T09:00" });
    expect(d.result?.caps).toEqual(["surf"]);
  });

  it("marine null: waves and water are dropped, weights renormalised, marine_missing flagged", () => {
    expect(scoreHour(hour("t", { waveFt: null, waterF: null })).score).toBe(100);
    const h = scoreHour(hour("t", { waveFt: null, waterF: null, precipProb: 40 }));
    // rain .5*.25 + others 1*(.1+.2+.15) over .70 → (.125+.45)/.70
    expect(h.score).toBe(Math.round((100 * (0.125 + 0.45)) / 0.7));
    expect(Object.keys(h.subs)).toEqual(["rain", "sky", "air", "wind"]);

    const d = scoreDay(makeDay(() => ({ waveFt: null, swellFt: null, wavePeriodS: null, waterF: null })), MARINE_MISSING);
    expect(d.result?.score).toBe(100);
    expect(d.result?.marineUsed).toBe(false);
    expect(kinds(d.result)).toEqual(["marine_missing"]);
  });

  it("marine state ok but every window value null is also marine_missing, never invented", () => {
    const d = scoreDay(makeDay(() => ({ waveFt: null, waterF: null })), MARINE_OK);
    expect(d.result?.marineUsed).toBe(false);
    expect(kinds(d.result)).toContain("marine_missing");
  });

  it("only waves missing: water still counts", () => {
    const h = scoreHour(hour("t", { waveFt: null, waterF: 68 }));
    expect(Object.keys(h.subs)).toEqual(["rain", "sky", "air", "wind", "water"]);
    expect(h.score).toBe(Math.round((100 * 0.7) / 0.85)); // water sub-score 0 at 68 °F: 0.70 of 0.85 → 82
  });

  it("a marine cell more than 10 km away gets a marine_far note with the distance; data is still used by default", () => {
    const d = scoreDay(makeDay(() => ({ waveFt: 4 })), MARINE_FAR);
    expect(d.result?.advisories.find((a) => a.kind === "marine_far")).toEqual({ kind: "marine_far", value: 19, from: null });
    expect(d.result?.marineUsed).toBe(true);
    expect(d.result?.reasons.find((r) => r.factor === "waves")?.value).toBe(4);
  });

  it('farMarine: "drop" removes waves and water but keeps the note', () => {
    const near = scoreDay(makeDay(() => ({ waveFt: 5 })), MARINE_FAR, { farMarine: "drop" });
    expect(near.result?.marineUsed).toBe(false);
    expect(near.result?.score).toBe(100);
    expect(kinds(near.result)).toEqual(["marine_far"]);
    expect(near.result?.reasons.some((r) => r.factor === "waves" || r.factor === "water")).toBe(false);
  });

  it("feels-like 105 °F gives a heat advisory and air sub-score 0", () => {
    const h = scoreHour(hour("t", { feelsF: 105 }));
    expect(h.subs.air).toBe(0);
    const d = scoreDay(makeDay(() => ({ feelsF: 105 })), MARINE_OK);
    expect(d.result?.advisories.find((a) => a.kind === "heat")).toEqual({ kind: "heat", value: 105, from: "2026-12-12T09:00" });
    expect(d.result?.score).toBe(80); // everything else perfect, air weight 0.20 lost
    expect(scoreHour(hour("t", { feelsF: 102 })).subs.air).toBeGreaterThan(0);
    expect(kinds(scoreDay(makeDay(() => ({ feelsF: 102 })), MARINE_OK).result)).not.toContain("heat");
  });

  it("UV 11 is an advisory only: the score is unchanged", () => {
    expect(scoreHour(hour("t", { uv: 11 })).score).toBe(scoreHour(hour("t", { uv: 3 })).score);
    const d = scoreDay(makeDay((i) => (i === 12 ? { uv: 11 } : { uv: 9 })), MARINE_OK);
    expect(d.result?.score).toBe(100);
    expect(d.result?.advisories).toEqual([{ kind: "uv", value: 11, from: "2026-12-12T09:00" }]);
    expect(kinds(scoreDay(makeDay(() => ({ uv: 7.9 })), MARINE_OK).result)).toEqual([]);
  });

  it("fog codes 45 and 48 are an advisory", () => {
    expect(kinds(scoreDay(makeDay((i) => (i === 10 ? { code: 45 } : {})), MARINE_OK).result)).toEqual(["fog"]);
    expect(kinds(scoreDay(makeDay((i) => (i === 10 ? { code: 48 } : {})), MARINE_OK).result)).toEqual(["fog"]);
  });

  it("each advisory kind appears at most once", () => {
    const d = scoreDay(makeDay(() => ({ code: 95, uv: 10, feelsF: 104, waveFt: 7 })), MARINE_FAR);
    const ks = kinds(d.result);
    expect(new Set(ks).size).toBe(ks.length);
    expect(ks).toEqual(["thunder", "surf", "heat", "uv", "marine_far"]);
  });
});

describe("the beach window", () => {
  it("is hour start >= max(sunrise hour, 09:00) and < min(sunset, 18:00), is_day = 1", () => {
    const hours = beachWindowHours(makeDay()).map((h) => h.time.slice(11));
    expect(hours).toEqual(["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00"]);
  });
  it("a late sunrise and an early sunset shrink it", () => {
    const d = makeDay(() => ({}), "2026-12-12", { sunrise: "2026-12-12T10:30", sunset: "2026-12-12T15:20" });
    expect(beachWindowHours(d).map((h) => h.time.slice(11, 13))).toEqual(["10", "11", "12", "13", "14", "15"]);
  });
  it("summer sunset after 18:00 still ends the window at 18:00", () => {
    const d = makeDay(() => ({ isDay: 1 }), "2026-07-15", { sunrise: "2026-07-15T06:30", sunset: "2026-07-15T20:15" });
    const hrs = beachWindowHours(d);
    expect(hrs[0]?.time).toBe("2026-07-15T09:00");
    expect(hrs[hrs.length - 1]?.time).toBe("2026-07-15T17:00");
  });
  it("is_day = 0 hours are excluded", () => {
    const d = makeDay((i) => (i === 11 ? { isDay: 0 } : {}));
    expect(beachWindowHours(d).some((h) => h.time.endsWith("T11:00"))).toBe(false);
  });
  it("fewer than 3 consecutive hours: no score, the hours are still returned", () => {
    const d = makeDay((i) => (i === 11 || i === 14 || i === 15 ? { isDay: 0 } : {}));
    // remaining runs: 09-10 (2), 12-13 (2), 16-17 (2)
    const r = scoreDay(d, MARINE_OK);
    expect(r.result).toBeNull();
    expect(r.hours).toHaveLength(6);
  });
  it("a dropped hour breaks a run", () => {
    const day = makeDay();
    const hours = day.hours.filter((h) => !h.time.endsWith("T11:00") && !h.time.endsWith("T14:00"));
    const r = scoreDay({ ...day, hours }, MARINE_OK);
    // 09-10 (2), 12-13 (2), 15-17 (3) → the best run is 15-17
    expect(r.result?.bestWindow).toEqual({ start: "2026-12-12T15:00", end: "2026-12-12T17:00" });
  });
  it("on a tie the longer run wins", () => {
    const r = scoreDay(makeDay(), MARINE_OK);
    expect(r.result?.bestWindow).toEqual({ start: "2026-12-12T09:00", end: "2026-12-12T17:00" });
  });
  it("the best window is a peak run of at least 3 hours, not one lucky hour", () => {
    const d = makeDay((i) => (i >= 9 && i <= 11 ? {} : { precipProb: 70 }));
    expect(scoreDay(d, MARINE_OK).result?.bestWindow).toEqual({ start: "2026-12-12T09:00", end: "2026-12-12T11:00" });
  });
  it("notBefore makes today look forward", () => {
    const d = makeDay((i) => (i < 13 ? {} : { precipProb: 40 }));
    const all = scoreDay(d, MARINE_OK).result;
    const later = scoreDay(d, MARINE_OK, { notBefore: "2026-12-12T13:00" });
    expect(all?.bestWindow.start).toBe("2026-12-12T09:00");
    expect(later.hours[0]?.time).toBe("2026-12-12T13:00");
    expect(later.result?.bestWindow.start).toBe("2026-12-12T13:00");
    expect(later.result?.score).toBeLessThan(all?.score ?? 0);
  });
});

describe("localNowHour", () => {
  it.each([
    ["2026-12-15T19:30:00Z", "2026-12-15T14:00"],
    ["2026-12-15T05:10:00Z", "2026-12-15T00:00"], // midnight must not come out as 24
    ["2026-07-15T17:59:00Z", "2026-07-15T13:00"], // EDT
    ["2026-11-01T05:30:00Z", "2026-11-01T01:00"], // 01:30 EDT, before the switch
    ["2026-11-01T06:30:00Z", "2026-11-01T01:00"], // 01:30 EST, after the switch
  ])("%s → %s", (iso, expected) => expect(localNowHour(Date.parse(iso))).toBe(expected));
});

describe("reasons[] (user-facing numbers, pinned)", () => {
  it("good morning, rain likely after 1 pm", () => {
    const d = scoreDay(makeDay((i) => (i >= 13 ? { precipProb: 60 } : {})), MARINE_OK);
    expect(d.result?.bestWindow).toEqual({ start: "2026-12-12T09:00", end: "2026-12-12T12:00" });
    expect(d.result?.score).toBe(100);
    expect(d.result?.reasons).toEqual([
      { factor: "rain", value: 60, subScore: 0.167, from: "2026-12-12T13:00" },
      { factor: "air", value: 84, subScore: 1, from: null },
      { factor: "wind", value: 6, subScore: 1, from: null },
      { factor: "waves", value: 1, subScore: 1, from: null },
      { factor: "water", value: 82, subScore: 1, from: null },
      { factor: "sky", value: 20, subScore: 1, from: null },
    ]);
  });
  it("a windy, cloudy day lists the worst factor first", () => {
    const d = scoreDay(makeDay(() => ({ windMph: 20, cloud: 70 })), MARINE_OK);
    expect(d.result?.reasons.slice(0, 2)).toEqual([
      { factor: "wind", value: 20, subScore: 0.143, from: null },
      { factor: "sky", value: 70, subScore: 0.333, from: null },
    ]);
  });
  it("no reason for waves or water when marine is missing", () => {
    const d = scoreDay(makeDay(() => ({ waveFt: null, waterF: null })), MARINE_MISSING);
    expect(d.result?.reasons.map((r) => r.factor).sort()).toEqual(["air", "rain", "sky", "wind"]);
  });
});

describe("recorded responses", () => {
  const beaches = parseBeaches(JSON.parse(readFileSync(new URL("../../../public/data/beaches.json", import.meta.url), "utf8")));
  const south = beaches.find((b) => b.id === "south-beach")!;

  it("a real 5-day Miami Beach forecast scores every day inside the window", () => {
    const f = normaliseForecast(fixture("forecast-south-beach.json"), fixture("marine-south-beach.json"), south, "2026-12-15T12:00:00.000Z");
    const scored = scoreForecast(f);
    expect(scored).toHaveLength(5);
    for (const day of scored) {
      expect(day.result).not.toBeNull();
      expect(day.result?.score).toBeGreaterThanOrEqual(0);
      expect(day.result?.score).toBeLessThanOrEqual(100);
      for (const h of day.hours) {
        expect(h.time >= `${day.date}T09:00` && h.time < `${day.date}T18:00`).toBe(true);
      }
    }
  });

  it("DST end 2026-11-01: the response has one fixed UTC offset, so the window logic stays consistent on all three days", () => {
    const f = normaliseForecast(fixture("forecast-dst-2026-11-01.json"), null, south, "2026-11-02T12:00:00.000Z");
    expect(f.days.map((d) => d.date)).toEqual(["2026-10-31", "2026-11-01", "2026-11-02"]);
    const scored = scoreForecast(f);
    for (const day of scored) {
      expect(day.result).not.toBeNull();
      expect(day.hours).toHaveLength(9); // 09:00-17:00 labels on every day, no duplicate or missing hour
      expect(kinds(day.result)).toContain("marine_missing");
    }
  });

  it("the thunder rule on a real forecast shape: force a thunderstorm code at 2 pm", () => {
    const f = normaliseForecast(fixture("forecast-south-beach.json"), fixture("marine-south-beach.json"), south, "x");
    const day = f.days[1]!;
    const hours = day.hours.map((h) => (h.time.endsWith("T14:00") ? { ...h, code: 95 } : h));
    const r = scoreDay({ ...day, hours }, f.marine);
    expect(r.hours.find((h) => h.time.endsWith("T14:00"))?.score).toBeLessThanOrEqual(15);
    expect(kinds(r.result)).toContain("thunder");
  });
});

describe("D-002 wording", () => {
  it("the scoring and API sources never say safe", () => {
    for (const f of ["../../../src/score/score.ts", "../../../src/score/config.ts", "../../../src/api/openMeteo.ts", "../../../src/api/beaches.ts"]) {
      const src = readFileSync(new URL(f, import.meta.url), "utf8")
        .split("\n")
        .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
        .join("\n");
      // comments may quote the rule ("never safe to swim"); no string literal may carry the phrase
      const strings = src.match(/"[^"\n]*"|`[^`\n]*`/g) ?? [];
      expect(strings.filter((s) => /safe/i.test(s))).toEqual([]);
    }
  });
});
