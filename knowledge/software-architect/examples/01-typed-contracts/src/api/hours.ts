import type { Hour } from "../types/contracts.ts";

/** Open-Meteo parallel arrays → Hour[]. With noUncheckedIndexedAccess every [i] may be undefined. */
export function zipHours(
  f: { time: string[]; temperature_2m: number[]; wind_speed_10m: number[]; wind_gusts_10m: number[];
       precipitation_probability: number[]; uv_index: number[]; weather_code: number[] },
  m: { time: string[]; wave_height: (number | null)[] } | null,
): Hour[] {
  const waveAt = new Map<string, number | null>();
  if (m) m.time.forEach((t, j) => waveAt.set(t, m.wave_height[j] ?? null));
  const out: Hour[] = [];
  for (let i = 0; i < f.time.length; i++) {
    const time = f.time[i], airF = f.temperature_2m[i], windMph = f.wind_speed_10m[i], gustMph = f.wind_gusts_10m[i];
    const rainPct = f.precipitation_probability[i], uv = f.uv_index[i], code = f.weather_code[i];
    if (time === undefined || airF === undefined || windMph === undefined || gustMph === undefined ||
        rainPct === undefined || uv === undefined || code === undefined) continue; // ragged arrays: skip, don't guess
    out.push({ time, airF, windMph, gustMph, rainPct, uv, code, waveFt: waveAt.get(time) ?? null });
  }
  return out;
}
