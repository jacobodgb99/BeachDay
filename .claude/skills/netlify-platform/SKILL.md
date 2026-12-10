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
  ignore  = "git diff --quiet $CACHED_COMMIT_REF $COMMIT_REF -- . ':(exclude)docs' ':(exclude).claude' ':(exclude)*.md' ':(exclude)tests'"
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
`public/_headers` or `[[headers]]`: CSP, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `no-cache` for `sw.js`, `no-store` for `/api/*`.

## Local
`netlify dev` runs the site, Functions, redirects, headers and Blobs locally.
