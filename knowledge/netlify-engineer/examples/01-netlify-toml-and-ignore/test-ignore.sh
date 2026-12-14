#!/usr/bin/env bash
# Proves the ignore command's exit codes in a throwaway git repo, and that netlify.toml parses.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
python3 - "$here/netlify.toml" <<'PY'
import sys, tomllib
c = tomllib.load(open(sys.argv[1], "rb"))
assert c["build"]["publish"] == "dist"
assert c["build"]["ignore"].endswith("ignore-build.sh")
assert "headers" not in c, "headers live in public/_headers only (example 04), never in both places"
assert "node scripts/build-headers.mjs" in c["build"]["command"]
froms = [r["from"] for r in c["redirects"]]
assert "/console/*" in froms and "/auth/*" in froms
print("toml OK: no [[headers]], build-headers step present,", len(c["redirects"]), "redirects")
PY
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
cd "$tmp" && git init -q && git config user.email t@example.com && git config user.name t
mkdir -p src docs knowledge/x supabase/migrations && echo a > src/main.ts && echo a > docs/x.md && git add . && git commit -qm init
c0=$(git rev-parse HEAD)
expect() { # expect <code> <label>
  CACHED_COMMIT_REF="$c0" COMMIT_REF="$(git rev-parse HEAD)" bash "$here/scripts/ignore-build.sh" >/dev/null
  got=$?; [ "$got" = "$1" ] && echo "PASS $2 (exit $got)" || { echo "FAIL $2 (exit $got, want $1)"; exit 1; }
}
echo b >> docs/x.md && echo n > README.md && git add . && git commit -qm docs && expect 0 "docs-only change skips"
echo b >> knowledge/x/a.ts && echo b >> supabase/migrations/1.sql && git add . && git commit -qm "knowledge + supabase" && expect 0 "knowledge and supabase changes skip"
echo b >> src/main.ts && git commit -qam code && expect 1 "code change builds"
c0=""; expect 1 "missing CACHED_COMMIT_REF builds"
c0=deadbeef; expect 1 "unknown cached ref builds"
echo "all ignore-build checks passed"
