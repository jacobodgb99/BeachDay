# Example 3: path allow-list, content checks and the post-build secret scan

What good looks like:
- **Deny wins over allow.** Server and config paths (`netlify/**`, `netlify.toml`, `package*.json`, `.github/**`, `.claude/**`, `public/sw.js`, `public/_headers`) are never changeable by agents.
- Path checks reject absolute paths, `..` and `.`, backslashes, NUL, drive letters, non-normalised paths (`src//a.ts`) and long paths. That covers every bypass case listed in `docs/05-testing-and-accessibility.md` §1.2.
- Content checks catch secret-shaped strings, `process.env` in browser code, files over 200 KB and more than 10 files per proposal.
- The **post-build scan** (`scan-dist.ts`) replaces Netlify secret scanning on the Free plan (D-004). It checks real env **values** and key prefixes, and its report never prints the secret.

Run:
```bash
node --test allowlist.test.ts
node scan-dist.ts dist
```
Output (2026-12-11):
```
# pass 4
# fail 0
```
```
Secret scan passed.                      (clean folder)
Secret scan FAILED:                      (folder with a fake key)
/tmp/d1/a.js: matches sk-ant-[A-Za…
exit=1
```
