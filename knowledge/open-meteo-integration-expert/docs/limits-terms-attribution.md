# Limits, terms and attribution

Sources: <https://open-meteo.com/en/terms>, <https://open-meteo.com/en/pricing>, <https://open-meteo.com/en/licence> (read 2026-12-10).

## Free tier
- **Non-commercial use only.** No ads or subscriptions. A paid plan uses `customer-api.open-meteo.com` plus an `apikey`, and that key would then have to live in a Netlify Function.
- Limits: **600 calls/minute, 5,000/hour, 10,000/day** (300,000/month).
- Limits are **per IP address**. The terms warn: "If you are using providers like Vercel, Netlify, Render, or Google Sheets you might be rate-limited earlier then expected."
- One call can count as more than 1. The `X-RateLimit-Cost` header shows the weight. We measured **2.0** for a 2-location, 4-variable, 3-day marine call.

## Rate-limit headers (seen live 2026-12-10)
```
X-RateLimit-Limit: 600.0          # per window
X-RateLimit-Remaining: 598.0
X-RateLimit-Window: 60            # seconds
X-RateLimit-Cost: 2.0
```
When the **daily** limit is used up, the API answers:
```
HTTP/1.1 429 Too Many Requests
X-RateLimit-Limit: 10000.0
X-RateLimit-Remaining: 0.0
X-RateLimit-Window: 86400
Retry-After: 183
{"error":true,"reason":"Daily API request limit exceeded. Please try again tomorrow."}
```
**We hit exactly this from a shared cloud IP on 2026-12-10**, which proves the terms' warning. Rules that follow:
1. Call Open-Meteo **from the browser**, so each user spends their own IP's quota. Never from a Netlify Function.
2. Don't call it from CI. Use recorded fixtures (`tests/fixtures/`).
3. On 429, show the cached forecast with "Last updated …", honour `Retry-After`, and don't retry in a loop.
4. Ask for only the variables and days you show (smaller cost).

## Attribution (CC BY 4.0)
The data is licensed CC BY 4.0. Show a visible credit with a link, e.g. "Weather data by **Open-Meteo.com**" linking to <https://open-meteo.com/>, a licence link, and a note that the score is our own transformation. The upstream sources (NOAA, ECMWF, DWD, Météo-France, Copernicus) are listed on the licence page.
