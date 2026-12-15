// Open-Meteo route mocks. Prefers the recorded responses in tests/fixtures/ (Isobel records them by hand, never in CI) and
// falls back to a deterministic synthetic response of the same shape, so the e2e suite runs before the fixtures exist.
// Recorded files are recognised by CONTENT, not by name: an object with hourly.wind_gusts_10m is a forecast, one with
// hourly.wave_height is a marine response, and an array is a multi-location response.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { BrowserContext } from "@playwright/test";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- fixture JSON, narrowed by shape checks below

const FIXTURE_DIR = resolve(import.meta.dirname, "..", "..", "fixtures");

/** normal = the recorded fixtures when they exist (a real day, any label), else a synthetic fine day; stormy and marineNull are synthetic, except marineNull uses the recorded all-null cell when present. */
export type Scenario = "normal" | "stormy" | "marineNull";

export interface OpenMeteoCall {
  readonly kind: "forecast" | "marine" | "geocoding";
  readonly url: string;
  readonly params: Readonly<Record<string, string>>;
}

export interface OpenMeteoMock {
  scenario: Scenario;
  /** Make the forecast answer HTTP 503 (error state) or 429; null = normal. */
  forecastFails: 503 | 429 | null;
  marineFails: 503 | null;
  readonly calls: OpenMeteoCall[];
  /** "Now" for the page clock: 09:00 in Miami on the first day of the data. */
  readonly now: Date;
  /** True when answers come from recorded fixtures rather than the synthetic builder. */
  readonly recorded: boolean;
}

const walk = (dir: string): string[] =>
  !existsSync(dir)
    ? []
    : readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        return statSync(p).isDirectory() ? walk(p) : p.endsWith(".json") ? [p] : [];
      });

interface Recorded { forecast?: Json; marine?: Json; marineNull?: Json; forecastMulti?: Json[]; marineMulti?: Json[] }

const isForecast = (d: Json) => !!d?.hourly && "wind_gusts_10m" in d.hourly;
const isMarine = (d: Json) => !!d?.hourly && "wave_height" in d.hourly;
const allNull = (d: Json) => Object.entries(d.hourly as Record<string, unknown[]>).every(([k, v]) => k === "time" || (Array.isArray(v) && v.every((x) => x === null)));

/**
 * Isobel's recordings (tests/fixtures/index.json says what each is). Chosen by content, with the plain single-location files
 * preferred over the special ones (a DST week, an all-null marine cell, a far cell), whatever order the names sort in.
 */
function loadRecorded(): Recorded {
  const out: Recorded = {};
  const files = walk(FIXTURE_DIR).sort();
  const special = /dst|error|null|far|fort-lauderdale/i;
  const ordered = [...files.filter((f) => !special.test(f)), ...files.filter((f) => special.test(f))];
  for (const file of ordered) {
    let data: unknown;
    try {
      data = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      continue;
    }
    if (Array.isArray(data) && data.length > 0) {
      if (data.every(isForecast)) out.forecastMulti ??= data as Json[];
      else if (data.every(isMarine)) out.marineMulti ??= data as Json[];
    } else if (data && typeof data === "object") {
      const d = data as Json;
      if (isForecast(d) && !/dst/i.test(file)) out.forecast ??= d;
      else if (isMarine(d)) {
        if (allNull(d)) out.marineNull ??= d;
        else if (!/far|fort-lauderdale/i.test(file)) out.marine ??= d;
      }
    }
  }
  return out;
}

// ---- synthetic builder -------------------------------------------------------------------------------------------------

const TODAY = "2026-12-15"; // pinned "today" for synthetic data (Miami local date)
const DAYS = 7;
const pad = (n: number) => String(n).padStart(2, "0");
const addDays = (date: string, n: number): string => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

function hourly(scenario: Scenario, days: number, base: string): Json {
  const time: string[] = [];
  const v: Record<string, number[]> = {};
  const keys = ["temperature_2m", "apparent_temperature", "precipitation_probability", "precipitation", "weather_code", "cloud_cover", "wind_speed_10m", "wind_gusts_10m", "wind_direction_10m", "uv_index", "is_day"];
  for (const k of keys) v[k] = [];
  for (let d = 0; d < days; d++) {
    for (let h = 0; h < 24; h++) {
      time.push(`${addDays(base, d)}T${pad(h)}:00`);
      const day = h >= 7 && h <= 18;
      const stormy = scenario === "stormy" && d === 0 && h >= 14 && h <= 17;
      v.temperature_2m!.push(day ? 80 : 72);
      v.apparent_temperature!.push(day ? 83 : 72);
      v.precipitation_probability!.push(stormy ? 80 : 10);
      v.precipitation!.push(stormy ? 0.2 : 0);
      v.weather_code!.push(stormy ? 95 : 1);
      v.cloud_cover!.push(stormy ? 90 : 20);
      v.wind_speed_10m!.push(stormy ? 18 : 6);
      v.wind_gusts_10m!.push(stormy ? 38 : 10);
      v.wind_direction_10m!.push(90);
      v.uv_index!.push(day ? (h === 12 ? 7 : 4) : 0);
      v.is_day!.push(day ? 1 : 0);
    }
  }
  return { time, ...v };
}

export function syntheticForecast(lat: number, lon: number, scenario: Scenario, base: string): Json {
  const days = Array.from({ length: DAYS }, (_, i) => addDays(base, i));
  return {
    latitude: lat, longitude: lon, generationtime_ms: 0.5, utc_offset_seconds: -18000, timezone: "America/New_York", timezone_abbreviation: "EST",
    elevation: 2,
    // Open-Meteo's real unit strings (the app rejects a response whose units it does not expect).
    hourly_units: { time: "iso8601", temperature_2m: "°F", apparent_temperature: "°F", precipitation_probability: "%", precipitation: "inch", weather_code: "wmo code", cloud_cover: "%", wind_speed_10m: "mp/h", wind_gusts_10m: "mp/h", wind_direction_10m: "°", uv_index: "", is_day: "" },
    hourly: hourly(scenario, DAYS, base),
    daily_units: { time: "iso8601", sunrise: "iso8601", sunset: "iso8601", uv_index_max: "", temperature_2m_max: "°F", precipitation_probability_max: "%", weather_code: "wmo code" },
    daily: {
      time: days,
      sunrise: days.map((d) => `${d}T07:03`),
      sunset: days.map((d) => `${d}T17:34`),
      uv_index_max: days.map(() => 7),
      temperature_2m_max: days.map(() => 81),
      precipitation_probability_max: days.map((_, i) => (scenario === "stormy" && i === 0 ? 80 : 10)),
      weather_code: days.map((_, i) => (scenario === "stormy" && i === 0 ? 95 : 1)),
    },
  };
}

export function syntheticMarine(lat: number, lon: number, scenario: Scenario, base: string): Json {
  const n = DAYS * 24;
  const fill = (x: number | null) => Array.from({ length: n }, () => x);
  const missing = scenario === "marineNull";
  return {
    latitude: lat, longitude: lon, generationtime_ms: 0.3, utc_offset_seconds: -18000, timezone: "America/New_York", timezone_abbreviation: "EST",
    hourly_units: { time: "iso8601", wave_height: "ft", swell_wave_height: "ft", wave_period: "s", sea_surface_temperature: "°F" },
    hourly: {
      time: hourly("normal", DAYS, base).time,
      wave_height: fill(missing ? null : 1.5),
      swell_wave_height: fill(missing ? null : 1.2),
      wave_period: fill(missing ? null : 7),
      sea_surface_temperature: fill(missing ? null : 79),
    },
  };
}

// ---- the mock ----------------------------------------------------------------------------------------------------------

const split = (s: string | undefined): number[] => (s ?? "").split(",").filter(Boolean).map(Number);

/** Answer `n` locations: a single object for one location, an array for a comma list (Open-Meteo's multi-location shape). */
function shape(items: Json[], n: number): Json | Json[] {
  if (n <= 1) return items[0]!;
  return Array.from({ length: n }, (_, i) => items[i % items.length]!);
}

export async function installOpenMeteo(context: BrowserContext): Promise<OpenMeteoMock> {
  const rec = loadRecorded();
  const recorded = !!(rec.forecast || rec.forecastMulti);
  const firstTime: string | undefined = (rec.forecast ?? rec.forecastMulti?.[0])?.hourly?.time?.[0];
  // Pin "now" to 09:00 Miami on the first day of whichever data answers (recorded or synthetic).
  const day = firstTime ? firstTime.slice(0, 10) : TODAY;
  const offset = "-05:00"; // December; a DST fixture sets its own clock in its own test
  const mock: OpenMeteoMock = {
    scenario: "normal", forecastFails: null, marineFails: null, calls: [],
    now: new Date(`${day}T09:00:00${offset}`), recorded,
  };

  await context.route("https://api.open-meteo.com/v1/forecast?**", (route) => {
    const u = new URL(route.request().url());
    const params = Object.fromEntries(u.searchParams);
    mock.calls.push({ kind: "forecast", url: u.href, params });
    if (mock.forecastFails) return route.fulfill({ status: mock.forecastFails, contentType: "application/json", body: JSON.stringify({ error: true, reason: "e2e failure" }) });
    const lats = split(params.latitude), lons = split(params.longitude);
    const n = Math.max(lats.length, 1);
    const items: Json[] = mock.scenario === "normal" && (rec.forecast || rec.forecastMulti)
      ? (rec.forecast ? [rec.forecast] : rec.forecastMulti!)
      : lats.map((lat, i) => syntheticForecast(lat, lons[i] ?? 0, mock.scenario, day));
    return route.fulfill({ contentType: "application/json", headers: { "x-ratelimit-remaining": "500" }, body: JSON.stringify(shape(items.length ? items : [syntheticForecast(0, 0, mock.scenario, day)], n)) });
  });

  await context.route("https://marine-api.open-meteo.com/v1/marine?**", (route) => {
    const u = new URL(route.request().url());
    const params = Object.fromEntries(u.searchParams);
    mock.calls.push({ kind: "marine", url: u.href, params });
    if (mock.marineFails) return route.fulfill({ status: mock.marineFails, contentType: "application/json", body: JSON.stringify({ error: true, reason: "e2e failure" }) });
    const lats = split(params.latitude), lons = split(params.longitude);
    const n = Math.max(lats.length, 1);
    const recordedMarine = mock.scenario === "marineNull" ? rec.marineNull : mock.scenario === "normal" ? rec.marine : undefined;
    const items: Json[] = recordedMarine || (mock.scenario === "normal" && rec.marineMulti)
      ? (recordedMarine ? [recordedMarine] : rec.marineMulti!)
      : lats.map((lat, i) => syntheticMarine(lat, lons[i] ?? 0, mock.scenario, day));
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(shape(items.length ? items : [syntheticMarine(0, 0, mock.scenario, day)], n)) });
  });

  // The CSP allows the geocoding host; no flow here needs it yet, so it answers "no results" instead of tripping the guard.
  await context.route("https://geocoding-api.open-meteo.com/**", (route) => {
    mock.calls.push({ kind: "geocoding", url: route.request().url(), params: Object.fromEntries(new URL(route.request().url()).searchParams) });
    return route.fulfill({ contentType: "application/json", body: JSON.stringify({ generationtime_ms: 0.1 }) });
  });

  return mock;
}
