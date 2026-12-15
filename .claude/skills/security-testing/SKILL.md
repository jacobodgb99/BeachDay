---
name: security-testing
description: "Test Beach Day's security controls: the 401/403 matrix on every /api route (AUTH-API), RLS tests (AUTH-RLS), Approve re-auth and production-context tests (AUTH-APR), job MAC (AUTH-JOB), secret-key and dist/ scan guards (AUTH-ENV, AUTH-SCAN), redirect checks (AUTH-RED), path allow-list bypasses, double-approve races and Ward's SEC-01..SEC-20. Use before enabling the console's commit path, when console, auth or Function code changes, and before releases."
---

# Security testing (Q3)

Owner: qa-engineer. Shared by: security-expert, agent-console-engineer. Full list: `docs/05-testing-and-accessibility.md` §1.2–1.9 (test ids) and `docs/security/threat-model.md` §3–4 (threat → test). Supabase Auth is **Accepted in D-007 (2026-12-14)**; the `AUTH-LEGACY-*` password-gate tests are deleted, never skipped.

Must exist **before the commit path is enabled**. All offline: Supabase and Claude are an injected `fetch` that records every call, tokens come from locally generated keys, never real secrets.
- **AUTH-API** (every `/api/*` route, one exported route list so a new route fails a completeness test): no token, malformed, expired, wrong `iss`, wrong `aud`, `alg` none or HS256 confusion → **401**; role `user` or no profile → **403**; `super_admin` → 2xx; the role comes from `profiles`, never a claim. Supabase unreachable → **503**. Zero outbound calls on early refusals. Check order: env guard → Origin → token.
- **AUTH-RLS** (PGlite model, later the real migrations): own row only, no role change by UPDATE, INSERT or DELETE, trigger defaults to `user`, metadata role ignored, `truncate` revoked.
- **AUTH-APR** (Approve): not production or kill switch off → refused with no GitHub call; sign-in older than 600 s, `recovery` or `token_refresh` as the only method → `reauth_required`; `getUser()` mismatch → 401; diff hash changed (#10) → 409 `proposal_changed`, re-validation failing (#11) → 422 `proposal_invalid`; both refusals write nothing and leave the proposal `pending` (the ETag claim comes after #11, so no `approving` or `failed` state); two concurrent approves → exactly one commit; credit budget below 30 → refused (D-004).
- **AUTH-JOB**: forged, expired, wrong-role or double-delivered job MAC → refused or runs once; `agent-run` accepts no bearer token and Approve accepts no job MAC.
- **AUTH-ENV and AUTH-SCAN**: `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, an `sb_secret_` value or a `service_role` JWT in the environment → 500 on every Function; a publishable key without the `sb_publishable_` prefix → 500; the `dist/` scan fails on those and on any `VITE_*` other than the public pair, and passes `sb_publishable_…`.
- **AUTH-RED**: only the two exact callback URLs, no wildcard (a lone `*` too), no localhost in production, `safeNext` rejects `//host` and `/\host`.
- **Allow-list bypass** at proposal **and** approve time, including a proposal tampered with in Blobs: `netlify/functions/x.mts`, `../etc/passwd`, `.github/workflows/a.yml`, `package.json`, `public/sw.js`, `public/_headers`, the narrowed D-007 entries (`console/**`, `src/console/**`, `src/pwa/**`, `src/auth/**`, `public/auth/**`, `auth/**`, `supabase/**`, `src/types/auth.ts`, `docs/decisions.md`, `docs/security/**`, `tests/security/**`), backslash and NUL paths, 11 files, 201 KB.
- Content with `sk-ant-…`, `github_pat_…`, `BEGIN PRIVATE KEY`, `sb_secret_…`, a `service_role` JWT, or `process.env` in `src/**` → rejected.
- Background job delivered twice (Netlify retry) → runs once.
- Logs redact `authorization`, `apikey`, cookies and JWT-shaped strings; the console stores nothing in web storage except Supabase's own key.
- Model output with `<script>` or `<img onerror>` renders as text.

Live checks (SEC-01, SEC-02, SEC-17: the Auth server's rate limit, a wildcard redirect on a scratch project, pre-account takeover) are run by hand on a throwaway project, never in CI.
