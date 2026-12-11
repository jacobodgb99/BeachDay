# Caching and freshness for Open-Meteo data

Sources:
- Open-Meteo data sources and model update tables: <https://open-meteo.com/en/docs>, <https://open-meteo.com/en/docs/marine-weather-api>, <https://open-meteo.com/en/docs/model-updates>
- MDN Cache API / PWA caching: <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Caching>
- web.dev Offline Cookbook ("network falling back to cache"): <https://web.dev/articles/offline-cookbook>

## How fresh the data can be
- **Forecast:** North American models (NOAA) update **every hour**, and Open-Meteo stitches each new run in immediately.
- **Marine:** waves update every 6–12 h; sea-surface temperature every 24 h.
- So refetching the forecast more than about every 15–30 minutes gains nothing. Marine data can be reused for 1–3 hours.

## What the API sends
Open-Meteo responses carry rate-limit headers. We didn't rely on any `Cache-Control` value, so **the app decides how long to keep data** and stores the fetch time next to it.

## Beach Day caching rules
| Data | Fresh for | Stored where | When offline or 429 |
|---|---|---|---|
| Forecast per beach | 30 min | Cache Storage `forecast-v1` (service worker) + in-memory | show cached copy + "Last updated 7:42 am" |
| Marine per beach | 2 h | same | same, plus "estimate" label |
| Beach list | until next deploy | app shell pre-cache | always available |

## Strategy (service worker, owned by mobile-pwa-expert)
- **Network-first with a ~4 s timeout, then cache** (web.dev: "network falling back to cache"; good for "resources that update frequently").
- Each cached response gets a fetch timestamp so the UI can show its age.
- Use a cache key that contains the full query (beach, variables, days, units) so a change of variables never serves an old shape.
- Cap the number of cached forecasts (e.g. last 5 beaches). iOS can evict data at any time; never assume the cache exists.

See `examples/03-network-first-cache` for working code.
