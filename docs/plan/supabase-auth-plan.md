# Plan: Supabase Auth for Beach Day (design phase)

Owner: orchestrator (Morgan). Machine-checked plan: [`supabase-auth-plan.json`](supabase-auth-plan.json). Status date: 2026-12-11.

## 1. Goal and acceptance criteria

The lead's request: users register and sign in with email and password (sign up, log in, log out, forgot password) and with **Continue with Google**. A `profiles` table, linked to `auth.users`, holds a `role` (`user` by default, `super_admin` for the lead). Row level security lets people read only their own row and never change their role. Only `super_admin` can open the Agents page, chat with agents or Approve. Every Netlify Function checks the Supabase access token **and** the role on every request. Only the project URL and the publishable key are used. The secret key is never used.

**This phase is design only.** It covers agents, skills, knowledge and docs. It creates no `src/`, `netlify/functions/`, `netlify.toml` or `package.json` files. One exception, at the lead's direct request: `supabase/migrations/20261214202923_profiles.sql` (build step 6.1, written by Juno and tested on PGlite). Other SQL and TypeScript exist only as tested examples under `knowledge/`.

Done when:
- [x] `supabase-auth-engineer` exists, with its own skills, a knowledge folder (sourced notes plus examples that run) and a row in `docs/agent-brains.md`. The validator reports 0 errors for 13 agents.
- [x] D-007 (and any amendment notes) is drafted in `docs/decisions.md` with status **Proposed** and sources. Only the lead accepts it. **The lead accepted D-007 on 2026-12-14.**
- [x] Docs 03, 04, 05, README, the roster, CLAUDE.md, `docs/security/**`, `docs/design/ux/**` and the skills describe Supabase Auth consistently. The old password gate is gone or marked as superseded.
- [x] `bash knowledge/run-all-examples.sh` passes in full (baseline 35/35), plus the new examples: 52 passed, 0 failed on 2026-12-15.
- [x] The security review (T11) gives a go, and every finding is closed: F-01..F-14 closed on 2026-12-15 (review §5, §6). The migration may run on a throwaway project for live checks 1–6; the real project waits for Ward's go.
- [x] One docs-only commit series with `[skip netlify]` is pushed to `main` and to the working branch. No production deploy and no credits spent (D-004).

## 2. Ownership decisions (made by the orchestrator; Kit records them in T1)

| Path | Owner | Note |
|---|---|---|
| `src/auth/**` | `supabase-auth-engineer` | Browser Supabase client, session events, the sign-in, sign-up, OAuth and reset calls. No rendering |
| `supabase/**` (migrations, config; build phase) | `supabase-auth-engineer` | Through git only. Added to the console DENY list |
| `netlify/functions/_lib/supabase-auth.ts` | `supabase-auth-engineer` (author), `security-expert` (reviewer) | Carved out of Otto's `netlify/functions/**`. The most specific glob wins, the same rule as `tokens.css` |
| `netlify/functions/_lib/auth.ts` | `agent-console-engineer` (author), `security-expert` (reviewer) | Unchanged owners. It becomes the one guard every Function calls (`requireSuperAdmin`), built on `supabase-auth.ts` |
| Auth screens in the app (`src/ui/**`) | `frontend-engineer` | Built in the build phase from Wren's flows and Sable's visuals |
| Console sign-in and "not authorised" states (`console/**`) | `agent-console-engineer` | |
| `docs/architecture/auth.md`, `docs/decisions.md`, `docs/03-architecture.md`, `docs/README.md` | `software-architect` | Docs 03 §5 (CSP) and §7 (env vars) are reviewed by Penny |
| `docs/04-agent-console.md` | `agent-console-engineer` | |
| `docs/05-testing-and-accessibility.md` | `qa-engineer` | |
| `docs/agent-brains.md`, `docs/expert-roster.md`, `CLAUDE.md`, `knowledge/README.md`, `knowledge/run-all-examples.sh` | `meta-agent-builder` | Other experts send changes to these files as **Needs** |
| `docs/security/**` | `security-expert` | New folder |
| `knowledge/<agent>/**` | that agent | `knowledge/supabase-auth-engineer/**` is written by Kit in this phase |

The ownership of top-level docs was implicit until now. T1 writes it into roster §1 and the CLAUDE.md table, so the plan validator can check it.

## 3. Design baseline handed to the experts (Ellis confirms or overrules in T3)

Facts checked by the orchestrator on 2026-12-11:
- **Keys.** The publishable key (`sb_publishable_…`) is "Safe to expose online", and it "only reaches what Row Level Security allows". Secret keys (`sb_secret_…`) and the legacy `service_role` JWT bypass RLS. Supabase is deprecating `anon` and `service_role` "in early 2027". Source: <https://supabase.com/docs/guides/api/api-keys>
- **Default email sender.** "Supabase Auth will refuse to deliver messages to addresses that are not part of the project's team". It is limited to "2 messages per hour" on every plan. So **custom SMTP is required** before the public can sign up or reset a password. Source: <https://supabase.com/docs/guides/auth/auth-smtp>
- **Token verification.** Supabase advises: "rely on `supabase.auth.getClaims()`, or other high-quality JWT verification libraries". The JWKS endpoint "does not return any keys if you are not using asymmetric JWT signing keys". Source: <https://supabase.com/docs/guides/auth/jwts>

Baseline (to confirm with sources):
1. Functions verify the bearer access token on every request. The default is `getClaims()` with **asymmetric signing keys**, which verifies locally against the cached JWKS. Use `getUser()` (a round trip to the Auth server) where revocation matters, for example at Approve. Check `iss`, `aud = authenticated`, `exp`, and `role = authenticated` in the JWT.
2. **The role is never taken from the browser or the token.** Every request reads `public.profiles.role` with the caller's own token under RLS (`select role … where id = auth.uid()`). No secret key exists anywhere.
3. A custom access-token hook that puts the role into the JWT is **not used**. The role could stay stale until the token refreshes, and the per-request profile read is cheap. Ellis records the trade-off.
4. `profiles` has `id uuid primary key references auth.users on delete cascade`, and `role text not null default 'user' check (role in ('user','super_admin'))`. RLS is enabled. The only policy is a SELECT on the caller's own row, `using ((select auth.uid()) = id)`. There is no insert, update or delete policy, and UPDATE is revoked from `anon` and `authenticated`. A `security definer` trigger with `set search_path = ''` creates the row on `auth.users` insert, always with `'user'`, ignoring `raw_user_meta_data`, which the user can edit. The lead promotes their own account once in the SQL editor.
5. **Bearer tokens instead of cookies.** The browser doesn't attach an `Authorization` header by itself, so classic CSRF doesn't reach `/api/*`. Keep the `Origin` check and the no-CORS policy as defence in depth. The new main risk is XSS stealing a token from storage, so the strict CSP and safe rendering become more important.
6. Approve requires a recent sign-in (re-auth), checked from the token's `amr` timestamps or with `reauthenticate` (Ward decides, to verify). MFA (TOTP, `aal2`) for `super_admin` is an **option for the lead to decide**.
7. Background jobs are verified at enqueue. The job record stores the user id and role and is signed with `JOB_HMAC_KEY`. The background Function trusts only a valid HMAC and can't re-verify a token that may have expired by then. The identity can be up to about 15 minutes stale, and this is documented. Approve still rejects the job HMAC.
8. Google sign-in uses `signInWithOAuth({ provider: 'google' })` with the **PKCE** flow. The redirect allow-list holds exact production URLs only. ~~(plus localhost for development)~~ *Superseded by the security review (F-12): localhost goes only in a separate development Supabase project, and no wildcard is allowed at all (a `**` host pattern is an open redirect).* The Google client secret lives only in the Supabase dashboard.
9. Env vars: `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`, both public, used by the browser and read by Functions too, so there is one source of truth. Plus `JOB_HMAC_KEY` (secret). `CONSOLE_PASSWORD_HASH` and `SESSION_SECRET` are removed. Functions fail closed if `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY` or any `sb_secret_` value is set. The `dist/` scan fails on `sb_secret_` and on any JWT whose payload has `"role":"service_role"`.
10. CSP `connect-src` adds `https://<project-ref>.supabase.co`. Sign-in now happens at Supabase, so `/api/session` is gone. Its Netlify rate-limit rule (one of 2 on Free) is reassigned, and Supabase's own Auth rate limits cover sign-in.
11. D-001 ("no other servers, no third-party backends") is **amended by D-007**: hosted Supabase Auth plus one `profiles` table. Blobs stays the console's only data store. A paused Supabase project (Free plan inactivity, to verify) locks the lead out of the console but not the public beach app. Ellis documents the fallback.

Already recorded in the repo: `CONSOLE_COMMITS_ENABLED`, the production-only Approve guard (D-003) and the 2 rate-limit rules (D-004). **Not yet recorded anywhere** (checked with grep on 2026-12-11): diff-hash binding, re-auth at Approve, the narrowed allow-list (deny `console/**`, `src/console/**`, `src/pwa/**`, `docs/decisions.md`, `docs/security/**`), the separate `GITHUB_READ_TOKEN`, `JOB_HMAC_KEY`, and "Functions import only types from `src/**`". Ward writes them into `docs/security/console-rules.md` in T6. The `llm-agent-security` skill still has the old, wider allow-list, and Kit fixes it in T10.

## 4. Waves and task board

| Wave | Task | Owner | Status |
|---|---|---|---|
| 1 | T1: new agent, skills, brains, roster, CLAUDE.md team table and owners, validator | meta-agent-builder (Kit) | done |
| 1 | T2: `knowledge/supabase-auth-engineer/` notes and examples, runner, knowledge README | meta-agent-builder (Kit) | done |
| 1 | T3: `docs/architecture/auth.md`, D-007 Proposed, docs/03, docs/README | software-architect (Ellis) | done |
| 1 | T4: `docs/design/ux/auth-flows.md` | ux-designer-apple-hig (Wren) | done |
| 1 | T5: OAuth and sessions in installed PWAs, service-worker rules for auth | mobile-pwa-expert (Pip) | done |
| 2 | T6: `docs/security/` threat model and console rules; retire the password-gate example; scan patterns | security-expert (Ward) | done |
| 2 | T7: docs/04 super_admin gate on every route; build order | agent-console-engineer (Otto) | done |
| 2 | T8: docs/05 auth test plan | qa-engineer (Tess) | done |
| 2 | T9: Netlify knowledge (env, CSP, rate limits, secret-key guard); review docs/03 §5 and §7 | netlify-engineer (Penny) | done |
| 3 | T10: update existing skills and CLAUDE.md rules; apply runner and README lines | meta-agent-builder (Kit) | done |
| 3 | T11: security review of T1–T9 | security-expert (Ward) | done |
| 4 | T12: close the board, final checks, commit and push | orchestrator, then the main session | done |

Fix-ups from T9 and T11 go back to the file owner as an extra round inside wave 3 or 4. Sable (visual spec of the auth forms) and the build itself are deferred to the build phase (§6).

## 5. Questions for the lead

1. ~~**Accept D-007**~~ **Done: accepted by the lead on 2026-12-14.** The questions below stay open.
2. **MFA for `super_admin`?** TOTP is the option. Recommended, because this account can commit to `main`.
3. **What does a regular `user` get?** Today only an account. Is sign-up open to everyone, and should there be a CAPTCHA against sign-up abuse?
4. ~~**Deploy Previews in the redirect allow-list?**~~ *Superseded by the security review (F-12): no Deploy Preview or wildcard redirect URLs; use exact URLs only.*
5. **Custom SMTP provider.** It is needed for sign-up and reset emails to reach the public, and it is another third-party service.

## 6. Build phase (D-007 accepted 2026-12-14; step 1 started: the profiles migration exists)

In order, each with tests and a security review:
1. `supabase/` migrations (profiles, trigger, RLS, revokes). Owner: supabase-auth-engineer, tested in CI like the PGlite example.
2. `_lib/supabase-auth.ts` (verify the token, read the role). Owner: supabase-auth-engineer, reviewed by Ward.
3. `_lib/auth.ts` `requireSuperAdmin`, wired into every Function. Owner: Otto, reviewed by Ward.
4. `src/auth/**`. Owner: supabase-auth-engineer.
5. Auth screens and the console gate. Remy and Otto, from Wren's flows and Sable's visuals.
6. Tests. Tess, with the 401/403 matrix and the RLS cases from docs/05.
7. Penny: env vars, CSP and the build-time secret scan.
8. **One batched production deploy (15 credits, D-004)**, then the smoke test.
