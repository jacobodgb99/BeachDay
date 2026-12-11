// Run: node run.ts            (uses the recorded fixtures)
//      node run.ts --live     (calls Open-Meteo; falls back to fixtures on 429/network error)
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { forecastUrl, marineUrl, parseForecast, parseMarine, type Beach } from "./openmeteo.ts";

const beaches: Beach[] = [
  { id: "miami-beach", name: "Miami Beach", lat: 25.79, lon: -80.13, marineLat: 25.79, marineLon: -80.12 },
  { id: "fort-lauderdale", name: "Fort Lauderdale", lat: 26.12, lon: -80.10, marineLat: 26.12, marineLon: -80.09 },
];
const fixture = (n: string) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), "utf8"));

async function get(url: string, name: string) {
  if (!process.argv.includes("--live")) return fixture(name);
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    console.log(`${name}: HTTP ${res.status}, X-RateLimit-Remaining=${res.headers.get("x-ratelimit-remaining")}, cost=${res.headers.get("x-ratelimit-cost")}`);
    if (res.status === 429) { console.log(`  429 → Retry-After ${res.headers.get("retry-after")} s; using fixture`); return fixture(name); }
    return await res.json();
  } catch (e) { console.log(`  ${name}: ${(e as Error).message}; using fixture`); return fixture(name); }
}

const fUrl = forecastUrl(beaches, 3), mUrl = marineUrl(beaches, 3);
console.log(fUrl, "\n", mUrl);
assert.match(fUrl, /latitude=25.79%2C26.12/);
assert.match(mUrl, /length_unit=imperial/);

const marine = parseMarine(await get(mUrl, "marine"), beaches);
for (const m of marine) console.log(`${m.beachId}: cell ${m.cellLat},${m.cellLon} is ${m.distanceKm} km away${m.far ? " → show distance note" : ""}; first wave ${m.waveFt[0]} ft, water ${m.waterF[0]} °F`);
assert.equal(marine[0]!.far, false);
assert.equal(marine[1]!.far, true, "Fort Lauderdale snaps ~18 km south (see docs/marine-api.md)");

const forecast = parseForecast(await get(fUrl, "forecast"), beaches);
for (const f of forecast) console.log(`${f.beachId}: ${f.time.length} hours from ${f.time[0]} (UTC offset ${f.utcOffsetSeconds / 3600} h), sunrise ${f.sunrise[0]}`);
assert.equal(forecast.length, 2);
assert.equal(forecast[0]!.utcOffsetSeconds, -18000);  // EST in December
console.log("OK");
