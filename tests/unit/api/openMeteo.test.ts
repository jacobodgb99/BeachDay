// Unit tests for src/api (URL builders, normalisation, null handling, fetch behaviour, cache). No live calls.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseBeaches, isNwsUrl, loadBeaches } from "../../../src/api/beaches.ts";
import {
  DAILY_FORECAST, FAR_MARINE_KM, HOURLY_FORECAST, HOURLY_MARINE, OpenMeteoError, buildForecastUrl, buildMarineUrl,
  createForecastCache, distanceKm, forecastCacheKey, isStale, loadForecast, locationItems, normaliseForecast,
} from "../../../src/api/openMeteo.ts";
import type { Beach } from "../../../src/types/forecast.ts";

const read = (name: string): string => readFileSync(new URL(`../../fixtures/${name}`, import.meta.url), "utf8");
const fixture = (name: string): unknown => JSON.parse(read(name));
const beaches = parseBeaches(JSON.parse(readFileSync(new URL("../../../public/data/beaches.json", import.meta.url), "utf8")));
const byId = (id: string): Beach => {
  const b = beaches.find((x) => x.id === id);
  if (!b) throw new Error(id);
  return b;
};
const south = byId("south-beach");
const ftl = byId("fort-lauderdale");
const NOW = "2026-12-15T12:00:00.000Z";

describe("URL builders", () => {
  it("forecast: variables, units, timezone, days", () => {
    const u = new URL(buildForecastUrl([south], 5));
    expect(u.origin + u.pathname).toBe("https://api.open-meteo.com/v1/forecast");
    const p = u.searchParams;
    expect(p.get("latitude")).toBe("25.78");
    expect(p.get("longitude")).toBe("-80.13");
    expect(p.get("hourly")).toBe(
      "temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m,wind_direction_10m,uv_index,is_day",
    );
    expect(p.get("daily")).toBe("sunrise,sunset,uv_index_max,temperature_2m_max,precipitation_probability_max,weather_code");
    expect(p.get("timezone")).toBe("America/New_York");
    expect(p.get("temperature_unit")).toBe("fahrenheit");
    expect(p.get("wind_speed_unit")).toBe("mph");
    expect(p.get("precipitation_unit")).toBe("inch");
    expect(p.get("forecast_days")).toBe("5");
    expect(p.get("cell_selection")).toBeNull(); // forecast default (land) is what we want
  });
  it("marine: uses marineLat/marineLon, ft and °F, same timezone", () => {
    const u = new URL(buildMarineUrl([south], 5));
    expect(u.origin + u.pathname).toBe("https://marine-api.open-meteo.com/v1/marine");
    const p = u.searchParams;
    expect(p.get("latitude")).toBe("25.7917");
    expect(p.get("longitude")).toBe("-80.125");
    expect(p.get("hourly")).toBe("wave_height,swell_wave_height,wave_period,sea_surface_temperature");
    expect(p.get("length_unit")).toBe("imperial");
    expect(p.get("temperature_unit")).toBe("fahrenheit");
    expect(p.get("timezone")).toBe("America/New_York");
    expect(p.get("forecast_days")).toBe("5");
  });
  it("comma lists for several beaches, in order", () => {
    const f = new URL(buildForecastUrl([south, ftl], 2)).searchParams;
    expect(f.get("latitude")).toBe("25.78,26.12");
    expect(f.get("longitude")).toBe("-80.13,-80.104");
    const m = new URL(buildMarineUrl([south, ftl], 2)).searchParams;
    expect(m.get("latitude")).toBe("25.7917,25.9583");
  });
  it("days are clamped to 1-7 (marine allows 8, we stay at 7)", () => {
    expect(new URL(buildForecastUrl([south], 16)).searchParams.get("forecast_days")).toBe("7");
    expect(new URL(buildMarineUrl([south], 0)).searchParams.get("forecast_days")).toBe("1");
    expect(new URL(buildMarineUrl([south], Number.NaN)).searchParams.get("forecast_days")).toBe("5");
  });
  it("there is no rip-current variable (D-002)", () => {
    const all = [...HOURLY_FORECAST, ...DAILY_FORECAST, ...HOURLY_MARINE].join(",");
    expect(all).not.toMatch(/rip/);
  });
  it("cache key contains the whole query", () => {
    expect(forecastCacheKey(south, 5)).toContain("forecast_days=5");
    expect(forecastCacheKey(south, 5)).not.toBe(forecastCacheKey(south, 6));
    expect(forecastCacheKey(south, 5)).not.toBe(forecastCacheKey(ftl, 5));
  });
});

describe("distanceKm", () => {
  it("matches the checked cells", () => {
    expect(distanceKm(25.78, -80.13, 25.7917, -80.125)).toBeCloseTo(1.4, 1);
    expect(distanceKm(26.12, -80.104, 25.9583, -80.0417)).toBeCloseTo(19.0, 0);
    expect(distanceKm(0, 0, 0, 0)).toBe(0);
  });
});

describe("normaliseForecast with recorded responses", () => {
  const f = normaliseForecast(fixture("forecast-south-beach.json"), fixture("marine-south-beach.json"), south, NOW);

  it("5 days, 24 hours each, today first, local times untouched", () => {
    expect(f.beachId).toBe("south-beach");
    expect(f.fetchedAt).toBe(NOW);
    expect(f.days).toHaveLength(5);
    expect(f.days[0]?.date).toBe("2026-12-15");
    expect(f.days.every((d) => d.hours.length === 24)).toBe(true);
    expect(f.days[0]?.hours[0]?.time).toBe("2026-12-15T00:00");
    expect(f.days[0]?.sunrise).toMatch(/^2026-12-15T\d\d:\d\d$/);
    expect(f.days[0]?.sunset).toMatch(/^2026-12-15T\d\d:\d\d$/);
  });
  it("marine joined on time, near cell is ok", () => {
    expect(f.marine.state).toBe("ok");
    if (f.marine.state === "ok") {
      expect(f.marine.distanceKm).toBeCloseTo(1.4, 1);
      expect(f.marine.cellLat).toBeCloseTo(25.7917, 3);
    }
    const h = f.days[0]!.hours[12]!;
    expect(h.waveFt).not.toBeNull();
    expect(h.waterF).toBeGreaterThan(60);
    expect(h.waterF).toBeLessThan(95);
    expect(h.wavePeriodS).not.toBeNull();
  });
  it("every normalised value equals the recorded value (units are the ones we asked for)", () => {
    const raw = fixture("forecast-south-beach.json") as { hourly: Record<string, number[]>; hourly_units: Record<string, string> };
    expect(raw.hourly_units["temperature_2m"]).toBe("°F");
    expect(raw.hourly_units["wind_speed_10m"]).toBe("mp/h");
    expect(raw.hourly_units["precipitation"]).toBe("inch");
    const h = f.days[0]!.hours[13]!;
    expect(h.tempF).toBe(raw.hourly["temperature_2m"]![13]);
    expect(h.feelsF).toBe(raw.hourly["apparent_temperature"]![13]);
    expect(h.windMph).toBe(raw.hourly["wind_speed_10m"]![13]);
    expect(h.gustMph).toBe(raw.hourly["wind_gusts_10m"]![13]);
    expect(h.precipProb).toBe(raw.hourly["precipitation_probability"]![13]);
    expect(h.isDay).toBe(raw.hourly["is_day"]![13]);
    const rawM = fixture("marine-south-beach.json") as { hourly_units: Record<string, string> };
    expect(rawM.hourly_units["wave_height"]).toBe("ft");
    expect(rawM.hourly_units["sea_surface_temperature"]).toBe("°F");
  });
  it("daily values are carried for display", () => {
    const d = f.days[0]!;
    expect(d.uvMax).not.toBeNull();
    expect(d.tempMaxF).not.toBeNull();
    expect(d.precipProbMax).not.toBeNull();
    expect(d.code).not.toBeNull();
  });
});

describe("marine states", () => {
  it("Fort Lauderdale snaps about 19 km south: state far with the distance", () => {
    const m = normaliseForecast(fixture("forecast-multi.json"), fixture("marine-multi.json"), ftl, NOW, 1);
    expect(m.marine.state).toBe("far");
    if (m.marine.state === "far") {
      expect(m.marine.distanceKm).toBeGreaterThan(FAR_MARINE_KM);
      expect(m.marine.distanceKm).toBeCloseTo(19, 0);
      expect(m.marine.cellLat).toBeCloseTo(25.9583, 3);
    }
  });
  it("multi-location: item 0 is Miami Beach and ok", () => {
    const m = normaliseForecast(fixture("forecast-multi.json"), fixture("marine-multi.json"), south, NOW, 0);
    expect(m.marine.state).toBe("ok");
    expect(m.days).toHaveLength(2);
  });
  it("all-null marine values (a land cell) are missing, not zero", () => {
    const f = normaliseForecast(fixture("forecast-south-beach.json"), fixture("marine-null-land.json"), south, NOW);
    expect(f.marine).toEqual({ state: "missing" });
    expect(f.days.flatMap((d) => d.hours).every((h) => h.waveFt === null && h.waterF === null && h.swellFt === null)).toBe(true);
  });
  it("no marine response at all is missing", () => {
    expect(normaliseForecast(fixture("forecast-south-beach.json"), null, south, NOW).marine).toEqual({ state: "missing" });
  });
  it("a marine error body is missing, and does not fail the forecast", () => {
    const f = normaliseForecast(fixture("forecast-south-beach.json"), { error: true, reason: "nope" }, south, NOW);
    expect(f.marine.state).toBe("missing");
    expect(f.days).toHaveLength(5);
  });
  it("marine in metres or °C is discarded, never shown", () => {
    const raw = fixture("marine-south-beach.json") as { hourly_units: Record<string, string> };
    raw.hourly_units["wave_height"] = "m";
    expect(normaliseForecast(fixture("forecast-south-beach.json"), raw, south, NOW).marine.state).toBe("missing");
    const raw2 = fixture("marine-south-beach.json") as { hourly_units: Record<string, string> };
    raw2.hourly_units["sea_surface_temperature"] = "°C";
    expect(normaliseForecast(fixture("forecast-south-beach.json"), raw2, south, NOW).marine.state).toBe("missing");
  });
  it("one marine variable null for some hours stays null for those hours", () => {
    const raw = fixture("marine-south-beach.json") as { hourly: { wave_height: Array<number | null> } };
    raw.hourly.wave_height[12] = null;
    const f = normaliseForecast(fixture("forecast-south-beach.json"), raw, south, NOW);
    expect(f.marine.state).toBe("ok");
    expect(f.days[0]?.hours[12]?.waveFt).toBeNull();
    expect(f.days[0]?.hours[11]?.waveFt).not.toBeNull();
  });
});

describe("forecast errors and gaps", () => {
  it("the recorded HTTP 400 body is rejected with its reason", () => {
    expect(() => normaliseForecast(fixture("forecast-error-400.json"), null, south, NOW)).toThrow(/Open-Meteo: .*rip_current_risk/);
    expect(() => locationItems({ error: true, reason: "x" })).toThrow(OpenMeteoError);
  });
  it("unexpected units are rejected (never guess units)", () => {
    const raw = fixture("forecast-south-beach.json") as { hourly_units: Record<string, string> };
    raw.hourly_units["temperature_2m"] = "°C";
    expect(() => normaliseForecast(raw, null, south, NOW)).toThrow(/units/);
    const raw2 = fixture("forecast-south-beach.json") as { hourly_units: Record<string, string> };
    raw2.hourly_units["wind_speed_10m"] = "km/h";
    expect(() => normaliseForecast(raw2, null, south, NOW)).toThrow(/units/);
  });
  it("an hour with a missing forecast value is dropped, not guessed", () => {
    const raw = fixture("forecast-south-beach.json") as { hourly: { precipitation_probability: Array<number | null> } };
    raw.hourly.precipitation_probability[12] = null;
    const f = normaliseForecast(raw, null, south, NOW);
    expect(f.days[0]?.hours).toHaveLength(23);
    expect(f.days[0]?.hours.some((h) => h.time.endsWith("T12:00"))).toBe(false);
  });
  it("a day without sunrise or sunset is dropped", () => {
    const raw = fixture("forecast-south-beach.json") as { daily: { sunrise: Array<string | null> } };
    raw.daily.sunrise[2] = null;
    expect(normaliseForecast(raw, null, south, NOW).days).toHaveLength(4);
  });
  it("the DST-end fixture keeps three days of 24 hours with one fixed offset", () => {
    const raw = fixture("forecast-dst-2026-11-01.json") as { utc_offset_seconds: number };
    expect(raw.utc_offset_seconds).toBe(-18000);
    const f = normaliseForecast(raw, null, south, NOW);
    expect(f.days.map((d) => [d.date, d.hours.length])).toEqual([["2026-10-31", 24], ["2026-11-01", 24], ["2026-11-02", 24]]);
  });
});

// ─── fetch behaviour (injected fetch, no network) ───────────────────────────

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init });

function fakeFetch(handler: (url: URL, init: RequestInit | undefined) => Response | Promise<Response>) {
  const calls: URL[] = [];
  const fn = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "http://localhost");
    calls.push(url);
    return Promise.resolve(handler(url, init));
  }) as typeof fetch;
  return { fn, calls };
}

const okHandler = (url: URL): Response =>
  url.hostname === "marine-api.open-meteo.com" ? json(fixture("marine-south-beach.json")) : json(fixture("forecast-south-beach.json"));

describe("loadForecast", () => {
  const now = () => Date.parse(NOW);

  it("calls forecast and marine once each and returns the normalised forecast", async () => {
    const { fn, calls } = fakeFetch(okHandler);
    const f = await loadForecast(south, { fetch: fn, now });
    expect(calls.map((c) => c.hostname).sort()).toEqual(["api.open-meteo.com", "marine-api.open-meteo.com"]);
    expect(f.fetchedAt).toBe(NOW);
    expect(f.marine.state).toBe("ok");
    expect(f.days).toHaveLength(5);
  });
  it("marine failure does not fail the forecast: wave data unavailable", async () => {
    for (const marine of [() => new Response("boom", { status: 500 }), () => json({ error: true, reason: "x" }, { status: 400 }), () => { throw new TypeError("offline"); }]) {
      const { fn } = fakeFetch((url) => (url.hostname === "marine-api.open-meteo.com" ? marine() : okHandler(url)));
      const f = await loadForecast(south, { fetch: fn, now });
      expect(f.marine).toEqual({ state: "missing" });
      expect(f.days).toHaveLength(5);
    }
  });
  it("429 on the forecast: rate_limited with Retry-After", async () => {
    const { fn } = fakeFetch((url) =>
      url.hostname === "api.open-meteo.com"
        ? json({ error: true, reason: "Daily API request limit exceeded. Please try again tomorrow." }, { status: 429, headers: { "Retry-After": "183" } })
        : okHandler(url),
    );
    const err = await loadForecast(south, { fetch: fn, now }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(OpenMeteoError);
    expect(err).toMatchObject({ kind: "rate_limited", status: 429, retryAfterSec: 183 });
  });
  it("429 without Retry-After has null retryAfterSec", async () => {
    const { fn } = fakeFetch(() => json({ error: true, reason: "x" }, { status: 429 }));
    await expect(loadForecast(south, { fetch: fn, now })).rejects.toMatchObject({ kind: "rate_limited", retryAfterSec: null });
  });
  it("HTTP 400 carries the reason", async () => {
    const { fn } = fakeFetch((url) => (url.hostname === "api.open-meteo.com" ? new Response(read("forecast-error-400.json"), { status: 400 }) : okHandler(url)));
    await expect(loadForecast(south, { fetch: fn, now })).rejects.toMatchObject({ kind: "http", status: 400, message: expect.stringContaining("rip_current_risk") });
  });
  it("a network failure is kind network", async () => {
    const { fn } = fakeFetch(() => { throw new TypeError("Failed to fetch"); });
    await expect(loadForecast(south, { fetch: fn, now })).rejects.toMatchObject({ kind: "network" });
  });
  it("non-JSON body is bad_response", async () => {
    const { fn } = fakeFetch(() => new Response("<html>", { status: 200 }));
    await expect(loadForecast(south, { fetch: fn, now })).rejects.toMatchObject({ kind: "bad_response" });
  });
  it("times out when the server never answers", async () => {
    const hang = ((_: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_res, rej) => {
        const abort = () => rej(new DOMException("aborted", "AbortError"));
        if (init?.signal?.aborted) abort();
        else init?.signal?.addEventListener("abort", abort);
      })) as typeof fetch;
    await expect(loadForecast(south, { fetch: hang, now, timeoutMs: 20 })).rejects.toMatchObject({ kind: "timeout" });
  });
  it("the caller can cancel (user picked another beach)", async () => {
    const hang = ((_: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_res, rej) => {
        const abort = () => rej(new DOMException("aborted", "AbortError"));
        if (init?.signal?.aborted) abort();
        else init?.signal?.addEventListener("abort", abort);
      })) as typeof fetch;
    const ac = new AbortController();
    const p = loadForecast(south, { fetch: hang, now, signal: ac.signal, timeoutMs: 5000 });
    ac.abort();
    await expect(p).rejects.toMatchObject({ kind: "aborted" });
    const already = new AbortController();
    already.abort();
    await expect(loadForecast(south, { fetch: hang, now, signal: already.signal })).rejects.toMatchObject({ kind: "aborted" });
  });
});

describe("freshness and the in-memory cache", () => {
  const t0 = Date.parse(NOW);
  it("isStale after 30 minutes", () => {
    expect(isStale({ fetchedAt: NOW }, t0 + 29 * 60_000)).toBe(false);
    expect(isStale({ fetchedAt: NOW }, t0 + 31 * 60_000)).toBe(true);
    expect(isStale({ fetchedAt: "garbage" }, t0)).toBe(true);
  });
  it("shares one in-flight request, serves fresh hits, reloads when stale, never caches failures", async () => {
    let clock = t0;
    let loads = 0;
    let fail = false;
    const cache = createForecastCache({
      now: () => clock,
      load: async (b) => {
        loads++;
        if (fail) throw new OpenMeteoError("network", "x");
        return normaliseForecast(fixture("forecast-south-beach.json"), null, b, new Date(clock).toISOString());
      },
    });
    const [a, b] = await Promise.all([cache.get(south), cache.get(south)]);
    expect(a).toBe(b);
    expect(loads).toBe(1);
    clock += 10 * 60_000;
    expect(await cache.get(south)).toBe(a);
    expect(loads).toBe(1);
    clock += 25 * 60_000;
    fail = true;
    await expect(cache.get(south)).rejects.toBeInstanceOf(OpenMeteoError);
    expect(cache.peek(south)).toBe(a); // the last good copy survives for "Last updated ..."
    fail = false;
    const c = await cache.get(south);
    expect(c).not.toBe(a);
    expect(loads).toBe(3);
    await cache.get(ftl);
    expect(loads).toBe(4);
  });
});

describe("beaches.json", () => {
  it("12 South Florida beaches, unique ids, valid NWS links (D-002)", () => {
    expect(beaches).toHaveLength(12);
    expect(new Set(beaches.map((b) => b.id)).size).toBe(12);
    expect(beaches.map((b) => b.id)).toEqual([
      "south-beach", "key-biscayne", "haulover", "hollywood", "fort-lauderdale", "pompano", "boca-raton", "delray", "palm-beach", "jupiter", "naples", "key-west",
    ]);
    for (const b of beaches) {
      expect(isNwsUrl(b.nwsSurfZoneUrl)).toBe(true);
      expect(b.lat).toBeGreaterThan(24);
      expect(b.lat).toBeLessThan(27.5);
      expect(b.lon).toBeLessThan(-79.5);
      expect(b.lon).toBeGreaterThan(-82.5);
      expect(distanceKm(b.lat, b.lon, b.marineLat, b.marineLon)).toBeLessThan(25); // the checked cell, 2026-12-15
    }
  });
  it("Naples is the Gulf beach, the rest Atlantic", () => {
    expect(beaches.filter((b) => b.coast === "gulf").map((b) => b.id)).toEqual(["naples"]);
  });
  it("the marine point of each beach is the grid cell centre that answers for it (a stable request)", () => {
    // checked live on 2026-12-15 (see tests/fixtures/index.json for the recorded cells). Cell centres sit on a 1/12° grid.
    for (const b of beaches) {
      const y = (b.marineLat - 0.0417) * 12;
      expect(Math.abs(y - Math.round(y))).toBeLessThan(0.05);
    }
  });
  it("rejects bad entries", () => {
    const good = JSON.parse(readFileSync(new URL("../../../public/data/beaches.json", import.meta.url), "utf8")) as Array<Record<string, unknown>>;
    const withEntry = (patch: Record<string, unknown>) => [{ ...good[0], ...patch }];
    expect(() => parseBeaches(withEntry({ nwsSurfZoneUrl: "http://www.weather.gov/mfl/" }))).toThrow(/https/);
    expect(() => parseBeaches(withEntry({ nwsSurfZoneUrl: "https://weather.gov.evil.example/x" }))).toThrow(/https/);
    expect(() => parseBeaches(withEntry({ nwsSurfZoneUrl: "javascript:alert(1)" }))).toThrow(/https/);
    expect(() => parseBeaches(withEntry({ coast: "pacific" }))).toThrow(/coast/);
    expect(() => parseBeaches(withEntry({ lat: "25.7" }))).toThrow(/lat/);
    expect(() => parseBeaches(withEntry({ lat: 125 }))).toThrow(/lat/);
    expect(() => parseBeaches(withEntry({ id: "Bad Id" }))).toThrow(/id/);
    expect(() => parseBeaches([good[0], good[0]])).toThrow(/duplicate/);
    expect(() => parseBeaches([])).toThrow();
    expect(() => parseBeaches({})).toThrow();
  });
  it("loadBeaches fetches /data/beaches.json and validates it", async () => {
    const body = readFileSync(new URL("../../../public/data/beaches.json", import.meta.url), "utf8");
    const { fn, calls } = fakeFetch(() => new Response(body, { status: 200 }));
    expect(await loadBeaches({ fetch: fn })).toHaveLength(12);
    expect(calls[0]?.pathname).toBe("/data/beaches.json");
    const bad = fakeFetch(() => new Response("nope", { status: 404 }));
    await expect(loadBeaches({ fetch: bad.fn })).rejects.toThrow(/404/);
  });
});
