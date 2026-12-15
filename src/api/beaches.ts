// Loads and validates public/data/beaches.json (doc 01 §5; D-002).
// `parseBeaches` narrows unknown JSON into Beach[]; a bad entry throws, it is never half-trusted.
// `nwsSurfZoneUrl` is rendered as a link, so it must be https on an NWS or NOAA host.

import type { Beach } from "../types/forecast.ts";

export const BEACHES_URL = "/data/beaches.json";

const ALLOWED_NWS_HOSTS = ["weather.gov", "noaa.gov"];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function fail(index: number, why: string): never {
  throw new Error(`beaches.json entry ${index}: ${why}`);
}

function text(o: Obj, key: string, index: number): string {
  const v = o[key];
  if (typeof v !== "string" || v.length === 0) fail(index, `${key} must be a non-empty string`);
  return v;
}

function coord(o: Obj, key: string, index: number, min: number, max: number): number {
  const v = o[key];
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) fail(index, `${key} must be a number in ${min}..${max}`);
  return v;
}

export function isNwsUrl(value: string): value is `https://${string}` {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && ALLOWED_NWS_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

export function parseBeaches(json: unknown): readonly Beach[] {
  if (!Array.isArray(json) || json.length === 0) throw new Error("beaches.json must be a non-empty array");
  const seen = new Set<string>();
  return json.map((raw: unknown, i: number): Beach => {
    if (!isObj(raw)) return fail(i, "not an object");
    const id = text(raw, "id", i);
    if (!/^[a-z0-9-]+$/.test(id)) fail(i, "id must be lowercase letters, digits and dashes");
    if (seen.has(id)) fail(i, `duplicate id ${id}`);
    seen.add(id);
    const rawCoast = raw["coast"];
    const coast: Beach["coast"] = rawCoast === "atlantic" || rawCoast === "gulf" ? rawCoast : fail(i, 'coast must be "atlantic" or "gulf"');
    const url = text(raw, "nwsSurfZoneUrl", i);
    if (!isNwsUrl(url)) fail(i, "nwsSurfZoneUrl must be https on weather.gov or noaa.gov");
    const notes = raw["notes"];
    const base = {
      id,
      name: text(raw, "name", i),
      county: text(raw, "county", i),
      coast,
      lat: coord(raw, "lat", i, -90, 90),
      lon: coord(raw, "lon", i, -180, 180),
      marineLat: coord(raw, "marineLat", i, -90, 90),
      marineLon: coord(raw, "marineLon", i, -180, 180),
      nwsSurfZoneUrl: url,
    };
    return typeof notes === "string" && notes.length > 0 ? { ...base, notes } : base;
  });
}

export async function loadBeaches(opts: { signal?: AbortSignal; fetch?: typeof fetch } = {}): Promise<readonly Beach[]> {
  const doFetch = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const res = await doFetch(BEACHES_URL, opts.signal ? { signal: opts.signal } : {});
  if (!res.ok) throw new Error(`beaches.json HTTP ${res.status}`);
  return parseBeaches(await res.json());
}
