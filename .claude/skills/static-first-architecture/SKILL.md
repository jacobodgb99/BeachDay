---
name: static-first-architecture
description: "Design Beach Day as a static front end plus Netlify Functions with no other servers: what runs in the browser, what runs in a Function, module boundaries and data contracts. Use when deciding where code lives, adding a module or a Function, or reviewing a design."
---

# Static-first web architecture (E1)

Owner: software-architect. Shared by: netlify-engineer, agent-console-engineer, frontend-engineer, mobile-pwa-expert, security-expert.

## Where code runs (D-001)
| Browser (static, CDN) | Netlify Functions | Nowhere |
|---|---|---|
| Forecast UI, scoring, Open-Meteo calls (each user's own IP, CORS `*`), service worker, `beaches.json` | Agent Console APIs only: agents list, chat, jobs, proposals, approve (Claude API key + GitHub token); each checks the Supabase token and `super_admin` role | VMs, other backends, NWS proxy (D-002). Hosted Supabase Auth with one `profiles` table is allowed by D-007 (Accepted 2026-12-14), which amends D-001 |

Open-Meteo is called **from the browser**, never from a Function: its limits are per IP and Netlify IPs get rate-limited sooner.

## Modules
- `src/api/` Open-Meteo URL builders and normalisers (pure, typed).
- `src/score/` scoring (pure functions, no DOM, no fetch).
- `src/ui/` rendering; `src/pwa/` install/update; `src/console/` console front end.
- `netlify/functions/` one file per API route; shared code in `netlify/functions/_lib/` (`supabase-auth.ts` token and role, `auth.ts` `requireSuperAdmin`, allowlist, blobs, github, claude).
- `src/auth/` sign-in client and screens; the auth landing is a Vite entry at root `auth/index.html` (like `console/index.html`) serving `/auth/callback` (Google PKCE return only) and `/auth/confirm` (every email link), with its logic in `src/auth/`; `public/auth/` stays empty and is deny-listed. `supabase/` holds migrations (git only).
- Data store: Netlify Blobs for the console (jobs, proposals, counters, audit). Users and roles live in Supabase (`auth.users` and `public.profiles`), per D-007 (Accepted). The browser and Functions know only the project URL and the publishable key.

## Contracts
Shared TypeScript types for `Beach`, `HourScore`, `DayScore`, `Proposal`, `Job`, and the auth contract (`src/types/auth.ts`). Functions import only types from `src/**`. Change a contract only with its owner and the architect, and update tests in the same change.

Keep it simple: no framework unless it clearly pays for itself, few dependencies, nothing that needs a server.
