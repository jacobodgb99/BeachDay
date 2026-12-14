---
name: secrets-management
description: "Handle Beach Day secrets and configuration on the Netlify Free plan: environment variables without scopes, our own post-build dist/ scan, the public Supabase pair versus secrets, forbidden Supabase keys, PAT and HMAC key rotation, nothing secret in VITE_ variables, and the Netlify credit budget. Use when adding or rotating a secret or config value, or touching the build script."
---

# Secrets and configuration management (P2)

Owner: netlify-engineer. Shared by: security-expert, agent-console-engineer.

## Secrets
| Name | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Claude API, Functions only |
| `GITHUB_TOKEN` | fine-grained PAT, approve Function only (D-005) |
| `GITHUB_READ_TOKEN` | same recipe as the PAT with Contents **read-only**; background job reads only |
| `JOB_HMAC_KEY` | ≥ 32 random bytes; signs and verifies background-job identity |
Public by design (Proposed D-007): `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`). The browser bundle and the Functions read the same pair. Any other `VITE_*` variable fails the build, because Vite embeds every one.
Non-secret config: `GITHUB_OWNER`, `GITHUB_REPO`, `AGENT_DAILY_TOKEN_BUDGET`, `CONSOLE_COMMITS_ENABLED`.
**Forbidden, never set anywhere:** `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, any `sb_secret_` value, any JWT whose payload says `service_role`. They bypass RLS or mint tokens. Every Function fails closed (500) if one exists. Removed with D-007: `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET` (keep them until the new build passes its smoke test, so a rollback still works).

## Free-plan reality (D-004)
- **No scopes:** every variable is visible to the build *and* Functions. So build scripts must never print or embed env values, and no secret gets a `VITE_` prefix.
- **No Secrets Controller / secret scanning.** `npm run build` ends with **our scan**: fail if any secret value, or `sk-ant-`, `github_pat_`, `gh?_`, `BEGIN PRIVATE KEY`, `sb_secret_` or a `service_role` JWT, appears anywhere in `dist/`, or if any `VITE_*` other than the public pair is set. `sb_publishable_…` passes (`docs/security/console-rules.md` §6).
- Deploy Previews see the same values, so the approve Function also checks `context.deploy.context === "production"`.
- Protect the Netlify account (2FA, single owner): it is part of the secret's perimeter.

## Rotation
Both GitHub tokens every 90 days (calendar reminder), `JOB_HMAC_KEY` on any suspicion (queued jobs fail and are re-run). The lead's Supabase, Google and Netlify accounts use MFA. Never paste secrets into chat, issues, commits or logs.

## Credit budget
300 credits/month hard cap; at 0 **all sites pause**. Track production deploys (15 each) and compute; the console double-confirms under ~60 and refuses under 30 credits.
