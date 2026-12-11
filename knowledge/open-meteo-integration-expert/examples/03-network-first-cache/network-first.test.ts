// Run: node --test network-first.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { networkFirst, type CacheLike } from "./network-first.ts";

class MemoryCache implements CacheLike {               // stands in for Cache Storage in tests
  private m = new Map<string, Response>();
  async match(r: Request | string) { const x = this.m.get(typeof r === "string" ? r : r.url); return x?.clone(); }
  async put(r: Request | string, res: Response) { this.m.set(typeof r === "string" ? r : r.url, res.clone()); }
}
const URL_ = "https://api.open-meteo.com/v1/forecast?latitude=25.79&longitude=-80.13&hourly=temperature_2m";
const ok = (async () => Response.json({ hourly: { temperature_2m: [80] } })) as typeof fetch;
const at = (iso: string) => () => new Date(iso);

test("fresh network response is returned and cached with its fetch time", async () => {
  const cache = new MemoryCache();
  const r = await networkFirst(new Request(URL_), cache, { fetchFn: ok, now: at("2026-12-11T12:42:00Z") });
  assert.equal(r.source, "network");
  assert.deepEqual(await r.response.json(), { hourly: { temperature_2m: [80] } });
  assert.equal((await cache.match(URL_))!.headers.get("x-fetched-at"), "2026-12-11T12:42:00.000Z");
});

test("429 from Open-Meteo falls back to the cached copy and keeps it", async () => {
  const cache = new MemoryCache();
  await networkFirst(new Request(URL_), cache, { fetchFn: ok, now: at("2026-12-11T12:42:00Z") });
  const limited = (async () => new Response('{"error":true,"reason":"Daily API request limit exceeded."}',
    { status: 429, headers: { "retry-after": "183" } })) as typeof fetch;
  const r = await networkFirst(new Request(URL_), cache, { fetchFn: limited });
  assert.equal(r.source, "cache");
  assert.equal(r.reason, "HTTP 429, retry after 183 s");
  assert.equal(r.fetchedAt.toISOString(), "2026-12-11T12:42:00.000Z");
});

test("a hanging network times out and uses the cache", async () => {
  const cache = new MemoryCache();
  await networkFirst(new Request(URL_), cache, { fetchFn: ok });
  // AbortSignal.timeout() timers don't keep Node's event loop alive, so the fake "hanging" fetch holds a timer.
  const hang = ((_: unknown, init?: RequestInit) => new Promise((_, rej) => {
    const keepAlive = setTimeout(() => {}, 10_000);
    init!.signal!.addEventListener("abort", () => { clearTimeout(keepAlive); rej(init!.signal!.reason); });
  })) as typeof fetch;
  const r = await networkFirst(new Request(URL_), cache, { fetchFn: hang, timeoutMs: 50 });
  assert.equal(r.source, "cache"); assert.equal(r.reason, "timeout");
});

test("offline with nothing cached is an explicit error, not a blank screen", async () => {
  const offline = (async () => { throw new TypeError("fetch failed"); }) as typeof fetch;
  await assert.rejects(networkFirst(new Request(URL_), new MemoryCache(), { fetchFn: offline }), /No forecast available \(offline\)/);
});
