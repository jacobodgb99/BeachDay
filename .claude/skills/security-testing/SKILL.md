---
name: security-testing
description: "Test Beach Day's security controls: 401/403 on every /api route, CSRF Origin checks, path allow-list bypass attempts, secret-pattern rejection, double-approve races, background-job retry idempotency, the production-context guard and the dist/ secret scan. Use before enabling the console's commit path, when console or Function code changes, and before releases."
---

# Security testing (Q3)

Owner: qa-engineer. Shared by: security-expert, agent-console-engineer. Full list: `docs/05-testing-and-accessibility.md` §1.2.

Must exist **before the commit path is enabled**:
- Every `/api/*` route without a session → **401**; state-changing request with a wrong or missing `Origin` → **403**.
- Login: wrong password throttled and locked out; cookie flags `HttpOnly; Secure; SameSite=Strict`.
- Allow-list bypass attempts rejected at proposal **and** approve time, including a proposal tampered with directly in Blobs: `netlify/functions/x.mts`, `../etc/passwd`, `src/../netlify.toml`, `.github/workflows/a.yml`, `package.json`, `public/sw.js`, `public/_headers`, backslash and NUL paths, 11 files, 201 KB.
- Content with `sk-ant-…`, `github_pat_…`, `BEGIN PRIVATE KEY` or `process.env` in `src/**` → rejected.
- Two concurrent approves → exactly one commit.
- Background job delivered twice (Netlify retry) → runs once.
- Approve called with a non-production deploy context → refused, no GitHub call.
- Credit budget below 30 → approve refused (D-004).
- **Build output scan:** no secret values or key prefixes in `dist/` (our own scan; Netlify secret scanning is not on Free).
- Model output with `<script>` or `<img onerror>` renders as text.

Mock Claude, GitHub and Blobs; never use real secrets in tests.
