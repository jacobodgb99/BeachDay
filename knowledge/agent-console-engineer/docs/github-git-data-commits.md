# GitHub REST: one atomic commit with the Git Data API

Sources:
- Git references: <https://docs.github.com/en/rest/git/refs>
- Git trees: <https://docs.github.com/en/rest/git/trees>
- Git commits: <https://docs.github.com/en/rest/git/commits>
- Rate limits: <https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api>
- Best practices: <https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api>

## Sequence (all need "Contents" write on a fine-grained PAT)
1. `GET /repos/{o}/{r}/git/ref/heads/main` → `object.sha` (head commit).
2. `GET /repos/{o}/{r}/git/commits/{head}` → `tree.sha` (base tree).
3. `POST /repos/{o}/{r}/git/trees` with `base_tree` and `tree: [{ path, mode: "100644", type: "blob", content }]`.
   - `base_tree`: "a new Git tree object will be created from entries in the Git tree object pointed to by `base_tree`" plus your entries.
   - `mode`: "one of 100644 for file (blob), 100755 for executable (blob), 040000 for subdirectory (tree), 160000 for submodule (commit), or 120000 for… a symlink".
   - Delete a file: `sha: null` ("If the value is null then the file will be deleted").
4. `POST /repos/{o}/{r}/git/commits` with `{ message, tree, parents: [head] }`. "For a single parent, an array of one SHA should be provided."
5. `PATCH /repos/{o}/{r}/git/refs/heads/main` with `{ sha: newCommit, force: false }`. `force`: "Leaving this out or setting it to false will make sure you're not overwriting work." If `main` moved meanwhile, GitHub rejects it (not a fast-forward). Then re-check staleness and retry once.

## Rate limits (quotes)
- Personal tokens: "5,000 requests per hour".
- Secondary: "No more than 100 concurrent requests"; "no more than 80 content-generating requests per minute and no more than 500 content-generating requests per hour".
- "Make requests serially instead of concurrently." "If you are making a large number of POST, PATCH, PUT, or DELETE requests, wait at least one second between each request."
- "If the `retry-after` response header is present, you should not retry your request until after that many seconds has elapsed." If `x-ratelimit-remaining` is 0, wait until `x-ratelimit-reset` (UTC epoch seconds).

## Beach Day approve flow
Steps 1–5 run serially, only in the production context, only after re-validating the proposal (D-003). Commit message: `agent(<name>): <summary>` + `Proposal: <id>` + `Approved-via: Beach Day Agent Console`. See `examples/03-atomic-commit-git-data-api`.
