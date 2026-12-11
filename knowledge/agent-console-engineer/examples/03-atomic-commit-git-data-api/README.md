# Example 3: Approve → one atomic, fast-forward-only commit on `main`

What good looks like (GitHub REST docs for refs, trees and commits, plus REST best practices):
- Multi-file proposals become **one commit**: ref → commit → tree with `base_tree` → new commit with `parents: [head]` → `PATCH` ref with `force: false`.
- Deletes use `sha: null` in the tree entry.
- **Staleness:** if `main` moved and touched a proposed path, the commit stops with `StaleError` and writes nothing. If it touched other paths, the commit goes on top of the new head.
- A non-fast-forward `PATCH` (422) is re-checked once, never forced.
- Requests are **serial** with a gap between writes (GitHub secondary rate limits).
- The approve Function refuses outside `context.deploy.context === "production"` (D-003).
- The commit message names the agent and proposal and has no `[skip ci]`, so Netlify deploys.

`mock-github.ts` is an in-memory Git Data API that enforces fast-forward updates and records concurrency. The response shapes match a real call made on this repo on 2026-12-11 (`GET /contents/README.md` returned `type, encoding: "base64", sha, size, path`; `GET /git/ref/heads/main` returned `object.sha`).

Run: `node --test commit.test.ts`

Output (2026-12-11):
```
# GET /git/ref/heads/main → GET /git/commits/1197955e… → POST /git/trees → POST /git/commits → PATCH /git/refs/heads/main
# pass 4
# fail 0
```
