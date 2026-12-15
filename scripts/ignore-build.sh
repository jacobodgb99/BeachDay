#!/usr/bin/env bash
# Netlify ignore command for Beach Day (D-004: batch changes, don't spend credits on docs).
# Netlify sets CACHED_COMMIT_REF (last deployed commit) and COMMIT_REF (this commit).
# Exit 0  -> cancel the build.  Exit 1 -> continue the build.
# `git diff --quiet` exits 0 when there is no difference, 1 when there is one,
# so it maps straight onto Netlify's convention.
set -u
base="${CACHED_COMMIT_REF:-}"
head="${COMMIT_REF:-HEAD}"
# First deploy, or the cached ref is unknown (shallow clone): always build.
if [ -z "$base" ] || ! git cat-file -e "$base^{commit}" 2>/dev/null; then
  echo "ignore-build: no usable CACHED_COMMIT_REF, building"; exit 1
fi
git diff --quiet "$base" "$head" -- . \
  ':(exclude)docs/**' ':(exclude).claude/**' ':(exclude)knowledge/**' \
  ':(exclude)tests/**' ':(exclude)supabase/**' ':(exclude)*.md'
status=$?
if [ $status -eq 0 ]; then echo "ignore-build: only docs/agents/knowledge/tests/supabase changed, skipping"; exit 0; fi
if [ $status -eq 1 ]; then echo "ignore-build: deployable files changed, building"; exit 1; fi
echo "ignore-build: git error ($status), building to be safe"; exit 1
