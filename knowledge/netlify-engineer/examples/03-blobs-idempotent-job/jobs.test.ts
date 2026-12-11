import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getStore } from "@netlify/blobs";
import { BlobsServer } from "@netlify/blobs/server";
import { enqueue, claim, checkpoint, type Job } from "./jobs.ts";

let server: BlobsServer, dir: string, store: ReturnType<typeof getStore>;
const token = "local-test-token";

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "blobs-"));
  server = new BlobsServer({ directory: dir, token });
  const { port } = await server.start();
  const url = `http://localhost:${port}`;
  store = getStore({ name: "jobs", siteID: "site-1", token, edgeURL: url, uncachedEdgeURL: url, consistency: "strong" });
});
after(async () => { await server.stop(); await rm(dir, { recursive: true, force: true }); });

test("enqueue is idempotent (onlyIfNew)", async () => {
  assert.equal(await enqueue(store, "j1"), true);
  assert.equal(await enqueue(store, "j1"), false);
});

test("retries: a live run is not stolen; a crashed run is resumed from its checkpoint", async () => {
  await enqueue(store, "j2");
  const t0 = 1_000_000;
  const a = await claim(store, "j2", "a", t0);
  assert.equal(a?.owner, "a");
  assert.equal(await checkpoint(store, "j2", "a", { round: 2 }, t0 + 30_000), true);
  // Retry 1 arrives while "a" is still heartbeating: refused.
  assert.equal(await claim(store, "j2", "b", t0 + 60_000), null);
  // "a" crashes; retry 2 arrives after the lease ran out: takes over at round 2.
  const c = await claim(store, "j2", "c", t0 + 120_000);
  assert.equal(c?.owner, "c");
  assert.equal(c?.round, 2);
  // The crashed owner can no longer write.
  assert.equal(await checkpoint(store, "j2", "a", { round: 3 }, t0 + 121_000), false);
});

test("local-server race probe (not a production guarantee; see README)", async () => {
  await enqueue(store, "j5");
  const results = await Promise.all(["a", "b", "c"].map((o) => claim(store, "j5", o, 5_000_000)));
  const n = results.filter(Boolean).length;
  console.log(`# local BlobsServer: ${n} of 3 simultaneous onlyIfMatch claims succeeded`);
  assert.ok(n >= 1);
});

test("only the owner can checkpoint; done jobs are not reclaimed", async () => {
  await enqueue(store, "j3");
  const job = (await claim(store, "j3", "a"))!;
  assert.equal(await checkpoint(store, "j3", "b", { round: 1 }), false);
  assert.equal(await checkpoint(store, "j3", job.owner!, { round: 1 }), true);
  assert.equal(await checkpoint(store, "j3", job.owner!, { status: "done", result: "proposal p1" }), true);
  assert.equal(await claim(store, "j3", "c"), null);
});

test("stale ETag write is rejected (last write would otherwise win)", async () => {
  await enqueue(store, "j4");
  const before = await store.getWithMetadata("jobs/j4", { type: "json" });
  await store.setJSON("jobs/j4", { id: "j4", status: "running", round: 2, owner: "x" });
  const { modified } = await store.setJSON("jobs/j4", { id: "j4", status: "done", round: 0 }, { onlyIfMatch: before!.etag });
  assert.equal(modified, false);
});
