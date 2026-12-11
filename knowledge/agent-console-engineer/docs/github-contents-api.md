# GitHub REST: repository contents

Source: <https://docs.github.com/en/rest/repos/contents> (API version 2022-11-28).

## Get repository content
`GET /repos/{owner}/{repo}/contents/{path}?ref={branch|sha}`
- Fine-grained token permission: **"Contents" repository permissions (read)**.
- Size: "1 MB or smaller: All features of this endpoint are supported. Between 1-100 MB: Only the raw or object custom media types are supported… Greater than 100 MB: This endpoint is not supported."
- Response for a file: `{ type: "file", encoding: "base64", content, sha, path, size, … }`. `sha` is the **blob SHA**, which you need for updates.
- `Accept: application/vnd.github.raw+json` returns the raw bytes.
- Status codes: 200, 302, 304, 403, 404.

## Create or update file contents
`PUT /repos/{owner}/{repo}/contents/{path}`
| Body field | Required | Notes |
|---|---|---|
| `message` | yes | commit message |
| `content` | yes | "The new file content, using Base64 encoding." |
| `sha` | when updating | "The blob SHA of the file being replaced." |
| `branch` | no | default branch if omitted |
| `committer`, `author` | no | `name` and `email` both required if given (else 422) |
- Fine-grained permission: **"Contents" (write)**; files under `.github/workflows` also need **"Workflows" (write)**, which our token deliberately doesn't have (D-005).
- Status codes: **200** updated, **201** created, 404, **409** conflict (stale `sha`), **422** validation failed.
- Quote: "If you use this endpoint and the 'Delete a file' endpoint in parallel, the concurrent requests will conflict and you will receive errors. You must use these endpoints serially instead."
- Each PUT is **one commit per file**. For multi-file proposals use the Git Data API (`github-git-data-commits.md`) to get one atomic commit.

## Headers to send
`Authorization: Bearer <fine-grained PAT>`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28`, and a `User-Agent`.
