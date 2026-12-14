# Example 3: redirect checks (open-redirect resistance)

What good looks like (sources in `../../docs/redirect-urls-and-pkce.md`):
- `redirectTo` / `emailRedirectTo` values sent to Supabase are built from a fixed list: an exact origin and an exact callback path. They are parsed with `URL` and compared by part. No prefix or suffix matching, no userinfo, no fragment, no backslashes or control characters, https only, and **no localhost exception** (local development uses a separate Supabase project with its own list; AUTH-RED-04). Canonical callback paths: `/auth/callback` (Google PKCE return only) and `/auth/confirm` (every email link: `?token_hash=...&type=email|recovery`).
- The "go here after sign-in" value the app keeps (`next`) is a same-origin path. `//host`, `/\host`, `/%2f%2fhost`, `/<TAB>/host`, `https://...` and `javascript:` fall back to `/`.
- The production **Redirect URLs list** in the Supabase dashboard holds exact callback URLs only. A linter flags **every wildcard** (`*`, `**`, `?`, `[..]`, even a lone `*`), `localhost`, `http`, other origins, and look-alike hosts such as `beach-day.example.evil.example`.

## Files
- `redirects.ts`: `safeRedirectTo`, `safeNext`, `lintAllowList`.
- `redirects.test.ts`: 8 tests.
- `lint-allowlist.ts`: command line linter (one URL per line). `allowlist.good.txt` passes, `allowlist.bad.txt` (includes the Netlify preview wildcard from Supabase's own docs, a lone `*` and localhost) must fail.
- `https://beach-day.example` is a placeholder origin, not the real site.

## Run
From this folder:
```bash
node --test redirects.test.ts
```
```bash
node lint-allowlist.ts allowlist.good.txt
```
```bash
node lint-allowlist.ts allowlist.bad.txt   # must FAIL
```
Results when written (2026-12-11):
- Tests: `tests 8, pass 8, fail 0`.
- Good list: `2 entries, 0 flagged`, exit 0.
- Bad list: `8 entries, 8 flagged`, exit 1 (for example `FLAG  *  ->  wildcard (* ** ? [..]) is not allowed: list the exact callback URL`).
- Updated 2026-12-14: `/auth/reset` became `/auth/confirm`; the lint refuses every wildcard and has no localhost exception (a test for each).
- Mutations tried on a scratch copy of `redirects.ts`: removing the userinfo, fragment, control-character or path checks each fails a test. The three checks in `safeNext` that stop `//host` (the `startsWith('//')` test, the decoded test and the same-origin test) overlap on purpose; removing any one of them alone is not visible, removing all three fails the tests.

## Not covered
- Supabase's own matching of wildcard patterns (this only lints the entries, it does not reimplement the matcher).
- What the callback page does with `code` and `error_description` (frontend and PWA notes).
