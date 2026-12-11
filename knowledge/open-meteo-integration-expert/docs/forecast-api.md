# Open-Meteo Weather Forecast API: reference notes

Source: <https://open-meteo.com/en/docs> (read 2026-12-10).

## Endpoint
`GET https://api.open-meteo.com/v1/forecast`. No API key is needed for non-commercial use. `apikey` is "only required to commercial use", with a different server URL (`customer-api.open-meteo.com`).

## Request parameters we use
| Parameter | Type / range | Default | What the docs say |
|---|---|---|---|
| `latitude`, `longitude` | float, required | — | WGS84. "Multiple coordinates can be comma separated." With several locations the JSON becomes **a list**, one object per location (items after the first carry `location_id`). |
| `hourly` | string list | — | Comma separated, or repeat `&hourly=`. |
| `daily` | string list | — | Daily aggregations. Requires `timezone`. |
| `current` | string list | — | Current conditions. The returned `interval` (e.g. 900 s) is the backward-looking window for sums and means. |
| `temperature_unit` | `celsius` / `fahrenheit` | celsius | "If fahrenheit is set, all temperature values are converted to Fahrenheit." |
| `wind_speed_unit` | `kmh` / `ms` / `mph` / `kn` | kmh | |
| `precipitation_unit` | `mm` / `inch` | mm | |
| `timezone` | tz name or `auto` | GMT | See "Time zones" below. |
| `forecast_days` | 0–16 | 7 | "Up to 16 days of forecast are possible." |
| `forecast_hours`, `past_hours` | int > 0 | — | Count timesteps from the **current hour** instead of the current day. |
| `start_hour` / `end_hour` | `yyyy-mm-ddThh:mm` | — | Explicit interval for hourly data. |
| `past_days` | 0–92 | 0 | |
| `models` | string list | auto | "Per default, the best suitable weather models will be combined." |
| `cell_selection` | `land` / `sea` / `nearest` | **land** | `land` finds a land cell with similar elevation (90 m DEM); `sea` prefers sea cells; `nearest` takes the nearest cell. |
| `timeformat` | `iso8601` / `unixtime` | iso8601 | |

## Hourly variables Beach Day uses (exact names)
| Variable | Valid time | Unit with our params |
|---|---|---|
| `temperature_2m` | instant | °F |
| `apparent_temperature` | instant | °F ("perceived feels-like temperature combining wind chill factor, relative humidity and solar radiation") |
| `precipitation_probability` | preceding hour | % ("probability of precipitation with more than 0.1 mm of the preceding hour", from ensemble models) |
| `precipitation` | preceding hour sum | inch |
| `weather_code` | instant for clouds/fog, preceding hour for precipitation | WMO code |
| `cloud_cover` | instant | % |
| `wind_speed_10m` | instant | mph |
| `wind_gusts_10m` | preceding hour max | mph |
| `uv_index` | preceding hour mean | index |
| `is_day` | instant | 0/1 |

Daily, display only: `sunrise`, `sunset`, `uv_index_max`, `temperature_2m_max`, `precipitation_probability_max`. Daily values aggregate **24 h including night**, so Beach Day scores from hourly data inside the beach window.

## WMO weather codes (from the docs table)
0 clear · 1, 2, 3 mainly clear, partly cloudy, overcast · 45, 48 fog · 51/53/55 drizzle · 56/57 freezing drizzle · 61/63/65 rain · 66/67 freezing rain · 71/73/75 snow · 77 snow grains · 80/81/82 rain showers · 85/86 snow showers · **95 thunderstorm · 96, 99 thunderstorm with hail** (the docs note hail codes come only from some models).

## Response fields
- `latitude`, `longitude`: "the center of the weather grid-cell which was used… might be a few kilometres away from the requested coordinate."
- `utc_offset_seconds`, `timezone`, `timezone_abbreviation`, `elevation`, `generationtime_ms`.
- `hourly` / `daily`: arrays aligned with a `time` array; `hourly_units` / `daily_units` give each variable's unit.
- Errors: HTTP 400 with `{"error": true, "reason": "..."}`.

## Data sources and freshness
"Open-Meteo combines weather model output from multiple national weather services into a continuous, seamlessly updated timeseries. Each time a model run is ingested, the forecast data are stitched to the previous run." In North America the NOAA models update **every hour** (models table on the page; timings at <https://open-meteo.com/en/docs/model-updates>).
