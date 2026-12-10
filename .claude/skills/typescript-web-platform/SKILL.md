---
name: typescript-web-platform
description: "Write strict, dependency-light TypeScript for the modern web platform with Vite: ES modules, fetch, Streams, AbortController, Intl dates in America/New_York. Use when writing or reviewing any TypeScript in src/ or netlify/functions/."
---

# TypeScript and the modern web platform (E2)

Owner: software-architect. Shared by: frontend-engineer, agent-console-engineer, open-meteo-integration-expert, mobile-pwa-expert, netlify-engineer, qa-engineer.

- `tsconfig`: `"strict": true`, `"noUncheckedIndexedAccess": true`, ES2022 target, `moduleResolution: "bundler"`.
- Build with **Vite**; output to `dist/`. Only `VITE_*` variables reach the browser, so **never** give a secret that prefix.
- Prefer the platform over packages: `fetch` + `AbortController` (timeouts), `ReadableStream`/`TextDecoderStream` (SSE parsing), `URL`/`URLSearchParams` (query building), `Intl.DateTimeFormat` with `timeZone: "America/New_York"`, `crypto.subtle` / `node:crypto` in Functions.
- Every new dependency needs a reason in the PR and a check by `supply-chain-security`.
- Pure functions for logic (scoring, URL building, allow-list) so they're unit-testable without a DOM.
- Handle `null` from APIs explicitly; no `any`; narrow unknown JSON with small type guards.
- Functions use the modern Netlify signature: `export default async (req: Request, context: Context) => Response` and `export const config = { path: "/api/..." }`.
