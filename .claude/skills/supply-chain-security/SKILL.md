---
name: supply-chain-security
description: "Keep Beach Day's dependencies and repository clean: dependency review, lockfiles, npm audit, no secrets in git, push rulesets on main, least-privilege tokens. Use when adding or updating a dependency, changing package.json or CI, or reviewing repository settings."
---

# Supply chain and repo hygiene (S4)

Owner: security-expert. Shared by: netlify-engineer, software-architect.

- **Few dependencies.** Each new one needs: why the platform can't do it, weekly downloads and maintenance, licence, install scripts (avoid packages with `postinstall`), size.
- Commit the **lockfile**; CI uses `npm ci`. Pin the Node version (`NODE_VERSION`).
- `npm audit --omit=dev` in CI; fix high/critical before release.
- `package.json`, lockfiles, `vite.config.*`, `netlify.toml`, `.github/**` are **never** changed through the console (deny-list); humans change them through git.
- **No secrets in git:** `.env*` in `.gitignore`; a pre-commit or CI secret scan; if one leaks, rotate first, then clean history.
- Tokens: fine-grained PAT for this repo only, Contents R/W, no Workflows, 90-day expiry (D-005). Netlify account with 2FA.
- Optional defence: a GitHub push ruleset on `main` restricting `netlify/functions/**` and `.github/**` (check plan availability).
- Third-party scripts in the browser: none. All assets self-hosted (CSP `script-src 'self'`).
