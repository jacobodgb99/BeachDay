// Build Open-Meteo forecast + marine URLs for Beach Day and normalise the responses.
// Source of every parameter and variable name: https://open-meteo.com/en/docs and
// https://open-meteo.com/en/docs/marine-weather-api

export interface Beach {
  id: string; name: string;
  lat: number; lon: number;            // the beach itself (forecast API, cell_selection=land default)
  marineLat: number; marineLon: number; // a checked point just offshore (marine API, cell_selection=sea default)
}

export const HOURLY_FORECAST = [
  "temperature_2m", "apparent_temperature", "precipitation_probability", "weather_code",
  "cloud_cover", "wind_speed_10m", "wind_gusts_10m", "uv_index", "is_day",
] as const;
export const HOURLY_MARINE = ["wave_height", "swell_wave_height", "wave_period", "sea_surface_temperature"] as const;
const TZ = "America/New_York";

export function forecastUrl(beaches: Beach[], days = 5): string {
  const u = new URL("https://api.open-meteo.com/v1/forecast");
  u.searchParams.set("latitude", beaches.map(b => b.lat).join(","));    // comma list → array response
  u.searchParams.set("longitude", beaches.map(b => b.lon).join(","));
  u.searchParams.set("hourly", HOURLY_FORECAST.join(","));
  u.searchParams.set("daily", "sunrise,sunset,uv_index_max");
  u.searchParams.set("timezone", TZ);                                    // required with daily
  u.searchParams.set("forecast_days", String(Math.min(days, 16)));
  u.searchParams.set("temperature_unit", "fahrenheit");
  u.searchParams.set("wind_speed_unit", "mph");
  u.searchParams.set("precipitation_unit", "inch");
  return u.toString();
}

export function marineUrl(beaches: Beach[], days = 5): string {
  const u = new URL("https://marine-api.open-meteo.com/v1/marine");
  u.searchParams.set("latitude", beaches.map(b => b.marineLat).join(","));
  u.searchParams.set("longitude", beaches.map(b => b.marineLon).join(","));
  u.searchParams.set("hourly", HOURLY_MARINE.join(","));
  u.searchParams.set("timezone", TZ);
  u.searchParams.set("forecast_days", String(Math.min(days, 7)));       // marine max is 8; we use ≤ 7
  u.searchParams.set("length_unit", "imperial");                         // ft
  u.searchParams.set("temperature_unit", "fahrenheit");
  return u.toString();
}

/** Great-circle distance in km (haversine). */
export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371, r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(bLat - aLat), dLon = r(bLon - aLon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export interface MarineSeries {
  beachId: string; cellLat: number; cellLon: number; distanceKm: number; far: boolean;
  time: string[]; waveFt: (number | null)[]; waterF: (number | null)[];
}

type OMError = { error: true; reason: string };
// The API returns one object for one location and an array for several.
const asList = <T>(json: T | T[]): T[] => (Array.isArray(json) ? json : [json]);

export function parseMarine(json: unknown, beaches: Beach[]): MarineSeries[] {
  if ((json as OMError)?.error) throw new Error(`Open-Meteo: ${(json as OMError).reason}`);
  const items = asList(json as any);
  if (items.length !== beaches.length) throw new Error("location count mismatch");
  return items.map((it: any, i: number) => {
    const b = beaches[i]!;
    if (it.hourly_units.wave_height !== "ft") throw new Error("expected ft (length_unit=imperial)");
    if (it.hourly_units.sea_surface_temperature !== "°F") throw new Error("expected °F");
    const d = distanceKm(b.lat, b.lon, it.latitude, it.longitude);
    return {
      beachId: b.id, cellLat: it.latitude, cellLon: it.longitude,
      distanceKm: Math.round(d * 10) / 10, far: d > 10,               // show "marine data from ~X km away"
      time: it.hourly.time, waveFt: it.hourly.wave_height, waterF: it.hourly.sea_surface_temperature,
    };
  });
}

export interface ForecastSeries {
  beachId: string; utcOffsetSeconds: number; time: string[];
  hourly: Record<(typeof HOURLY_FORECAST)[number], (number | null)[]>;
  sunrise: string[]; sunset: string[];
}

export function parseForecast(json: unknown, beaches: Beach[]): ForecastSeries[] {
  if ((json as OMError)?.error) throw new Error(`Open-Meteo: ${(json as OMError).reason}`);
  return asList(json as any).map((it: any, i: number) => {
    if (it.hourly_units.temperature_2m !== "°F") throw new Error("expected °F");
    if (it.hourly_units.wind_speed_10m !== "mp/h") throw new Error("expected mp/h");
    const hourly = Object.fromEntries(HOURLY_FORECAST.map(k => [k, it.hourly[k]])) as ForecastSeries["hourly"];
    return { beachId: beaches[i]!.id, utcOffsetSeconds: it.utc_offset_seconds, time: it.hourly.time,
             hourly, sunrise: it.daily.sunrise, sunset: it.daily.sunset };
  });
}
