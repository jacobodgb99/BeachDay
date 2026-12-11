# 03 · Idempotent background job in Netlify Blobs

**What good looks like:** an agent job that runs in a background Function and survives Netlify's automatic retries without running twice or committing twice. It uses `onlyIfNew` to enqueue, an ETag-conditional (`onlyIfMatch`) claim with a heartbeat lease, and owner-only conditional checkpoints, all in a `strong`-consistency store.

Sources:
- Netlify Blobs: <https://docs.netlify.com/build/data-and-storage/netlify-blobs/>. "`onlyIfMatch`: when set, the write will only succeed if the entry exists and has an ETag matching this value". "`onlyIfNew`: … only succeed if the entry does not exist". The docs show these "to do atomic, conditional writes". They also say: "If two overlapping calls try to write the same object, the last write wins. Netlify Blobs does not include a concurrency control mechanism."
- Background functions: <https://docs.netlify.com/build/functions/background-functions/>. A failed run is retried after 1 minute and then after 2 minutes.

## Files
- `jobs.ts`: `enqueue`, `claim(store, id, owner, now)` (queued → running, or take over only when the heartbeat is older than `LEASE_MS` = 45 s), and `checkpoint` (owner-only, conditional, refreshes the heartbeat).
- `jobs.test.ts`: runs against the **real `@netlify/blobs` client** and its local `BlobsServer` (`@netlify/blobs/server`, the server `netlify dev` uses).

## Run
From `knowledge/`:
```bash
node --test netlify-engineer/examples/03-blobs-idempotent-job/jobs.test.ts
```
Result when written (2026-12-11, `@netlify/blobs` 11.1.13): 5 pass, 0 fail.

## Finding: the local server doesn't serialise conditional writes
In the race probe, **3 of 3** simultaneous `onlyIfMatch` claims with the same ETag succeeded. `BlobsServer.put` checks `If-Match` and then writes with `await`s in between, so it isn't atomic. Consequences:
- Don't use `netlify dev` or the local server to prove race safety. Test retries the way they happen (sequentially, minutes apart), as test 2 does.
- Don't rely on the claim alone for the one action that must never repeat: the GitHub commit. That step is also guarded by the fast-forward-only ref update and the base-SHA staleness check (agent-console-engineer example 03), so a duplicate run fails at GitHub instead of committing twice.
