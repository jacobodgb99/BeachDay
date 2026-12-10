---
name: secrets-management
description: "Handle Beach Day secrets and configuration on the Netlify Free plan: environment variables without scopes, our own post-build secret scan, per-context values, PAT and password rotation, nothing secret in VITE_ variables, and the Netlify credit budget. Use when adding or rotating a secret or config value, or touching the build script."
---

# Secrets and configuration management (P2)

Owner: netlify-engineer. Shared by: security-expert, agent-console-engineer.

## Secrets
| Name | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Claude API, Functions only |
| `GITHUB_TOKEN` | fine-grained PAT, approve Function only (D-005) |
| `CONSOLE_PASSWORD_HASH` | scrypt hash of the console password |
| `SESSION_SECRET` | HMAC key for session cookies |
Non-secret config: `GITHUB_OWNER`, `GITHUB_REPO`, `AGENT_DAILY_TOKEN_BUDGET`, `CONSOLE_COMMITS_ENABLED`.

## Free-plan reality (D-004)
- **No scopes:** every variable is visible to the build *and* Functions. So build scripts must never print or embed env values, and no secret gets a `VITE_` prefix.
- **No Secrets Controller / secret scanning.** `npm run build` ends with **our scan**: fail if any secret value, or `sk-ant-`, `github_pat_`, `ghp_`, `BEGIN PRIVATE KEY`, appears anywhere in `dist/`.
- Deploy Previews see the same values, so the approve Function also checks `context.deploy.context === "production"`.
- Protect the Netlify account (2FA, single owner): it is part of the secret's perimeter.

## Rotation
PAT every 90 days (calendar reminder), console password and `SESSION_SECRET` on any suspicion (rotating the secret logs everyone out). Never paste secrets into chat, issues, commits or logs.

## Credit budget
300 credits/month hard cap; at 0 **all sites pause**. Track production deploys (15 each) and compute; the console double-confirms under ~60 and refuses under 30 credits.
