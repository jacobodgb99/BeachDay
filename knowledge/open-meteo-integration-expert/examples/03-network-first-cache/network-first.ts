// Network-first with a timeout, falling back to the cached copy ("Network falling back to cache",
// https://web.dev/articles/offline-cookbook). Works in a service worker (pass caches.open(...)) and in Node tests.
// Every stored response gets an `x-fetched-at` header so the UI can say "Last updated 7:42 am".

export interface CacheLike {
  match(req: Request | string): Promise<Response | undefined>;
  put(req: Request | string, res: Response): Promise<void>;
}
export type Result = { response: Response; source: "network" | "cache"; fetchedAt: Date; reason?: string };

export async function networkFirst(
  req: Request, cache: CacheLike, opts: { timeoutMs?: number; fetchFn?: typeof fetch; now?: () => Date } = {},
): Promise<Result> {
  const { timeoutMs = 4000, fetchFn = fetch, now = () => new Date() } = opts;
  let reason: string;
  try {
    const res = await fetchFn(req, { signal: AbortSignal.timeout(timeoutMs) });
    if (res.ok) {
      const fetchedAt = now();
      const headers = new Headers(res.headers);
      headers.set("x-fetched-at", fetchedAt.toISOString());
      const body = await res.arrayBuffer();
      await cache.put(req, new Response(body, { status: res.status, headers }));
      return { response: new Response(body, { status: res.status, headers }), source: "network", fetchedAt };
    }
    // 429 (rate limit) or 5xx: don't overwrite good data with an error.
    reason = `HTTP ${res.status}${res.headers.get("retry-after") ? `, retry after ${res.headers.get("retry-after")} s` : ""}`;
  } catch (e) {
    reason = (e as Error).name === "TimeoutError" ? "timeout" : "offline";
  }
  const cached = await cache.match(req);
  if (!cached) throw new Error(`No forecast available (${reason})`);
  return { response: cached, source: "cache", fetchedAt: new Date(cached.headers.get("x-fetched-at")!), reason };
}
