# Secrets and npm supply chain (OWASP + npm docs)

Sources:
- OWASP Secrets Management Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html>
- OWASP NPM Security Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/NPM_Security_Cheat_Sheet.html>
- npm `ci`: <https://docs.npmjs.com/cli/v10/commands/npm-ci> · npm `audit`: <https://docs.npmjs.com/cli/v10/commands/npm-audit>
- OWASP Top 10 (2025): <https://owasp.org/www-project-top-ten/>, <https://owasp.org/Top10/2025/>

## Secrets (OWASP Secrets Management)
- "Enforce the principle of least privilege across all secrets infrastructure." → only the Functions that need a secret read it. On the Netlify Free plan, scopes aren't available (D-004), so this is enforced by code review.
- "Regularly rotate machine credentials and API keys… to limit the validity window of compromised secrets." → PATs every 90 days; `JOB_HMAC_KEY` on suspicion. With D-007 (Accepted 2026-12-14) `SESSION_SECRET` and the console password go away; the lead's Supabase and Google passwords rotate on suspicion.
- Detection: "Consider enabling secrets detection at the developer level… before commit/PR… via pre-commit hook." "Secrets with consistent formats are easier to detect" (`sk-ant-`, `github_pat_`, `ghp_`). → pre-commit scan plus our post-build `dist/` scan (also `sb_secret_`, service_role JWTs, any unexpected `VITE_*` variable and the canonical forbidden-secret names of console rules §6.1, `examples/03`).
- Incident response, quote: "**Revocation:** Keys that were exposed should undergo immediate revocation… **Rotation:** A new secret must be able to be quickly created… **Deletion:** Secrets… must be removed from the exposed system immediately, including secrets discovered in code or logs."

## npm (OWASP NPM Security Cheat Sheet)
- "Enforce the lockfile": "If you're using npm run `npm ci`." npm docs: "If dependencies in the package lock do not match those in package.json, npm ci will exit with an error, instead of updating the package lock." It "will never write to package.json or any of the package-locks".
- "Minimize attack surfaces by ignoring run-scripts": "Consider adding `ignore-scripts=true` to your .npmrc project file." Allow-list the few packages that truly need install scripts.
- "Audit for vulnerabilities": `npm audit` in CI; fix high and critical before release.
- "Enable 2FA" on npm and GitHub accounts.

## OWASP Top 10:2025 → where Beach Day is exposed
| Risk | Where | Control |
|---|---|---|
| A01 Broken Access Control | `/api/*`, `public.profiles` | bearer token + `super_admin` read from `profiles` on every route (D-007, Accepted 2026-12-14); RLS own-row SELECT only; production-only approve |
| A02 Security Misconfiguration | `netlify.toml`, headers | CSP and headers reviewed; deny-listed for agents |
| A03 Software Supply Chain Failures | npm deps | `npm ci`, ignore-scripts, audit, few deps |
| A04 Cryptographic Failures | access tokens, job MAC | ES256 only against the JWKS (no `none`/HS256), HMAC-SHA256 job records, `timingSafeEqual` |
| A05 Injection | model output, prompt injection | `textContent`, CSP, tool-boundary checks |
| A06 Insecure Design | console commits | propose-only tools, human approval, allow-list |
| A07 Authentication Failures | sign-in (Supabase) | Supabase per-IP limits, Confirm email on, re-auth (`amr`) + `getUser()` at Approve, MFA option |
| A08 Software or Data Integrity Failures | approved commits, `sw.js` | re-validation at approve; `sw.js` changes only via git |
| A09 Security Logging and Alerting Failures | audit log | log decisions, never secrets |
| A10 Mishandling of Exceptional Conditions | job retries, partial failures | idempotent jobs, conditional writes, fail closed |
