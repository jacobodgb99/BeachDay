# Example 1: build Open-Meteo requests and normalise the responses

What good looks like:
- **One request per API for all beaches**, using comma-separated coordinates. The response is an array.
- Units asked for explicitly and **asserted** from `hourly_units`.
- `timezone=America/New_York` on both APIs, so the forecast and marine data join on the same `time` strings.
- The returned marine grid cell is checked against the beach. Fort Lauderdale snaps ~19 km south, so the UI shows a distance note.
- 429 and network errors fall back to recorded data instead of failing.

Files: `openmeteo.ts` (URL builders and parsers), `run.ts` (demo plus assertions), `fixtures/` (real responses recorded on 2026-12-10/11).

Run (Node 22+, no dependencies):
```bash
node run.ts           # offline, uses fixtures
node run.ts --live    # real calls, ~4.4 rate-limit "cost" in total
```

Output of `node run.ts --live` on 2026-12-11 (URLs shortened):
```
marine: HTTP 200, X-RateLimit-Remaining=598.0, cost=2.0
miami-beach: cell 25.791664,-80.12499 is 0.5 km away; first wave 1.378 ft, water 80.1 °F
fort-lauderdale: cell 25.958336,-80.04166 is 18.9 km away → show distance note; first wave 1.64 ft, water 80.6 °F
forecast: HTTP 200, X-RateLimit-Remaining=590.0, cost=2.4
miami-beach: 72 hours from 2026-12-10T00:00 (UTC offset -5 h), sunrise 2026-12-10T06:56
fort-lauderdale: 72 hours from 2026-12-10T00:00 (UTC offset -5 h), sunrise 2026-12-10T06:56
OK
```
Just before that run, the same cloud IP got `429 Daily API request limit exceeded` (see `../../docs/limits-terms-attribution.md`). That's why the app calls Open-Meteo from each user's browser.
