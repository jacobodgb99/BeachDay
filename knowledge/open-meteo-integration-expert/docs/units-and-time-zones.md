# Units and time zones: reference notes

Sources: <https://open-meteo.com/en/docs> and <https://open-meteo.com/en/docs/marine-weather-api> (parameter and response tables, read 2026-12-10).

## Units Beach Day requests
| Need | Forecast API | Marine API | Check in response |
|---|---|---|---|
| °F | `temperature_unit=fahrenheit` | `temperature_unit=fahrenheit` | `hourly_units.temperature_2m == "°F"` |
| mph | `wind_speed_unit=mph` | — | `hourly_units.wind_speed_10m == "mp/h"` (that's the literal string the API returns) |
| inch | `precipitation_unit=inch` | — | `"inch"` |
| ft | — | `length_unit=imperial` | `hourly_units.wave_height == "ft"` |
Always read `*_units` and assert them in a test. Don't assume the units.

## Time zones (quote from the `timezone` parameter)
> "The requested timezone's UTC offset at request time is returned as `utc_offset_seconds` and used for ISO 8601 timestamps and daily boundaries throughout the response. Daylight saving time (DST) changes within the requested range are ignored. For DST-aware local times, request `timeformat=unixtime` and convert using the returned timezone in your application. Any name from the time zone database is supported. `auto` resolves the time zone from the coordinates. For multiple coordinates, a comma separated list of time zones can be specified."

What this means for Beach Day:
- Send `timezone=America/New_York`. It's required when you request `daily` variables.
- Timestamps come back **without an offset** (e.g. `"2026-12-11T09:00"`), local to the offset that applied at request time.
- Across the March and November DST switches, hours after the switch are labelled one hour off. For a 3–7-day forecast this matters only during DST week. Then either request `timeformat=unixtime` and format with `Intl.DateTimeFormat(…, { timeZone: "America/New_York" })`, or accept a one-hour label shift and test it with a fixture.
- `sunrise` and `sunset` use the same convention.
- Keep `utc_offset_seconds` with the cached response; you need it to turn timestamps into instants.

## Why mph and °F
The users are in the United States. Beaufort and NWS heat-index thresholds are documented in mph and °F (see `docs/01-use-case-and-beach-score.md` §3).
