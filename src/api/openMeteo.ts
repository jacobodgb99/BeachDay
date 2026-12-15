// Open-Meteo forecast + marine integration for Beach Day (browser only, D-001).
// Sources: https://open-meteo.com/en/docs and https://open-meteo.com/en/docs/marine-weather-api
// Notes: knowledge/open-meteo-integration-expert/docs/*. Contract: src/types/forecast.ts.
//
// PUBLIC API (what the UI uses)
//   loadForecast(beach, { signal?, days?, timeoutMs?, fetch?, now? }): Promise<BeachForecast>
//       One forecast request plus one marine request in parallel. Imperial units, America/New_York.
//       Marine failure never fails the call: BeachForecast.marine is { state: "missing" } and every
//       marine field is null ("wave data unavailable"; nothing is invented). A forecast failure throws
//       OpenMeteoError (see `kind`: "rate_limited" | "timeout" | "aborted" | "network" | "http" | "bad_response").
//       On "rate_limited" read error.retryAfterSec and show the last cached forecast ("Last updated ...").
//   createForecastCache({ ttlMs?, now?, load? }): { get(beach, opts?) }
//       In-memory cache with in-flight de-duplication. Default TTL 30 min (docs: caching-and-freshness.md).
//       Failed loads are not cached. Use isStale(forecast) for a persisted copy (service worker or storage).
//   forecastCacheKey(beach, days?): string   Stable key containing the full query (variables, days, units).
//   buildForecastUrl(beaches, days?) / buildMarineUrl(beaches, days?)   URL builders (comma lists allowed).
//   normaliseForecast(forecastJson, marineJson | null, beach, fetchedAtIso, locationIndex?): BeachForecast   Pure, for tests.
//   distanceKm(...), FAR_MARINE_KM (10), FORECAST_TTL_MS, isStale(forecast, nowMs?).
//
// RULES
//   - Never call from a Netlify Function (Open-Meteo rate-limits shared cloud IPs; limits are per IP).
//   - Never call from CI; tests use recorded fixtures in tests/fixtures/.
//   - Units are asserted from `hourly_units`. A forecast with unexpected units is rejected (bad_response);
//     marine data with unexpected units is treated as missing, never shown.
//   - Local times stay as the strings Open-Meteo returns. They are never parsed with `new Date()`.
//   - Attribution (CC BY 4.0): the UI must show "Weather data by Open-Meteo.com" with a link.

import type {
  Beach,
  BeachForecast,
  DayForecast,
  HourlyPoint,
  MarineSource,
} from "../types/forecast.ts";

export const FORECAST_ENDPOINT = "https://api.open-meteo.com/v1/forecast";
export const MARINE_ENDPOINT = "https://marine-api.open-meteo.com/v1/marine";
export const TIMEZONE = "America/New_York";

export const HOURLY_FORECAST = [
  "temperature_2m",
  "apparent_temperature",
  "precipitation_probability",
  "precipitation",
  "weather_code",
  "cloud_cover",
  "wind_speed_10m",
  "wind_gusts_10m",
  "wind_direction_10m",
  "uv_index",
  "is_day",
] as const;
export const DAILY_FORECAST = [
  "sunrise",
  "sunset",
  "uv_index_max",
  "temperature_2m_max",
  "precipitation_probability_max",
  "weather_code",
] as const;
export const HOURLY_MARINE = ["wave_height", "swell_wave_height", "wave_period", "sea_surface_temperature"] as const;

/** Forecast API allows 16 days; the marine API allows 8. Beach Day shows 5-7 (doc 01 §2.2). */
export const DEFAULT_DAYS = 5;
export const MAX_DAYS = 7;
/** Doc 01 §2.5: a marine cell further than this from the beach gets a "from ~X km away" note. (product) */
export const FAR_MARINE_KM = 10;
/** Forecast data is fresh for 30 minutes (knowledge/.../caching-and-freshness.md). */
export const FORECAST_TTL_MS = 30 * 60 * 1000;
export const DEFAULT_TIMEOUT_MS = 8000;

type Located = Pick<Beach, "lat" | "lon">;
type MarineLocated = Pick<Beach, "marineLat" | "marineLon">;

function clampDays(days: number): number {
  if (!Number.isFinite(days)) return DEFAULT_DAYS;
  return Math.min(MAX_DAYS, Math.max(1, Math.round(days)));
}

export function buildForecastUrl(beaches: readonly Located[], days: number = DEFAULT_DAYS): string {
  const u = new URL(FORECAST_ENDPOINT);
  u.searchParams.set("latitude", beaches.map((b) => b.lat).join(","));
  u.searchParams.set("longitude", beaches.map((b) => b.lon).join(","));
  u.searchParams.set("hourly", HOURLY_FORECAST.join(","));
  u.searchParams.set("daily", DAILY_FORECAST.join(","));
  u.searchParams.set("timezone", TIMEZONE); // required with `daily`
  u.searchParams.set("forecast_days", String(clampDays(days)));
  u.searchParams.set("temperature_unit", "fahrenheit");
  u.searchParams.set("wind_speed_unit", "mph");
  u.searchParams.set("precipitation_unit", "inch");
  return u.toString();
}

export function buildMarineUrl(beaches: readonly MarineLocated[], days: number = DEFAULT_DAYS): string {
  const u = new URL(MARINE_ENDPOINT);
  u.searchParams.set("latitude", beaches.map((b) => b.marineLat).join(","));
  u.searchParams.set("longitude", beaches.map((b) => b.marineLon).join(","));
  u.searchParams.set("hourly", HOURLY_MARINE.join(","));
  u.searchParams.set("timezone", TIMEZONE); // same timezone as the forecast so `time` strings join
  u.searchParams.set("forecast_days", String(clampDays(days)));
  u.searchParams.set("length_unit", "imperial"); // ft
  u.searchParams.set("temperature_unit", "fahrenheit");
  return u.toString();
}

/** Cache key for one beach: the two full request URLs, so a change of variables, days or units never serves an old shape. */
export function forecastCacheKey(beach: Beach, days: number = DEFAULT_DAYS): string {
  return `${buildForecastUrl([beach], days)} ${buildMarineUrl([beach], days)}`;
}

/** Great-circle distance in km (haversine). */
export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371;
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(bLat - aLat);
  const dLon = r(bLon - aLon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// ─── Errors ─────────────────────────────────────────────────────────────────

export type OpenMeteoErrorKind = "rate_limited" | "timeout" | "aborted" | "network" | "http" | "bad_response";

export class OpenMeteoError extends Error {
  readonly kind: OpenMeteoErrorKind;
  readonly status: number | null;
  /** From the `Retry-After` header on a 429, when present. */
  readonly retryAfterSec: number | null;
  constructor(kind: OpenMeteoErrorKind, message: string, status: number | null = null, retryAfterSec: number | null = null) {
    super(message);
    this.name = "OpenMeteoError";
    this.kind = kind;
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

// ─── Narrowing helpers (no `any`) ───────────────────────────────────────────

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const arr = (v: unknown): unknown[] | null => (Array.isArray(v) ? v : null);

/** Open-Meteo reports errors as `{ "error": true, "reason": "..." }` (HTTP 400, sometimes 200 inside lists). */
function errorReason(json: unknown): string | null {
  if (isObj(json) && json["error"] === true) return typeof json["reason"] === "string" ? json["reason"] : "unknown error";
  return null;
}

/** One object for one location, an array for several. Throws on an error body. */
export function locationItems(json: unknown): Obj[] {
  const reason = errorReason(json);
  if (reason !== null) throw new OpenMeteoError("bad_response", `Open-Meteo: ${reason}`);
  const list = Array.isArray(json) ? json : [json];
  const items: Obj[] = [];
  for (const it of list) {
    if (!isObj(it)) throw new OpenMeteoError("bad_response", "Open-Meteo: unexpected response shape");
    items.push(it);
  }
  return items;
}

// The literal speed unit the API returns for mph is "mp/h" (checked live 2026-12-10).
const MPH_UNITS = new Set(["mp/h", "mph"]);

function unitOf(item: Obj, key: string): string | null {
  const units = item["hourly_units"];
  return isObj(units) ? str(units[key]) : null;
}

function seriesOf(block: Obj, key: string, length: number): unknown[] {
  const a = arr(block[key]);
  return a !== null && a.length === length ? a : new Array<unknown>(length).fill(null);
}

// ─── Marine ─────────────────────────────────────────────────────────────────

interface MarineHour {
  waveFt: number | null;
  swellFt: number | null;
  wavePeriodS: number | null;
  waterF: number | null;
}

interface MarineParsed {
  source: MarineSource;
  byTime: Map<string, MarineHour>;
}

const MISSING_MARINE: MarineParsed = { source: { state: "missing" }, byTime: new Map() };

/** Marine units must be ft and °F, else the data is discarded (never shown with a wrong unit). */
function parseMarine(item: Obj | undefined, beach: Beach): MarineParsed {
  if (item === undefined) return MISSING_MARINE;
  if (unitOf(item, "wave_height") !== "ft" || unitOf(item, "sea_surface_temperature") !== "°F") return MISSING_MARINE;
  const cellLat = num(item["latitude"]);
  const cellLon = num(item["longitude"]);
  const hourly = item["hourly"];
  if (cellLat === null || cellLon === null || !isObj(hourly)) return MISSING_MARINE;
  const times = arr(hourly["time"]);
  if (times === null) return MISSING_MARINE;
  const n = times.length;
  const wave = seriesOf(hourly, "wave_height", n);
  const swell = seriesOf(hourly, "swell_wave_height", n);
  const period = seriesOf(hourly, "wave_period", n);
  const sst = seriesOf(hourly, "sea_surface_temperature", n);
  const byTime = new Map<string, MarineHour>();
  let anyValue = false;
  for (let i = 0; i < n; i++) {
    const t = str(times[i]);
    if (t === null) continue;
    const row: MarineHour = { waveFt: num(wave[i]), swellFt: num(swell[i]), wavePeriodS: num(period[i]), waterF: num(sst[i]) };
    if (row.waveFt !== null || row.waterF !== null) anyValue = true;
    byTime.set(t, row);
  }
  if (!anyValue) return MISSING_MARINE; // every value null: a land cell. Say so instead of guessing.
  const km = Math.round(distanceKm(beach.lat, beach.lon, cellLat, cellLon) * 10) / 10;
  const state = km > FAR_MARINE_KM ? "far" : "ok";
  return { source: { state, cellLat, cellLon, distanceKm: km }, byTime };
}

// ─── Forecast ───────────────────────────────────────────────────────────────

function forecastUnitsOk(item: Obj): boolean {
  const t = unitOf(item, "temperature_2m");
  const a = unitOf(item, "apparent_temperature");
  const w = unitOf(item, "wind_speed_10m");
  const g = unitOf(item, "wind_gusts_10m");
  const p = unitOf(item, "precipitation");
  return t === "°F" && a === "°F" && w !== null && MPH_UNITS.has(w) && g !== null && MPH_UNITS.has(g) && p === "inch";
}

/**
 * Join forecast and marine on `time` and group by local date.
 * An hour missing any forecast value is dropped (never guessed). Marine values stay null when absent.
 * A day whose sunrise or sunset is missing is dropped: its beach window cannot be computed.
 */
export function normaliseForecast(
  forecastJson: unknown,
  marineJson: unknown | null,
  beach: Beach,
  fetchedAt: string,
  locationIndex: number = 0,
): BeachForecast {
  const fc = locationItems(forecastJson)[locationIndex];
  if (fc === undefined) throw new OpenMeteoError("bad_response", "Open-Meteo: location missing in the forecast response");
  if (!forecastUnitsOk(fc)) {
    throw new OpenMeteoError("bad_response", "Open-Meteo: unexpected units (expected °F, mph, inch)");
  }
  const hourly = fc["hourly"];
  const daily = fc["daily"];
  if (!isObj(hourly) || !isObj(daily)) throw new OpenMeteoError("bad_response", "Open-Meteo: missing hourly or daily block");
  const times = arr(hourly["time"]);
  const dTimes = arr(daily["time"]);
  if (times === null || dTimes === null) throw new OpenMeteoError("bad_response", "Open-Meteo: missing time axis");

  let marine: MarineParsed = MISSING_MARINE;
  if (marineJson !== null) {
    try {
      marine = parseMarine(locationItems(marineJson)[locationIndex], beach);
    } catch {
      marine = MISSING_MARINE; // a marine error body is not a forecast failure
    }
  }

  const n = times.length;
  const col = (k: string) => seriesOf(hourly, k, n);
  const temp = col("temperature_2m");
  const feels = col("apparent_temperature");
  const pop = col("precipitation_probability");
  const precip = col("precipitation");
  const code = col("weather_code");
  const cloud = col("cloud_cover");
  const wind = col("wind_speed_10m");
  const gust = col("wind_gusts_10m");
  const dir = col("wind_direction_10m");
  const uv = col("uv_index");
  const isDay = col("is_day");

  const byDate = new Map<string, HourlyPoint[]>();
  for (let i = 0; i < n; i++) {
    const time = str(times[i]);
    const tempF = num(temp[i]);
    const feelsF = num(feels[i]);
    const precipProb = num(pop[i]);
    const precipIn = num(precip[i]);
    const wx = num(code[i]);
    const cloudPct = num(cloud[i]);
    const windMph = num(wind[i]);
    const gustMph = num(gust[i]);
    const windDirDeg = num(dir[i]);
    const uvIdx = num(uv[i]);
    const day = num(isDay[i]);
    if (
      time === null || tempF === null || feelsF === null || precipProb === null || precipIn === null ||
      wx === null || cloudPct === null || windMph === null || gustMph === null || windDirDeg === null ||
      uvIdx === null || (day !== 0 && day !== 1)
    ) {
      continue; // drop the hour; the window logic treats the gap as a break in the run
    }
    const m = marine.byTime.get(time);
    const point: HourlyPoint = {
      time, tempF, feelsF, precipProb, precipIn, code: wx, cloud: cloudPct, windMph, gustMph, windDirDeg,
      uv: uvIdx, isDay: day,
      waveFt: m?.waveFt ?? null,
      swellFt: m?.swellFt ?? null,
      wavePeriodS: m?.wavePeriodS ?? null,
      waterF: m?.waterF ?? null,
    };
    const date = time.slice(0, 10);
    const list = byDate.get(date);
    if (list === undefined) byDate.set(date, [point]);
    else list.push(point);
  }

  const dn = dTimes.length;
  const dcol = (k: string) => seriesOf(daily, k, dn);
  const sunrise = dcol("sunrise");
  const sunset = dcol("sunset");
  const uvMax = dcol("uv_index_max");
  const tMax = dcol("temperature_2m_max");
  const pMax = dcol("precipitation_probability_max");
  const dCode = dcol("weather_code");
  const days: DayForecast[] = [];
  for (let i = 0; i < dn; i++) {
    const date = str(dTimes[i]);
    const rise = str(sunrise[i]);
    const set = str(sunset[i]);
    if (date === null || rise === null || set === null) continue;
    days.push({
      date, sunrise: rise, sunset: set,
      uvMax: num(uvMax[i]), tempMaxF: num(tMax[i]), precipProbMax: num(pMax[i]), code: num(dCode[i]),
      hours: byDate.get(date) ?? [],
    });
  }
  if (days.length === 0) throw new OpenMeteoError("bad_response", "Open-Meteo: no usable days in the response");

  return { beachId: beach.id, fetchedAt, marine: marine.source, days };
}

// ─── Fetching ───────────────────────────────────────────────────────────────

export interface LoadOptions {
  /** Cancel from the caller (for example when the user picks another beach). */
  signal?: AbortSignal;
  /** 1-7, default 5. */
  days?: number;
  /** Per request, default 8000 ms. */
  timeoutMs?: number;
  /** Injected for tests; defaults to the global fetch. */
  fetch?: typeof fetch;
  /** Injected for tests: ms since epoch. */
  now?: () => number;
}

/** GET JSON with a timeout and caller cancellation. Throws OpenMeteoError. */
async function getJson(url: string, opts: LoadOptions): Promise<unknown> {
  const doFetch = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const caller = opts.signal;
  const onCallerAbort = () => controller.abort();
  if (caller) {
    if (caller.aborted) controller.abort();
    else caller.addEventListener("abort", onCallerAbort, { once: true });
  }
  try {
    let res: Response;
    try {
      res = await doFetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
    } catch (e) {
      if (timedOut) throw new OpenMeteoError("timeout", "Open-Meteo did not answer in time");
      if (caller?.aborted || (e instanceof DOMException && e.name === "AbortError")) {
        throw new OpenMeteoError("aborted", "Request cancelled");
      }
      throw new OpenMeteoError("network", "Could not reach Open-Meteo");
    }
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    if (res.status === 429) {
      const ra = Number(res.headers.get("Retry-After"));
      throw new OpenMeteoError("rate_limited", "Open-Meteo rate limit reached", 429, Number.isFinite(ra) && ra > 0 ? ra : null);
    }
    if (!res.ok) {
      const reason = errorReason(body);
      throw new OpenMeteoError("http", `Open-Meteo HTTP ${res.status}${reason ? `: ${reason}` : ""}`, res.status);
    }
    if (body === null) throw new OpenMeteoError("bad_response", "Open-Meteo returned no JSON");
    return body;
  } catch (e) {
    if (timedOut && !(e instanceof OpenMeteoError)) throw new OpenMeteoError("timeout", "Open-Meteo did not answer in time");
    throw e;
  } finally {
    clearTimeout(timer);
    caller?.removeEventListener("abort", onCallerAbort);
  }
}

/**
 * Load the forecast and the marine data for one beach. The forecast must succeed; marine may fail
 * (then `marine` is { state: "missing" } and the score drops waves and water).
 */
export async function loadForecast(beach: Beach, opts: LoadOptions = {}): Promise<BeachForecast> {
  const days = clampDays(opts.days ?? DEFAULT_DAYS);
  const forecastP = getJson(buildForecastUrl([beach], days), opts);
  const marineP: Promise<unknown | null> = getJson(buildMarineUrl([beach], days), opts).catch((e: unknown) => {
    if (e instanceof OpenMeteoError && e.kind === "aborted") throw e; // the caller left: stop everything
    return null;
  });
  const [forecastJson, marineJson] = await Promise.all([forecastP, marineP]);
  const nowMs = (opts.now ?? Date.now)();
  return normaliseForecast(forecastJson, marineJson, beach, new Date(nowMs).toISOString());
}

// ─── Freshness and an in-memory cache ───────────────────────────────────────

/** True when the forecast is older than the TTL (default 30 minutes). `fetchedAt` is a UTC instant. */
export function isStale(forecast: Pick<BeachForecast, "fetchedAt">, nowMs: number = Date.now(), ttlMs: number = FORECAST_TTL_MS): boolean {
  const t = Date.parse(forecast.fetchedAt);
  return !Number.isFinite(t) || nowMs - t > ttlMs;
}

export interface ForecastCacheOptions {
  ttlMs?: number;
  now?: () => number;
  load?: (beach: Beach, opts: LoadOptions) => Promise<BeachForecast>;
}

/** Memory cache per beach and day count, with one in-flight request shared by concurrent callers. */
export function createForecastCache(options: ForecastCacheOptions = {}) {
  const ttl = options.ttlMs ?? FORECAST_TTL_MS;
  const now = options.now ?? Date.now;
  const load = options.load ?? loadForecast;
  const done = new Map<string, BeachForecast>();
  const inflight = new Map<string, Promise<BeachForecast>>();
  return {
    async get(beach: Beach, opts: LoadOptions = {}): Promise<BeachForecast> {
      const key = forecastCacheKey(beach, opts.days);
      const hit = done.get(key);
      if (hit !== undefined && !isStale(hit, now(), ttl)) return hit;
      const pending = inflight.get(key);
      if (pending !== undefined) return pending;
      const p = load(beach, opts)
        .then((f) => {
          done.set(key, f);
          return f;
        })
        .finally(() => inflight.delete(key));
      inflight.set(key, p);
      return p;
    },
    /** The last good copy even if stale, for "Last updated ..." when a refresh fails. */
    peek(beach: Beach, days?: number): BeachForecast | undefined {
      return done.get(forecastCacheKey(beach, days));
    },
    clear(): void {
      done.clear();
      inflight.clear();
    },
  };
}
