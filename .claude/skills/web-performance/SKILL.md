---
name: web-performance
description: "Keep Beach Day fast on mid-range phones: Core Web Vitals targets, bundle and image budgets, caching headers and lean Open-Meteo requests. Use when adding dependencies, assets or requests, or when a page feels slow."
---

# Web performance (E8)

Owner: mobile-pwa-expert. Shared by: frontend-engineer, netlify-engineer, qa-engineer.

## Targets (75th percentile, mobile)
LCP ≤ 2.5 s · INP ≤ 200 ms · CLS ≤ 0.1. Test on a throttled mid-range phone profile.

## Budgets
- JS ≤ 60 KB gzip for the forecast app (console loads separately at `/console/`).
- CSS ≤ 20 KB gzip. Icons as SVG or optimised PNG; no web fonts (use the system font stack: `-apple-system, system-ui, …`).
- One forecast request + one marine request per view (multi-location when ranking beaches).

## Caching
- Hashed assets: `Cache-Control: public, max-age=31536000, immutable`.
- `index.html`, `sw.js`, `manifest.webmanifest`: `no-cache`.
- `/api/*`: `no-store`.
- Service worker serves the shell from cache (instant repeat visits).

## Practices
Reserve space for cards and charts (no layout shift), render the cached forecast first then refresh, avoid long tasks on input, lazy-load the details and chart code. Bandwidth costs Netlify Free-plan credits (D-004): small is cheap.
