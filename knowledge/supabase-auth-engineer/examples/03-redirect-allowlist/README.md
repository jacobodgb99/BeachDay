# Example 3: redirect checks (open-redirect resistance)

What good looks like (sources in `../../docs/redirect-urls-and-pkce.md`):
- `redirectTo` / `emailRedirectTo` values sent to Supabase are built from a fixed list: an exact origin and an exact callback path. They are parsed with `URL` and compared by part. No prefix or suffix matching, no userinfo, no fragment, no backslashes or control characters, https only (localhost only when development is switched on).
- The "go here after sign-in" value the app keeps (`next`) is a same-origin path. `//host`, `/\host`, `/%2f%2fhost`, `/<TAB>/host`, `https://...` and `javascript:` fall back to `/`.
- The production **Redirect URLs list** in the Supabase dashboard holds exact callback URLs only. A linter flags `localhost`, `http`, wildcards in the host or path, other origins, and look-alike hosts such as `beach-day.example.evil.example`.

## Files
- `redirects.ts`: `safeRedirectTo`, `safeNext`, `lintAllowList`.
- `redirects.test.ts`: 7 tests.
- `lint-allowlist.ts`: command line linter (one URL per line). `allowlist.good.txt` passes, `allowlist.bad.txt` (includes the Netlify preview wildcard from Supabase's own docs) must fail.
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
- Tests: `tests 7, pass 7, fail 0`.
- Good list: `2 entries, 0 flagged`, exit 0.
- Bad list: 5 entries, 6 flags, exit 1 (for example `FLAG  https://**--my_org.netlify.app/**  ->  wildcard in the host (matches preview or attacker-controlled hosts)`).
- Mutations tried on a scratch copy of `redirects.ts`: removing the userinfo, fragment, control-character or path checks each fails a test. The three checks in `safeNext` that stop `//host` (the `startsWith('//')` test, the decoded test and the same-origin test) overlap on purpose; removing any one of them alone is not visible, removing all three fails the tests.

## Not covered
- Supabase's own matching of wildcard patterns (this only lints the entries, it does not reimplement the matcher).
- What the callback page does with `code` and `error_description` (frontend and PWA notes).
