# Netlify Blobs

Source: <https://docs.netlify.com/build/data-and-storage/netlify-blobs/>

## API
- `getStore(name)` or `getStore({ name, consistency: "strong" })`. In Functions, `siteID` and `token` "are all set for you".
- `set(key, value, { metadata, onlyIfMatch, onlyIfNew })`, `setJSON(...)`, `get(key, { type: "json" })`, `getWithMetadata` (returns `etag`), `list({ prefix })`, `delete`.
- Writes return `{ modified, etag }`: "`modified`: Whether the operation has actually generated a new entry."
- `onlyIfNew`: "the write will only succeed if the entry does not exist". `onlyIfMatch`: "only succeed if the entry exists and has an ETag matching this value". These give atomic conditional writes, used for claiming a job and for approve.

## Consistency (quotes)
- "By default, the Netlify Blobs API uses an eventual consistency model… Updates and deletions are guaranteed to be propagated to all edge locations within 60 seconds."
- Opt in to `strong` "for an entire store or for individual read operations", at "the cost of slower reads". Beach Day uses strong for jobs, proposals and counters.
- "If multiple write calls to the same key are issued, the last write wins." Hence conditional writes. The docs also say "Netlify Blobs does not include a concurrency control mechanism", and suggest building "an object-locking mechanism" (the conditional writes are that mechanism).
- Checked locally (examples/03): the `@netlify/blobs` local `BlobsServer` let 3 of 3 simultaneous `onlyIfMatch` writes with the same ETag succeed. Don't prove race safety with `netlify dev`, and back every irreversible step with a second guard (for example GitHub's fast-forward-only ref update).

## Security (quotes)
- "We encrypt your blobs at rest and in transit." "Your blobs can only be accessed through your own site."
- "Do not allow incoming requests for arbitrary keys if you have sensitive data. Treat user input as unsafe and scope your keys with something that callers cannot tamper with." → keys like `conversations/{userId}/{id}`, never a raw client string.

## Limits
Store names: no `/` or `:`, at most 64 bytes. Keys: not empty, can't start with `/`. Site-wide stores don't follow the functions region automatically.

## Beach Day stores
`conversations` · `jobs` · `proposals` · `counters` (rate limits, token budget, credit estimate) · `audit`. With Supabase Auth (D-007, Accepted 2026-12-14) there is no `sessions` store: sessions are Supabase's. Key conversation and counter entries by the verified user id (`sub`), never by a raw client string.
