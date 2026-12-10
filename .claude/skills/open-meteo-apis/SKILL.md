---
name: open-meteo-apis
description: "Call the Open-Meteo forecast and marine APIs correctly for Beach Day: exact variable names, imperial units, timezone, multi-location requests, marine grid snapping and nulls, rate limits and CC BY attribution. Use when building or changing Open-Meteo requests, fixtures or parsing."
---

# Open-Meteo APIs (E3)

Owner: open-meteo-integration-expert. Shared by: frontend-engineer, qa-engineer, software-architect. Full detail: `docs/01-use-case-and-beach-score.md` §2.

## Forecast — `https://api.open-meteo.com/v1/forecast`
- `timezone=America/New_York` (required with `daily`), `temperature_unit=fahrenheit`, `wind_speed_unit=mph`, `precipitation_unit=inch`, `forecast_days` ≤ 16 (we use 5–7).
- Hourly: `temperature_2m, apparent_temperature, precipitation_probability, precipitation, weather_code, cloud_cover, wind_speed_10m, wind_gusts_10m, wind_direction_10m, uv_index, is_day`.
- Daily (display only): `sunrise, sunset, uv_index_max, temperature_2m_max, precipitation_probability_max, weather_code`.
- `latitude`/`longitude` accept comma lists → array response (one item per beach).

## Marine — `https://marine-api.open-meteo.com/v1/marine`
- `length_unit=imperial` (ft), `temperature_unit=fahrenheit`, `forecast_days` ≤ 7, `cell_selection` defaults to `sea`.
- Hourly: `wave_height, swell_wave_height, wave_period, sea_surface_temperature`.
- **Grid snapping:** each beach has hand-checked `marineLat/marineLon` offshore. Compare the returned `latitude/longitude` with the beach; > ~10 km → show "marine data from ~X km away". Values can be `null` → drop waves/water and renormalise.
- Marine data is an **estimate** ("not suitable for coastal navigation").

## Limits and terms
- Free, **non-commercial**: 600/min, 5,000/h, 10,000/day **per IP**. Call from the browser. Read `X-RateLimit-Remaining`; back off on 429.
- Errors: HTTP 400 `{"error": true, "reason": "..."}`.
- There is **no** rip-current variable (`rip_current_risk` → 400). See D-002.
- **Attribution (CC BY 4.0):** show "Weather data by Open-Meteo.com" with a link, and say the score is our transformation.

Record real responses (with nulls, multi-location) as fixtures in `tests/fixtures/`.
