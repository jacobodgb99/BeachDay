# 01 — Use case, data sources and the "Beach Day" score

> Audience: the agents that will build the forecast UI and the scoring module.
> Researched 2026-12-10 from the official Open-Meteo docs, with live API calls to check the claims (see "Verified by live calls").

## 1. The use case

**Beach Day** answers one question for someone in South Florida: *"Is today (or tomorrow, or Saturday) a good beach day at my beach, and when is the best time to go?"*

Primary user stories:

| # | As a… | I want… | So that… |
|---|---|---|---|
| U1 | beachgoer | to pick a South Florida beach (Miami Beach, Fort Lauderdale, Delray, Jupiter…) | I see conditions for *that* stretch of coast |
| U2 | beachgoer | one clear verdict per day (Great / Good / Fair / Poor) with a 0–100 score | I can decide in two seconds |
| U3 | beachgoer | to see *why* (rain, wind, waves, water temperature, UV) | I trust the verdict and can apply my own preferences |
| U4 | beachgoer | the best time window today (e.g. "best 9 am–1 pm, storms likely after 3 pm") | I avoid South Florida's afternoon thunderstorms |
| U5 | beachgoer | the next few days side by side | I can plan the weekend |
| U6 | phone user | to install it on my home screen and open it offline with the last forecast | it feels like an app |
| U7 | safety-minded user | clear safety advisories (lightning, high surf, extreme UV/heat) and a link to official rip-current info | I don't mistake "nice weather" for "safe to swim" |

Out of scope for v1 (possible later): rip-current forecasts (no Open-Meteo variable, see §6), sargassum seaweed, water quality/bacteria advisories, crowds, parking, tides for shelling.

## 2. Data sources (no API key)

Open-Meteo is free for **non-commercial** use and needs no API key (the `apikey` parameter is "Only required to commercial use", per the forecast and marine docs). The site listing that pointed us here, <https://mcp-api.netlify.app/>, is a "Vibe Coding API Directory" whose guidance is: *"APIs marked No key are safe to call straight from the browser."*

### 2.1 Weather Forecast API

- Endpoint: `https://api.open-meteo.com/v1/forecast`
- `forecast_days` 0–16 (default 7); `past_days` 0–92.
- `timezone` is **required when you request `daily` variables**. Use `America/New_York` (or `auto`). Note: `utc_offset_seconds` is fixed for the whole response, so daylight saving changes inside the range are ignored (docs). Not a problem for a 3–7-day beach forecast, but don't do date math across the March/November switch.
- Units: `temperature_unit=fahrenheit`, `wind_speed_unit=mph` (also `ms`, `kn`), `precipitation_unit=inch`.
- `latitude`/`longitude` accept **comma-separated lists** → one request returns an array, one entry per location (handy for "best beach today" ranking).
- `cell_selection` defaults to `land` for this API.
- Default model is `best_match`. In **North America** it adds **NOAA RRFS** on top of the global ICON/GFS/IFS backbone (15-minutely data available). **Precipitation probability is always derived from ensemble models** (GFS, ICON, ECMWF IFS ensembles; 0.25° ≈ 27 km, 30 members).

Beach-relevant hourly variables (exact names from the docs):

| Variable | Valid time | Unit | Use in scoring |
|---|---|---|---|
| `temperature_2m` | instant | °F with `temperature_unit=fahrenheit` | display |
| `apparent_temperature` | instant | °F | **air comfort** (combines wind chill, humidity, solar radiation) |
| `relative_humidity_2m` | instant | % | optional heat-index calc |
| `precipitation_probability` | preceding hour | % | **rain** (probability of >0.1 mm in the preceding hour) |
| `precipitation` | preceding hour sum | inch | rain amount |
| `weather_code` | instant for cloud/fog, preceding hour for precipitation | WMO code | **thunderstorm detection** (95, 96, 97, 99) and icon |
| `cloud_cover` | instant | % | **sky** |
| `wind_speed_10m` | instant | mph | **wind** |
| `wind_gusts_10m` | preceding hour max | mph | **gust cap** |
| `wind_direction_10m` | instant | ° | onshore/offshore hint (display) |
| `uv_index` / `uv_index_clear_sky` | preceding hour mean | index | **UV advisory** |
| `is_day` | instant | 0/1 | daylight window |
| `visibility` | instant | m | optional (fog) |
| `cape` | instant | J/kg | optional thunderstorm-potential signal |

Daily variables (24 h aggregates of the hourly values): `temperature_2m_max/min`, `apparent_temperature_max`, `precipitation_sum`, `precipitation_hours`, `precipitation_probability_max`, `weather_code` ("the most severe weather condition on a given day"), `sunrise`, `sunset`, `daylight_duration`, `sunshine_duration`, `wind_speed_10m_max`, `wind_gusts_10m_max`, `wind_direction_10m_dominant`, `uv_index_max`, `uv_index_clear_sky_max`.

> **Design note:** daily aggregates cover **24 hours, including the night**. A 3 am shower or a windy night would hurt a daily score. **Score from hourly data limited to the beach window** (see §4), and use daily values only for display (sunrise/sunset, UV max).

WMO weather codes (from the docs): 0 clear sky · 1 mainly clear · 2 partly cloudy · 3 overcast · 45/48 fog · 51/53/55 drizzle · 56/57 freezing drizzle · 61/63/65 rain · 66/67 freezing rain · 71/73/75 snowfall · 77 snow grains · 80/81/82 rain showers · 85/86 snow showers · **95 thunderstorm · 96 thunderstorm with slight hail · 97 heavy thunderstorm · 99 thunderstorm with heavy hail**. The docs note 96/99 only come from models with explicit hail (ICON, UKMO); other models report 95/97. The API returns numbers only; the docs give a JSON mapping to copy into the client.

Errors: HTTP 400 with `{"error": true, "reason": "..."}`.

### 2.2 Marine Weather API

- Endpoint: `https://marine-api.open-meteo.com/v1/marine`
- `forecast_days` 0–8 per the parameter table (the page intro says up to 16; the parameter table says 0–8, default 5). **Use ≤ 7 days.** A request with `forecast_days=10` was accepted in a live test, but don't rely on it.
- `length_unit=imperial` gives wave heights in **ft**; `temperature_unit=fahrenheit` gives sea-surface temperature in °F (both checked live).
- `cell_selection` defaults to **`sea`** here.
- Models (best match): Météo-France MFWAM (0.08° ≈ 8 km, 3-hourly, 10 days), Météo-France SMOC currents/tides, Météo-France SST (0.08°, 6-hourly), ECMWF WAM (9 km, hourly, 15 days), NCEP GFS Wave (0.25° global and 0.16° between 52.5°N and 15°S, hourly, 16 days), DWD EWAM/GWAM.

| Variable | Unit | Use |
|---|---|---|
| `wave_height` | m (ft with `length_unit=imperial`) | **waves**: significant height of the combined sea |
| `wind_wave_height`, `swell_wave_height` | m/ft | choppy vs swell (display) |
| `wave_period`, `swell_wave_period`, `*_peak_period` | s | longer period = more powerful surf |
| `wave_direction` | ° (direction waves come **from**) | display |
| `sea_surface_temperature` | °C (°F with `temperature_unit`) | **water temperature** |
| `ocean_current_velocity` / `_direction` | km/h (mph…) / ° (direction heading **to**) | display only |
| `sea_level_height_msl` | m | tide-ish curve, display only |

Daily: `wave_height_max`, `wind_wave_height_max`, `swell_wave_height_max`, `wave_direction_dominant`, `wave_period_max`, …

**Official caveat (quote):** *"Tides and ocean currents are computed at 0.08° (~8 km) resolution using numerical models. Accuracy at coastal areas is limited. This is not suitable for coastal navigation and does not replace your nautical almanac. Use with caution!"* Sea-level height *"may be completely unreliable further inland"*. The UI must show marine data as an **estimate**.

### 2.3 Geocoding API (optional)

`https://geocoding-api.open-meteo.com/v1/search?name=Delray+Beach&count=5&countryCode=US` returns lat/lon, timezone and population (checked live). For v1 a **curated static list of beaches** is better than free-text search (see §5).

### 2.4 Terms, limits and attribution

From <https://open-meteo.com/en/terms> and the pricing page:

- Free tier: **< 10,000 calls/day, 5,000/hour, 600/minute** (300,000/month), **non-commercial only** (no ads or subscriptions; donations/tip jar OK).
- **Rate limits are per IP address and application.** The terms warn: *"If you are using providers like Vercel, Netlify, Render, or Google Sheets you might be rate-limited earlier then expected."* → **Call Open-Meteo from the browser** (each user has their own IP), not from a Netlify Function. See `03-architecture.md`.
- Responses include `X-RateLimit-Limit: 600`, `X-RateLimit-Remaining`, `X-RateLimit-Cost` (a call with many variables/days counts as more than 1; we saw `1.2`), `X-RateLimit-Window: 60`.
- CORS: `access-control-allow-origin: *` and the rate-limit headers are exposed to browsers (checked live).
- Licence: data is **CC BY 4.0** → the app must show attribution, e.g. "Weather data by [Open-Meteo.com](https://open-meteo.com/)" with a link to the licence, and note that we transform it (the score). Upstream sources include NOAA NCEP, ECMWF, DWD, Météo-France and Copernicus Marine.
- If the app ever shows ads or charges money, it needs a paid plan (`customer-api.open-meteo.com` + `apikey`, which must then live in a Function, not the browser).

### 2.5 Verified by live calls (2026-12-10)

```text
GET https://api.open-meteo.com/v1/forecast?latitude=25.79&longitude=-80.13
    &hourly=temperature_2m,apparent_temperature,precipitation_probability,uv_index,wind_speed_10m,cloud_cover,weather_code
    &daily=uv_index_max,precipitation_probability_max,temperature_2m_max,wind_speed_10m_max,wind_gusts_10m_max,weather_code,sunrise,sunset
    &timezone=America%2FNew_York&forecast_days=3&wind_speed_unit=mph&temperature_unit=fahrenheit
→ 200, units "°F", "mp/h"

GET https://marine-api.open-meteo.com/v1/marine?latitude=25.79,26.12&longitude=-80.13,-80.10
    &current=wave_height,sea_surface_temperature&daily=wave_height_max
    &timezone=America%2FNew_York&forecast_days=1&length_unit=imperial&temperature_unit=fahrenheit
→ 200, array of 2, wave_height in "ft", SST in "°F", second item has "location_id": 1
```

- `hourly=rip_current_risk` → **400** ("invalid String value rip_current_risk"). There is **no rip-current variable**.
- **Grid snapping (important):** for Fort Lauderdale (26.12, −80.10) the marine API with the default `cell_selection=sea` returned data for the cell at **25.958, −80.042**, about **18 km south**. With `cell_selection=nearest` it returned the cell at 26.125, −80.125 but **`wave_height: null`, `sea_surface_temperature: null`** (a land cell). Miami Beach (25.79, −80.13) snapped to 25.792, −80.125 (fine).
  → **Every beach needs hand-checked marine coordinates.** Store a separate `marineLat/marineLon` per beach (a point just offshore), check the returned `latitude/longitude` at runtime, and show a "marine data from ~X km away" note when the distance is more than ~10 km. Always handle `null` values.

## 3. What makes a good beach day? (evidence)

| Factor | Evidence / authority | How we use it |
|---|---|---|
| **Lightning** | NWS / NOAA: "When thunder roars, go indoors"; at the first sign of a storm, leave the beach; wait **30 minutes after the last thunder**. CDC: at the beach, go to an enclosed shelter such as a car, not a picnic shelter. | Any thunderstorm code (95–99) in the window → hard cap and a red advisory. |
| **UV** | EPA UV Index scale: 1–2 Low, 3–5 Moderate, 6–7 High, 8–10 Very High, 11+ Extreme (WHO/EPA bands); limit midday sun (~10 am–4 pm). South Florida is often 8–11+ even in winter. | **Advisory, not a score penalty.** A cloudless day is a good beach day; the UI shows a band and "SPF 30+, shade 10–4" tips. |
| **Heat** | NWS heat-index categories: Caution 80–90 °F, Extreme Caution 90–103 °F, Danger 103–124 °F, Extreme Danger ≥ 125 °F; values assume shade and full sun can add **up to 15 °F**. | `apparent_temperature` comfort curve; ≥ 103 °F → heat advisory and score penalty. |
| **Rip currents / surf** | NWS Miami issues a daily **Surf Zone Forecast** with a rip-current risk (low/moderate/high) for Palm Beach, Broward and Miami-Dade, plus **Rip Current Statements** (alerts). Onshore winds raise rip risk. | We can't forecast rip currents → **link** to the NWS Miami surf zone forecast; strong onshore wind plus higher waves → "rip currents more likely" hint. |
| **Beach flags** | Florida law (s. 380.276, F.S.) sets a uniform flag system: green (low hazard), yellow (medium), red (high hazard), **double red (water closed)**, purple (dangerous marine life). Missing flags don't mean safe water. | Educational panel: "Always obey lifeguard flags." Never show "safe to swim". |
| **Wind** | Beaufort scale (NWS / Met Office): force 3 ≈ 8–12 mph (gentle breeze), force 4 ≈ 13–18 mph (dust and loose paper raised), force 5 ≈ 19–24 mph. 10 m wind is stronger than at head height. | Comfort curve on sustained wind; gust cap. |
| **Rain** | Open-Meteo `precipitation_probability` = chance of more than 0.1 mm in the hour (ensemble). South Florida's wet season (≈ late May–Oct) brings afternoon convection. | Use the **maximum probability inside the window**, plus "rain likely after X" text. |
| **Water temperature** | Comfort ranges are a product choice (no official standard). | Comfort curve on SST. |

## 4. The scoring model (proposal v1)

Thresholds marked *(product)* are our design choices, not official standards: tune them with users. Thresholds marked *(official)* come from the sources above.

### 4.1 Window

1. For each day, take the hours from `max(sunrise, 9:00)` to `min(sunset, 18:00)` where `is_day = 1` *(product)*.
2. Score **every hour** (0–100) with the model below.
3. **Best window** = the highest-scoring run of at least 3 consecutive hours; the **day score** = the average of that window (not the 24 h average). Also report the *full-day* average so the UI can say "great morning, stormy afternoon".

### 4.2 Hourly sub-scores (0–1) and weights *(product)*

| Factor | Input | 1.0 (great) | 0.5 (meh) | 0.0 (bad) | Weight |
|---|---|---|---|---|---|
| Rain | `precipitation_probability` | ≤ 15 % | 40 % | ≥ 70 % | 0.25 |
| Sky | `cloud_cover` | ≤ 30 % | 60 % | ≥ 90 % | 0.10 |
| Air comfort | `apparent_temperature` °F | 80–90 | 72 or 96 | ≤ 64 or ≥ 103 *(official danger)* | 0.20 |
| Wind | `wind_speed_10m` mph | ≤ 10 | 15 | ≥ 22 | 0.15 |
| Waves | `wave_height` ft | ≤ 2 | 3.5 | ≥ 6 | 0.15 |
| Water | `sea_surface_temperature` °F | 78–86 | 73 | ≤ 68 | 0.15 |

Interpolate linearly between the anchor points. If marine data is `null`, drop waves/water and **renormalise** the weights (and show "marine data unavailable"). If the cell is more than ~10 km away, **keep** the data and add the `marine_far` advisory with the distance ("marine data from ~X km away"); `scoreDay(..., { farMarine: "drop" })` can drop it instead (decision recorded in docs/03 §8).

### 4.3 Hard caps and advisories

| Condition (in the window) | Effect |
|---|---|
| `weather_code` ∈ {95, 96, 97, 99} | Hour capped at 15; advisory "Thunderstorms: lightning risk, leave the beach when you hear thunder" *(official guidance)* |
| `wind_gusts_10m` ≥ 35 mph | Hour capped at 30 *(product)* |
| `wave_height` ≥ 6 ft | Hour capped at 35 and "High surf: dangerous swimming" *(product; NWS issues its own High Surf Advisories)* |
| `apparent_temperature` ≥ 103 °F | Advisory "Heat danger (NWS)"; comfort sub-score 0 |
| `uv_index` ≥ 8 | Advisory "Very high UV (EPA): burns in < 15 min, SPF 30+, shade 10 am–4 pm" (no score change) |
| `weather_code` 45/48 | Advisory "Fog" |

### 4.4 Labels

`score ≥ 80` **Great** · `60–79` **Good** · `40–59` **Fair** · `< 40` **Poor** *(product)*. Each label must come with text, not only a colour (accessibility, see `05-testing-and-accessibility.md`).

### 4.5 Reference implementation sketch (TypeScript, pure function, unit-testable)

```ts
// src/score/score.ts — pure, no I/O. Inputs already in imperial units.
export type Hour = {
  time: string; precipProb: number; cloud: number; feelsF: number;
  windMph: number; gustMph: number; code: number; uv: number; isDay: 0 | 1;
  waveFt: number | null; waterF: number | null;
};

const lerp = (x: number, pts: [number, number][]) => { // piecewise-linear, pts sorted by x
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    if (x <= x1) return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return pts[pts.length - 1][1];
};

export const SUB = {
  rain:  (p: number) => lerp(p, [[15, 1], [40, 0.5], [70, 0]]),
  sky:   (c: number) => lerp(c, [[30, 1], [60, 0.5], [90, 0]]),
  air:   (f: number) => lerp(f, [[64, 0], [72, 0.5], [80, 1], [90, 1], [96, 0.5], [103, 0]]),
  wind:  (w: number) => lerp(w, [[10, 1], [15, 0.5], [22, 0]]),
  waves: (h: number) => lerp(h, [[2, 1], [3.5, 0.5], [6, 0]]),
  water: (t: number) => lerp(t, [[68, 0], [73, 0.5], [78, 1], [86, 1], [90, 0.8]]),
};
const W = { rain: 0.25, sky: 0.10, air: 0.20, wind: 0.15, waves: 0.15, water: 0.15 };
const THUNDER = new Set([95, 96, 97, 99]);

export function scoreHour(h: Hour): number {
  const parts: [number, number][] = [
    [SUB.rain(h.precipProb), W.rain], [SUB.sky(h.cloud), W.sky],
    [SUB.air(h.feelsF), W.air], [SUB.wind(h.windMph), W.wind],
  ];
  if (h.waveFt != null) parts.push([SUB.waves(h.waveFt), W.waves]);
  if (h.waterF != null) parts.push([SUB.water(h.waterF), W.water]);
  const wsum = parts.reduce((s, [, w]) => s + w, 0);
  let score = (100 * parts.reduce((s, [v, w]) => s + v * w, 0)) / wsum;
  if (THUNDER.has(h.code)) score = Math.min(score, 15);
  if (h.gustMph >= 35) score = Math.min(score, 30);
  if (h.waveFt != null && h.waveFt >= 6) score = Math.min(score, 35);
  return Math.round(score);
}
```

Keep the thresholds in **one config object** (`SUB`/`W`) so the scoring agent can tune them and the tests can pin them. Merging the two APIs means joining on the `time` string; request **both with the same `timezone`**. The marine SST model is 6-hourly and MFWAM is 3-hourly, so values are interpolated to hourly by the API.

### 4.6 Explaining the score

For each day, return `{score, label, bestWindow: {start, end}, reasons: string[], advisories: Advisory[]}`; generate `reasons` from the lowest sub-scores ("Windy: 18 mph", "Rain likely after 2 pm (60 %)"). This is what makes the score trustworthy (U3).

## 5. South Florida beach list (seed data, coordinates to verify)

Store as `public/data/beaches.json`. **Coordinates below are approximate and must be checked** (map + a live marine call with the cell-distance check in §2.5) before release:

| id | Name | County | Approx. lat, lon |
|---|---|---|---|
| `south-beach` | South Beach (Miami Beach) | Miami-Dade | 25.78, −80.13 |
| `key-biscayne` | Crandon Park / Key Biscayne | Miami-Dade | 25.71, −80.15 |
| `haulover` | Haulover Beach | Miami-Dade | 25.90, −80.12 |
| `hollywood` | Hollywood Beach | Broward | 26.01, −80.12 |
| `fort-lauderdale` | Fort Lauderdale Beach | Broward | 26.12, −80.10 |
| `pompano` | Pompano Beach | Broward | 26.23, −80.09 |
| `boca-raton` | Boca Raton (Spanish River) | Palm Beach | 26.38, −80.07 |
| `delray` | Delray Beach | Palm Beach | 26.46, −80.06 |
| `palm-beach` | Palm Beach (Midtown) | Palm Beach | 26.71, −80.03 |
| `jupiter` | Jupiter Beach | Palm Beach | 26.92, −80.07 |
| `naples` | Naples Beach (Gulf coast) | Collier | 26.14, −81.81 |
| `key-west` | Smathers Beach (Key West) | Monroe | 24.55, −81.77 |

Schema: `{ id, name, county, coast: "atlantic"|"gulf", lat, lon, marineLat, marineLon, nwsSurfZoneUrl, notes? }`. `nwsSurfZoneUrl` is the official NWS beach/surf-zone forecast page for that beach's county (NWS Miami for Palm Beach, Broward and Miami-Dade; NWS Key West for Monroe; the Gulf-coast office for Collier). Check each URL before release (§6).

## 6. Rip currents: the missing piece

Open-Meteo has no rip-current product.

**Decision [D-002](decisions.md): no rip-current proxy. Link out to the National Weather Service.** The details screen shows an external link, "Official rip current forecast (National Weather Service)", to the beach's `nwsSurfZoneUrl`, and always shows "Swim near a lifeguard and obey beach flags." The app never calls `api.weather.gov`.

*Rejected option (kept for the record):* NWS API `https://api.weather.gov/alerts/active/zone/{zoneId}` for Rip Current Statements / High Surf Advisories. The NWS asks for a descriptive `User-Agent` with contact details, and community reports say browsers can't set that header (CORS preflight). So this call belongs in a **Netlify Function with caching** (Netlify Blobs, about 15 min), which also fits the NWS's request to identify the app. *Needs verification against weather.gov docs before building; api.weather.gov was not in this research session's allow-list.*

## Sources

- Open-Meteo Weather Forecast API docs: <https://open-meteo.com/en/docs>
- Open-Meteo Marine Weather API docs: <https://open-meteo.com/en/docs/marine-weather-api>
- Open-Meteo Geocoding API: <https://open-meteo.com/en/docs/geocoding-api>
- Open-Meteo terms (limits, non-commercial, Netlify note): <https://open-meteo.com/en/terms>
- Open-Meteo pricing: <https://open-meteo.com/en/pricing> · licence (CC BY 4.0, data sources): <https://open-meteo.com/en/licence>
- Vibe Coding API Directory: <https://mcp-api.netlify.app/>
- EPA UV Index scale: <https://www.epa.gov/sunsafety/uv-index-scale-1> · EPA UV descriptions: <https://enviro.epa.gov/facts/uv/uv_descriptions.html>
- NWS heat index: <https://www.weather.gov/safety/heat-index> · NWS heat tools: <https://www.weather.gov/safety/heat-tools>
- NWS lightning safety: <https://www.weather.gov/safety/lightning-safety-overview> · CDC lightning safety: <https://www.cdc.gov/lightning/safety/> · NOAA JetStream: <https://www.noaa.gov/jetstream/lightning-safety>
- NWS Miami Surf Zone Forecast (raw text): <https://tgftp.nws.noaa.gov/data/raw/fz/fzus52.kmfl.srf.mfl.txt> · NWS Miami RipWeb: <https://www.weather.gov/media/mfl/news/RipWeb_2025.pdf>
- NWS API docs: <https://www.weather.gov/documentation/services-web-api> · User-Agent/CORS discussion: <https://github.com/weather-gov/api/discussions/312>
- Florida DEP Beach Warning Flag Program: <https://floridadep.gov/fco/fcmp/content/beach-warning-flag-program> · Volusia County flags: <https://www.volusia.org/services/public-protection/beach-safety/beach-warning-flags.stml>
- Beaufort scale: NWS Miami <https://www.weather.gov/mfl/beaufort> · Met Office <https://metoffice.gov.uk/guide/weather/marine/beaufort-scale> · RMetS <https://rmets.org/metmatters/beaufort-wind-scale>
