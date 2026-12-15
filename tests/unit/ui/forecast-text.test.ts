// The words of the forecast screen: reasons, advisories, times. Wren's tiers (forecast-flows.md 4.2, 4.3), D-002 wording.
import { describe, expect, it } from "vitest";
import type { Advisory, ScoreResult } from "../../../src/types/forecast.ts";
import { advisoryViews, reasonLines, reasonText, weatherIcon } from "../../../src/ui/forecast/reasons.ts";
import { addDays, agoText, bestWindowText, dayName, hourLabel, todayAtBeach, windowEndLabel } from "../../../src/ui/format.ts";
import { buildModel } from "../../../src/ui/forecast/model.ts";

const result = (over: Partial<ScoreResult>): ScoreResult => ({
  score: 74, label: "Good", bestWindow: { start: "2026-12-15T09:00", end: "2026-12-15T12:00" }, fullDayAvg: 70,
  reasons: [], advisories: [], caps: [], marineUsed: true, ...over,
});

describe("times", () => {
  it("hour labels and the shown end of a window (end is the last hour)", () => {
    expect(hourLabel("2026-12-15T09:00")).toBe("9 am");
    expect(hourLabel("2026-12-15T12:00")).toBe("12 pm");
    expect(hourLabel("2026-12-15T00:00")).toBe("12 am");
    expect(windowEndLabel("2026-12-15T12:00")).toBe("1 pm");
    expect(bestWindowText("2026-12-15T09:00", "2026-12-15T12:00")).toBe("Best 9 am–1 pm");
  });
  it("today is the date at the beach, not on the device", () => {
    expect(todayAtBeach(Date.parse("2026-12-16T03:30:00Z"))).toBe("2026-12-15"); // 10:30 pm in New York
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(dayName("2026-12-15", "2026-12-15")).toBe("Today");
    expect(dayName("2026-12-16", "2026-12-15")).toBe("Tomorrow");
    expect(dayName("2026-12-19", "2026-12-15", "short")).toBe("Sat");
  });
  it("how long ago", () => {
    const now = Date.parse("2026-12-15T15:00:00Z");
    expect(agoText("2026-12-15T14:59:40Z", now)).toBe("just now");
    expect(agoText("2026-12-15T14:55:00Z", now)).toBe("5 min ago");
    expect(agoText("2026-12-15T12:00:00Z", now)).toBe("3 h ago");
  });
});

describe("reasons", () => {
  it("picks the tier from the sub-score", () => {
    expect(reasonText({ factor: "wind", value: 6, subScore: 0.9, from: null })).toBe("Light wind (6 mph)");
    expect(reasonText({ factor: "wind", value: 18, subScore: 0.5, from: null })).toBe("Breezy (18 mph)");
    expect(reasonText({ factor: "wind", value: 30, subScore: 0.1, from: null })).toBe("Strong wind (30 mph)");
    expect(reasonText({ factor: "rain", value: 60, subScore: 0.1, from: "2026-12-15T15:00" })).toBe("Rain likely around 3 pm (60%)");
    expect(reasonText({ factor: "rain", value: 60, subScore: 0.1, from: null })).toBe("Rain likely (60%)");
    expect(reasonText({ factor: "air", value: 95, subScore: 0.2, from: null })).toBe("Hot, feels like 95°F");
    expect(reasonText({ factor: "air", value: 60, subScore: 0.2, from: null })).toBe("Cool air, feels like 60°F");
    expect(reasonText({ factor: "water", value: 90, subScore: 0.5, from: null })).toBe("Very warm water (90°F)");
    expect(reasonText({ factor: "waves", value: 2.46, subScore: 0.9, from: null })).toBe("Small waves (2.5 ft)");
  });
  it("shows at most three lines and puts a gusts cap first", () => {
    const reasons = (["rain", "sky", "air", "wind"] as const).map((factor) => ({ factor, value: 10, subScore: 0.9, from: null }));
    expect(reasonLines(result({ reasons })).length).toBe(3);
    const lines = reasonLines(result({ reasons, caps: ["gusts"] }));
    expect(lines[0]?.text).toBe("Strong gusts lower the score.");
    expect(lines.length).toBe(3);
  });
});

describe("advisories", () => {
  const all: Advisory[] = [
    { kind: "marine_missing", value: null, from: null }, { kind: "uv", value: 9, from: null }, { kind: "thunder", value: null, from: "2026-12-15T14:00" },
    { kind: "heat", value: 106, from: null }, { kind: "marine_far", value: 19, from: null }, { kind: "surf", value: 7, from: null }, { kind: "fog", value: null, from: null },
  ];
  it("orders thunder first, uses danger, warn and info styles, and tells people to leave the beach", () => {
    const v = advisoryViews(all);
    expect(v.map((a) => a.kind)).toEqual(["thunder", "surf", "heat", "uv", "fog", "marine_far", "marine_missing"]);
    expect(v[0]?.variant).toBe("danger");
    expect(v[0]?.body).toContain("Leave the beach when you hear thunder");
    expect(v.find((a) => a.kind === "uv")?.variant).toBe("warn");
    expect(v.find((a) => a.kind === "marine_far")?.body).toContain("12 miles"); // 19 km
    expect(v.find((a) => a.kind === "marine_missing")?.variant).toBe("info");
  });
  it("never says the water is safe (D-002)", () => {
    const text = advisoryViews(all).map((a) => `${a.title} ${a.body}`).join(" ");
    expect(text).not.toMatch(/\bsafe/i);
  });
  it("extreme UV has its own words", () => {
    expect(advisoryViews([{ kind: "uv", value: 11, from: null }])[0]?.title).toBe("Extreme UV");
  });
  it("weather icons", () => {
    expect([weatherIcon(0), weatherIcon(2), weatherIcon(3), weatherIcon(63), weatherIcon(95), weatherIcon(null)]).toEqual(["sun", "cloud-sun", "cloud", "rain", "storm", "cloud"]);
  });
});

describe("model", () => {
  const hour = (date: string, h: number) => ({
    time: `${date}T${String(h).padStart(2, "0")}:00`, tempF: 80, feelsF: 82, precipProb: 10, precipIn: 0, code: 1, cloud: 20, windMph: 6, gustMph: 10,
    windDirDeg: 90, uv: 5, isDay: 1 as const, waveFt: 2, swellFt: 2, wavePeriodS: 7, waterF: 80,
  });
  const day = (date: string) => ({
    date, sunrise: `${date}T07:00`, sunset: `${date}T17:30`, uvMax: 6, tempMaxF: 82, precipProbMax: 10, code: 1,
    hours: Array.from({ length: 24 }, (_, h) => hour(date, h)),
  });
  const forecast = { beachId: "x", fetchedAt: "2026-12-15T14:00:00Z", marine: { state: "ok" as const, cellLat: 0, cellLon: 0, distanceKm: 1 }, days: ["2026-12-15", "2026-12-16", "2026-12-17"].map(day) };

  it("defaults to today in the morning", () => {
    const m = buildModel(forecast, Date.parse("2026-12-15T14:00:00Z")); // 9 am in Miami
    expect(m.defaultDate).toBe("2026-12-15");
    expect(m.afterHours).toBe(false);
    expect(m.entries).toHaveLength(3);
  });
  it("shows tomorrow once today's beach hours are over", () => {
    const m = buildModel(forecast, Date.parse("2026-12-16T00:30:00Z")); // 7:30 pm in Miami
    expect(m.afterHours).toBe(true);
    expect(m.defaultDate).toBe("2026-12-16");
  });
  it("drops days that are already over (a forecast saved yesterday)", () => {
    const m = buildModel(forecast, Date.parse("2026-12-16T14:00:00Z"));
    expect(m.entries.map((e) => e.date)).toEqual(["2026-12-16", "2026-12-17"]);
  });
});
