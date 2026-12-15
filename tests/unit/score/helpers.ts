import type { DayForecast, HourlyPoint } from "../../../src/types/forecast.ts";

export const hour = (time: string, o: Partial<HourlyPoint> = {}): HourlyPoint => ({
  time, tempF: 84, feelsF: 84, precipProb: 10, precipIn: 0, code: 1, cloud: 20, windMph: 6, gustMph: 12,
  windDirDeg: 90, uv: 6, isDay: 1, waveFt: 1, swellFt: 0.8, wavePeriodS: 7, waterF: 82, ...o,
});

const hh = (i: number) => String(i).padStart(2, "0");

/**
 * A full local day of 24 hours (00-23). Daylight hours 07-17 have is_day = 1, sunrise 06:59, sunset 17:28 (mid-December Miami).
 * `f(i)` overrides hour i (0-23).
 */
export function makeDay(
  f: (i: number) => Partial<HourlyPoint> = () => ({}),
  date = "2026-12-12",
  extra: Partial<DayForecast> = {},
): DayForecast {
  return {
    date, sunrise: `${date}T06:59`, sunset: `${date}T17:28`, uvMax: 8, tempMaxF: 84, precipProbMax: 10, code: 1,
    hours: Array.from({ length: 24 }, (_, i) => hour(`${date}T${hh(i)}:00`, { isDay: i >= 7 && i <= 17 ? 1 : 0, ...f(i) })),
    ...extra,
  };
}

export const MARINE_OK = { state: "ok", cellLat: 25.79, cellLon: -80.125, distanceKm: 1.4 } as const;
export const MARINE_FAR = { state: "far", cellLat: 25.9583, cellLon: -80.0417, distanceKm: 19 } as const;
export const MARINE_MISSING = { state: "missing" } as const;
