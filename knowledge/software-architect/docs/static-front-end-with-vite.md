# Static front end with Vite: build, env variables, preview (Vite docs)

Sources:
- Env variables and modes: <https://vite.dev/guide/env-and-mode>
- Building for production: <https://vite.dev/guide/build>
- Deploying a static site: <https://vite.dev/guide/static-deploy>

## Env variables (quotes) and the D-001/secrets rule
- "Vite exposes certain constants under the special `import.meta.env` object. These constants are defined as global variables during dev and statically replaced at build time".
- "Variables prefixed with `VITE_` will be exposed in client-side source code after Vite bundling. To prevent accidentally leaking env variables to the client, avoid using this prefix."
- "`VITE_*` variables should not contain sensitive information such as API keys. The values of these variables are bundled into your source code at build time. For production deployments, consider a backend server or serverless/edge functions to properly secure secrets."
- `.env.local` and `.env.[mode].local` are "ignored by git". Values are strings ("VITE_SOME_KEY is a number but returns a string when parsed").
- **Beach Day:** the browser needs **no** secrets. Open-Meteo is keyless (D-001). The only `VITE_` values allowed are public build facts (for example `VITE_BUILD_ID` for `/version.json`). Claude and GitHub keys exist only in Netlify Functions (`process.env`), and the post-build `dist/` scan enforces it (security-expert example 03).

## Build output
- "By default, the production bundle targets the minimum browser versions compatible with Baseline Widely Available as of a date fixed for each major release." Override with `build.target`. That baseline covers iOS Safari versions that support Home Screen web apps. Check it against the PWA expert's support matrix.
- Hashed asset filenames → `Cache-Control: immutable` for `/assets/*` (netlify-engineer example 01). `index.html` and `sw.js` are never cached long.
- `import.meta.env.BASE_URL` "is statically replaced during build".

## Preview
- "`vite preview` is intended for previewing the build locally and not meant as a production server." It serves `dist` at `http://localhost:4173`, and the QA suite's `webServer` uses it so the service worker behaves as in production.

## Module boundaries (Beach Day)
```
src/api/      Open-Meteo URLs + parsing (pure, no DOM)     ← open-meteo expert
src/score/    scoring (pure)                               ← open-meteo expert
src/ui/       rendering, tokens.css                        ← frontend, Sable
src/pwa/      SW registration, install/update prompts      ← mobile/PWA expert
src/console/  console front end (talks only to /api/*)     ← console engineer
netlify/functions/  the only server code; secrets live here ← console engineer
```
Rules: `api` and `score` import nothing from `ui`. Nothing in `src/` imports from `netlify/`. Shared types live in `src/types/` (architect-owned). See `examples/01-typed-contracts`.
