---
name: github-rest-and-git
description: "Commit approved changes to GitHub with the REST API and a fine-grained PAT: Git Data API atomic commits, fast-forward-only ref updates to main, staleness checks, serial writes under secondary rate limits, and normal git hygiene. Use when building the approve flow or doing any git or GitHub work."
---

# GitHub REST and git (E11)

Owner: agent-console-engineer. Shared by: security-expert, netlify-engineer, orchestrator. Full detail: `docs/04-agent-console.md` §4–5.3.

## Token (D-005)
Fine-grained PAT, **only the BeachDay repo**, **Contents: Read and write**, no Workflows, 90-day expiry, stored as `GITHUB_TOKEN` in Netlify. Used only in the approve Function. A second token, `GITHUB_READ_TOKEN` (same recipe, Contents **read-only**), is the only GitHub credential the background job holds, so a prompt-injected job has no write access. Both are visible to every Function on Free (D-004); a grep test keeps each in its one file.

## Atomic commit straight to `main` (D-003)
1. `GET /repos/{o}/{r}/git/ref/heads/main` → head SHA → `GET …/git/commits/{sha}` → tree.
2. Staleness: if head moved past the proposal's `baseSha` and touched the same paths → mark `stale`.
3. `POST …/git/trees` with `base_tree` and entries `{path, mode: "100644", type: "blob", content}` (`sha: null` deletes).
4. `POST …/git/commits` `{message, tree, parents: [head]}`.
5. `PATCH …/git/refs/heads/main` `{sha, force: false}` (fast-forward only). On failure retry once from step 1.
Message: `agent(<name>): <summary>` + `Proposal: <id>` + `Approved-via: Beach Day Agent Console`. No `[skip ci]` on app changes.

## Guards
Only when `context.deploy.context === "production"` and `CONSOLE_COMMITS_ENABLED === "true"`; only for a verified `super_admin` with a recent sign-in (D-007, Accepted 2026-12-14) and a matching diff hash; only after re-validating the allow-list and secret scan; only for a `pending` proposal. Order (review D4): strong read of the proposal (keep its ETag), diff hash, re-validation, then the ETag-conditional claim to `approving` (412 gives `409 not_pending`). A refusal before the claim writes nothing to the proposal (it stays `pending`; an audit entry is written); `failed` is only for errors after the claim.

## Rate limits
Mutating requests **serially**, ~1 s apart; honour `retry-after`; secondary limits ≈ 80 content-creating requests/min.

## Git hygiene (everyone)
Small focused commits, clear messages, never commit secrets or `.env` files; docs-only commits may use `[skip netlify]` (D-004).
