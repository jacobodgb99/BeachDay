# Example 3: path allow-list, content checks, the post-build secret scan and the Function import boundary

Rules: `docs/security/console-rules.md` §3 (allow-list), §5 (import boundary), §6 (secrets). Supabase Auth is the design (D-007, **accepted** 2026-12-14).

What good looks like:
- **Deny wins over allow.** Server and config paths (`netlify/**`, `netlify.toml`, `package*.json`, `.github/**`, `.claude/**`, `public/sw.js`, `public/_headers`) are never changeable by agents. With D-007 the list also denies the console (`console/**`, `src/console/**`), install code (`src/pwa/**`), sign-in code and pages (`src/auth/**`, the Vite entry `auth/**` and any static file under `public/auth/**`, review D5), the migrations (`supabase/**`), the guard's contract (`src/types/auth.ts`) and the rules themselves (`docs/decisions.md`, `docs/security/**`, `tests/security/**`).
- Path checks reject absolute paths, `..` and `.`, backslashes, NUL, drive letters, non-normalised paths (`src//a.ts`) and long paths. That covers every bypass case in `docs/05-testing-and-accessibility.md` §1.2.
- Content checks catch secret-shaped strings (`sk-ant-`, `github_pat_`, `ghp_`, private keys, **`sb_secret_`**, a **JWT whose payload says `"role":"service_role"`**), `process.env` in browser code, the Supabase session storage key (`sb-<ref>-auth-token`) outside `src/auth/**`, unknown actions, files over 200 KB and more than 10 files per proposal. Public values pass: `sb_publishable_…`, the anon JWT and docs that name the forbidden variables.
- **Red flags** don't block. They label browser code that reads storage or cookies, mentions Supabase, navigates or sends data elsewhere, runs dynamic code, adds scripts or frames, or uses an absolute URL to a new host. The review screen shows them and the Approve confirmation names them. Tokens now live in `localStorage` on the same origin as every allowed file, which is why storage access is a flag.
- The **post-build scan** (`scan-dist.ts`) replaces Netlify secret scanning on the Free plan (D-004). It checks the values of `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `GITHUB_READ_TOKEN`, `JOB_HMAC_KEY` and any other non-`VITE_` variable whose name looks secret. It also checks key prefixes (now including `sb_secret_`) and service_role JWTs. Vite embeds every `VITE_*` value in the bundle, so **any `VITE_*` variable other than `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` fails the build**, even before anything has leaked (Penny's rule, T9). It also fails on any variable caught by the **canonical forbidden-secret rule** (`forbiddenEnv()`, console rules §6.1): a name matching `/(^|_)SERVICE_(ROLE|KEY)|^(VITE_|NEXT_PUBLIC_)?SUPABASE_.*(SECRET|JWT|SERVICE)/i` even when empty, or a value that contains `sb_secret_` or a service_role JWT. It fails on a set `VITE_SUPABASE_PUBLISHABLE_KEY` that doesn't start with `sb_publishable_` too. This is the reference that `_lib/supabase-auth.ts` (Juno), Penny's example 02 and doc 05 AUTH-ENV-01/02 follow. The report never prints a secret.
- The **import boundary** (`check-imports.ts`): files under `netlify/functions/**` may import only **types** from `src/**` (`import type`, `export type`, or `{ type A }` only). Agents can change `src/**`, so a runtime import would run their code next to the secrets.

Run:
```bash
node --test allowlist.test.ts
node scan-dist.ts dist
node check-imports.ts <repo-root>
```
Output (2026-12-15, Node 22.23.5):
```
# tests 9
# pass 9
# fail 0
```
```
Secret scan passed.                                   (folder with the public URL and sb_publishable_ key)
Secret scan FAILED:                                   (folder with a fake sb_secret_ key)
…/leak/a.js: matches sb_secret_[A…
exit=1
Import boundary FAILED:
netlify/functions/bad.mts: runtime import from src/: ../../src/score/score.ts
exit=1
Import boundary passed.                               (import type only)
```
Mutations tried on a scratch copy, and each one failed at least one test: dropping the service_role JWT check, the `sb_secret_` prefix, the unexpected-`VITE_` check, the `src/auth/**` or `console/**` deny entries, the session-key check, treating every import as type-only, and ignoring bare, dynamic and `require` imports. Added 2026-12-15: dropping `auth/**`; `startsWith` instead of a substring for `sb_secret_`; skipping empty forbidden names; dropping the `SERVICE_KEY` alternative; and dropping the publishable-prefix check.

Not covered: TypeScript path aliases (for example `@/types`). If the build adds aliases, extend `intoSrc` in `check-imports.ts`, or ban aliases in Functions.
