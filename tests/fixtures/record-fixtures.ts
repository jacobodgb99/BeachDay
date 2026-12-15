// Records REAL Open-Meteo responses into tests/fixtures/. Run by hand, never in CI (docs: limits-terms-attribution.md):
//   node tests/fixtures/record-fixtures.ts
// Needs Node 22.18+ (type stripping). Costs about 10 rate-limit units. Overwrites the files below and index.json.
import { readFileSync, writeFileSync } from "node:fs";
import { buildForecastUrl, buildMarineUrl } from "../../src/api/openMeteo.ts";
import { parseBeaches } from "../../src/api/beaches.ts";

const here = new URL(".", import.meta.url);
const beaches = parseBeaches(JSON.parse(readFileSync(new URL("../../public/data/beaches.json", import.meta.url), "utf8")));
const pick = (id: string) => {
  const b = beaches.find((x) => x.id === id);
  if (!b) throw new Error(`no beach ${id}`);
  return b;
};
const south = pick("south-beach");
const ftl = pick("fort-lauderdale");

const jobs: Array<{ file: string; why: string; url: string }> = [
  { file: "forecast-south-beach.json", why: "single location, 5 days, the URL the app builds", url: buildForecastUrl([south], 5) },
  { file: "marine-south-beach.json", why: "single location, near cell (about 1.4 km)", url: buildMarineUrl([south], 5) },
  { file: "marine-fort-lauderdale.json", why: "far cell: Fort Lauderdale snaps about 19 km south", url: buildMarineUrl([ftl], 5) },
  { file: "forecast-multi.json", why: "two locations, array response (location_id on item 2)", url: buildForecastUrl([south, ftl], 2) },
  { file: "marine-multi.json", why: "two locations, array response", url: buildMarineUrl([south, ftl], 2) },
  {
    file: "marine-null-land.json",
    why: "all-null marine values: cell_selection=nearest on a land cell (26.125, -80.125)",
    url: `${buildMarineUrl([{ marineLat: 26.125, marineLon: -80.125 }], 3)}&cell_selection=nearest`,
  },
  {
    file: "forecast-dst-2026-11-01.json",
    why: "DST end (2026-11-01 02:00): the API fixes utc_offset_seconds for the whole response",
    url: `${buildForecastUrl([south], 3).replace(/&forecast_days=\d+/, "")}&start_date=2026-10-31&end_date=2026-11-02`,
  },
  {
    file: "forecast-error-400.json",
    why: "HTTP 400 body: there is no rip_current_risk variable (D-002)",
    url: "https://api.open-meteo.com/v1/forecast?latitude=25.78&longitude=-80.13&hourly=rip_current_risk",
  },
];

const index: Record<string, unknown> = {};
for (const j of jobs) {
  const res = await fetch(j.url);
  const text = await res.text();
  writeFileSync(new URL(j.file, here), `${JSON.stringify(JSON.parse(text))}\n`);
  index[j.file] = {
    why: j.why,
    url: j.url,
    status: res.status,
    recordedAt: new Date().toISOString(),
    rateLimit: {
      limit: res.headers.get("x-ratelimit-limit"),
      remaining: res.headers.get("x-ratelimit-remaining"),
      cost: res.headers.get("x-ratelimit-cost"),
    },
  };
  console.log(res.status, j.file, text.length, "bytes");
  await new Promise((r) => setTimeout(r, 500));
}
writeFileSync(new URL("index.json", here), `${JSON.stringify(index, null, 2)}\n`);
