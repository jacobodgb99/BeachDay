# Example 3: network-first fetch with a cache fallback

The strategy for Open-Meteo data in the service worker: try the network with a 4 s timeout, store good responses with their fetch time, and fall back to the cached copy on timeout, offline or 429. Pattern: web.dev Offline Cookbook, "Network falling back to cache" (<https://web.dev/articles/offline-cookbook>).

What good looks like:
- **Errors never overwrite good data.** A 429 or 5xx doesn't replace the cached forecast.
- The cached copy carries `x-fetched-at`, so the UI can say "Last updated 7:42 am".
- `AbortSignal.timeout()` bounds the wait (MDN: <https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static>).
- Nothing cached and offline gives an explicit error the UI can show as an offline state.

In a service worker: `networkFirst(event.request, await caches.open("forecast-v1"))`.

Run: `node --test network-first.test.ts`

Output (2026-12-11):
```
# pass 4
# fail 0
```
Lesson learned while writing it: `AbortSignal.timeout()` timers don't keep Node's event loop alive. The test's fake hanging fetch holds its own timer.
