# Open-Meteo Marine Weather API: reference notes

Source: <https://open-meteo.com/en/docs/marine-weather-api> (read 2026-12-10).

## Endpoint
`GET https://marine-api.open-meteo.com/v1/marine`

## Parameters (differences from the forecast API)
| Parameter | Range | Default | Notes |
|---|---|---|---|
| `forecast_days` | **0–8** | 5 | The parameter table says "Up to 8 days of forecast are possible." Beach Day uses ≤ 7. |
| `length_unit` | `metric` / `imperial` | metric | `imperial` returns wave heights in **ft**. |
| `temperature_unit` | `celsius` / `fahrenheit` | celsius | Applies to `sea_surface_temperature`. |
| `cell_selection` | `land` / `sea` / `nearest` | **sea** | Marine defaults to sea cells. |
| `timezone`, `hourly`, `daily`, `current`, `past_days`, `start_hour`… | | | Same meaning as the forecast API. |

## Variables Beach Day uses
| Variable | Valid time | Unit | Docs |
|---|---|---|---|
| `wave_height` | instant | m (ft with `length_unit=imperial`) | "Wave height of significant mean, wind and swell waves." |
| `swell_wave_height`, `wind_wave_height` | instant | m/ft | split into swell and wind sea |
| `wave_period`, `swell_wave_period` | instant | s | "Period between mean, wind and swell waves." |
| `sea_surface_temperature` | instant | °C (°F with `temperature_unit=fahrenheit`) | "temperature close to the water surface" |
Daily: `wave_height_max`, `swell_wave_height_max`, `wave_period_max`.

## Caveat (quote)
"Tides and ocean currents are computed at 0.08° (~8 km) resolution using numerical models. Accuracy at coastal areas is limited. This is not suitable for coastal navigation and does not replace your nautical almanac. Use with caution!" → show marine values as **estimates**.

## Models and update frequency (data sources table)
| Data set | Resolution | Time step | Updates |
|---|---|---|---|
| Météo-France MFWAM (waves) | 0.08° (~8 km) | 3-hourly | every 12 h |
| Météo-France SST | 0.08° | 6-hourly | every 24 h |
| ECMWF WAM | 9 km | hourly | every 6 h |
| NCEP GFS Wave (52.5°N–15°S) | 0.16° (~16 km) | hourly | every 6 h |
Marine data changes at most every few hours, so caching it longer than the weather forecast is fine.

## Grid snapping: checked live
Multi-location request, 2026-12-10, `cell_selection` default (`sea`):
| Requested | Returned cell | Distance |
|---|---|---|
| Miami Beach 25.79, −80.12 | 25.7917, −80.1250 | < 1 km |
| Fort Lauderdale 26.12, −80.09 | **25.9583, −80.0417** (`location_id: 1`) | **≈ 18 km south** |
Always compare the returned `latitude/longitude` with the beach, and show a distance note above ~10 km. Values can be `null` on land cells.
