---
name: netlify-platform
description: "Configure and operate Beach Day on Netlify: netlify.toml, builds, Node version, continuous deployment, deploy previews, ignore builds and skip markers, rollback, Functions config (path, rateLimit, background, included_files), Blobs and netlify dev. Use when changing build or deploy settings, headers or Function configuration."
---

# Netlify platform (P1)

Owner: netlify-engineer. Shared by: agent-console-engineer, software-architect, mobile-pwa-expert, qa-engineer.

## netlify.toml (outline)
```toml
[build]
  command = "npm run build"        # vite build + version.json + secret scan
  publish = "dist"
  ignore  = "git diff --quiet $CACHED_COMMIT_REF $COMMIT_REF -- . ':(exclude)docs' ':(exclude).claude' ':(exclude)knowledge' ':(exclude)supabase' ':(exclude)*.md' ':(exclude)tests'"
[build.environment]
  NODE_VERSION = "22"
[functions]
  directory = "netlify/functions"
  included_files = [".claude/agents/*.md"]
```
`ignore` exit code 0 skips the build, 1 builds (saves Free-plan credits, D-004).

## Deploys
- Pushes to `main` → production deploy (**15 credits** on Free). Deploy Previews, branch deploys, failed deploys and rollbacks cost 0.
- `[skip netlify]` / `[skip ci]` in a commit message skips a deploy: only for docs-only commits, never for approved app changes.
- **Rollback:** "Publish deploy" on an older deploy is instant and free.
- Build writes `dist/version.json` with `COMMIT_REF` so the console can see when a commit is live.

## Functions
`export const config = { path: "/api/...", rateLimit: {...} }`; background via `-background` suffix. Free plan: **2 code-based rate-limit rules** per project. Check the deploy context with `context.deploy.context`.

## Headers
`public/_headers` is the one source (no `[[headers]]` beside it). Template `knowledge/netlify-engineer/examples/04-headers-and-csp/_headers.template`: `build-headers.mjs` fills `__SUPABASE_ORIGIN__` from `VITE_SUPABASE_URL` (CSP `connect-src` adds `https://<project-ref>.supabase.co`, proposed in D-007) and the build fails on a weaker CSP. Repeat the full security set in each block, put `/auth/*` after `/*` (`no-store`, `Referrer-Policy: no-referrer`), `no-cache` for `sw.js`; Functions set `no-store` on `/api/*` themselves. Build order: vite build, render `dist/_headers`, `version.json`, `dist/` scan.

## Local
`netlify dev` runs the site, Functions, redirects, headers and Blobs locally.
