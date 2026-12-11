# Example 3: a service worker that is safe next to sign-in

Part of the **Proposed** D-007 design (Supabase Auth). Background and sources: `../../docs/auth-in-installed-pwas.md` §5. The demo `site/sw.js` is not the production `public/sw.js`; it shows the rules the production worker must keep.

What good looks like (`site/sw.js`):
- **Early return, no `respondWith`** for non-GET requests, for any cross-origin request (a Supabase or Google origin) and for `/api/*`. A controlled page's cross-origin `fetch()` does reach the worker, so this matters.
- **Only the install-time precache is ever written.** No `cache.put` at runtime, so no `?code=`, `token_hash` or fragment URL and no auth response can end up in Cache Storage. (The real worker adds the Open-Meteo network-first handler, which is the only other writer.)
- **Shell navigations** (`/`, including `/?code=…` and `/?source=pwa`) use `caches.match("/", { ignoreSearch: true })`.
- **`/auth/*` navigations** go to the network first. Offline they get the exact `"/"` shell (no `ignoreSearch`), so the page can say "Reconnect to finish signing in". The response is never stored.

`site/sw-naive.js` is deliberately wrong (caches everything cache-first) and must fail the same test.

Run (needs `playwright`; the pre-installed Chromium works):
```bash
node auth-sw.test.mjs          # safe worker: exits 0
node auth-sw.test.mjs --naive  # naive worker: exits 1 (expect-fail)
```
Output (2026-12-11, Chromium 158, Playwright 1.63.0):
```
1. Supabase-origin GET x2 and POST x1 all reached the network
2. /api/* reached the network both times
3. ?code= and /auth/* navigations worked; Cache Storage holds only ["/","/app.js"]
4a. offline /?code=abc123 opens the shell and keeps the code in the URL
4b. offline /auth/callback?code=… opens the shell (page can say: reconnect to finish)
4c. offline Supabase and /api/* calls fail (nothing served from a cache)
OK (sw.js)
```
and for `--naive`: `FAILED (sw-naive.js): both GETs to the Supabase origin hit the network` (exit 1).

Not covered: WebKit, real iPhone and Android behaviour, real Supabase (a second local origin stands in for `https://<ref>.supabase.co`), and the Open-Meteo handler (example 2).
