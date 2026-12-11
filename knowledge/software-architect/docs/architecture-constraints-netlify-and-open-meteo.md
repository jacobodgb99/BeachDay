# Architecture constraints: Netlify Functions and Open-Meteo terms

Sources:
- Netlify Functions overview: <https://docs.netlify.com/build/functions/overview/>. "Use serverless functions to run on-demand, server-side code without having to run a dedicated server." Functions "are version-controlled, built, and deployed along with the rest of your Netlify site", with Deploy Previews and instant rollbacks.
- Limits and config details: `knowledge/netlify-engineer/docs/functions-limits-and-config.md` (60 s sync/streaming, 15 min background, 30 s scheduled; 20 MB streaming; 256 KB background payload).
- Open-Meteo terms: <https://open-meteo.com/en/terms>. Licence: <https://open-meteo.com/en/licence>

## Open-Meteo terms (quotes) and what they force
- Free API: "Less than 10'000 API calls per day, 5'000 per hour and 600 per minute." "You may only use the free API services for non-commercial purposes."
- Commercial use (for example "Commercial products or promotional activities") needs a paid plan with an API key.
- The limit is per IP. Calling from each visitor's **browser** spreads load across users' IPs (D-001). A server-side proxy would put all users behind Netlify's shared egress IPs, and those shared IPs already hit the daily limit during research (open-meteo expert, limits note: HTTP 429 "Daily API request limit exceeded").
- **Architecture consequence:** no Open-Meteo calls from Functions or CI. If Beach Day ever becomes commercial, that's a new decision record: a paid key means a Function proxy (the key can't go in the browser), caching in Blobs, and a review of D-001.

## Where code runs (D-001)
| Concern | Runs in | Why |
|---|---|---|
| Forecast fetch, parse, score | Browser | keyless API, per-user IP limits, works offline from cache |
| Install/offline/update | Service worker | PWA |
| Console auth, chat, jobs, approve | Netlify Functions | secrets (Claude key, GitHub PAT) |
| Sessions, transcripts, jobs, proposals | Netlify Blobs (strong) | no other servers |
| Commit to `main` | Function → GitHub REST | only after human Approve (D-003) |

## Credit budget (D-004)
Every production deploy costs 15 of 300 monthly credits, so batch changes and skip docs-only builds. Claude usage must **not** go through Netlify AI Gateway (180 credits per USD; it pauses all sites at the cap). See `knowledge/netlify-engineer/docs/environment-variables-and-ai-gateway.md`.
