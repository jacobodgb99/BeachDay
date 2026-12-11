# 01 · `netlify.toml` and the ignore-build command

**What good looks like:** one `netlify.toml` that builds, scans `dist/` for secrets, sets cache headers so `sw.js` updates promptly, and **skips builds** when only docs, agent files, knowledge or tests changed. On the Free plan each production deploy costs 15 of 300 monthly credits (D-004).

Sources:
- Ignore builds: <https://docs.netlify.com/build/configure-builds/ignore-builds/>. Quote: "An exit code of `1` indicates the contents have changed and the build process continues as usual. An exit code of `0` indicates that there are no changes and the build should stop." Also: "The `ignore` command won't cancel a build triggered by a build hook, regardless of exit code."
- File-based configuration: <https://docs.netlify.com/build/configure-builds/file-based-configuration/>
- Custom headers: <https://docs.netlify.com/manage/routing/headers/>

## Files
- `netlify.toml`: build, ignore, functions and headers.
- `scripts/ignore-build.sh`: `git diff --quiet` with `:(exclude)` pathspecs. Unknown or missing `CACHED_COMMIT_REF` → build (fail safe: deploying costs credits, skipping a real change ships stale code).
- `test-ignore.sh`: parses the toml with Python `tomllib`, then builds a throwaway git repo and checks the exit codes.

## Run
```bash
bash test-ignore.sh
```
Result when written (2026-12-11): `toml OK: 3 header rules` and 4/4 PASS (docs-only skips with 0; code change, missing ref and unknown ref build with 1).

## Notes
- `[build.environment]` values exist at build time only; Functions don't see variables declared in `netlify.toml`. Put runtime secrets in the Netlify UI.
- Rate limits for Functions can't be set in `netlify.toml`; they go in the Function's `config` (see example 02).
- A commit message containing `[skip netlify]` also skips; use it only for commits that really shouldn't deploy (CLAUDE.md).
