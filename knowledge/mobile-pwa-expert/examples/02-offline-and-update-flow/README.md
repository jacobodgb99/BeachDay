# Example 2: offline, network-only API and a user-controlled update

A small but complete service worker setup for Beach Day, tested in real Chromium.

What good looks like:
- **App shell pre-cached** in a cache named after the build (`shell-<BUILD>`). Every deploy changes `sw.js`, so installed apps get the update.
- **Forecast network-first** with a 4 s timeout, stamped with `x-fetched-at`, falling back to the cache. A 429 or 5xx never replaces good data.
- **`/api/*` is network only.** It's never cached (it's console and auth traffic).
- **No silent `skipWaiting()`**. The page shows "A new version… Reload". Only when the person taps it does the worker skip waiting, and the page reloads on `controllerchange`.
- `activate` deletes old shell caches.
- Install UI: the Android button appears only after `beforeinstallprompt`, and the prompt is used once. The iOS one-time Share hint never shows in standalone mode.

Sources: MDN Using Service Workers; web.dev The service worker lifecycle and The Offline Cookbook; MDN Trigger installation from your PWA (links in `../../docs/`).

Run: `node sw.test.mjs` (needs `playwright`). The test serves `site/` on localhost, which counts as a secure context.

Output (2026-12-11):
```
1. installed and controlling; forecast shows its fetch time
2. offline reload works from cache
3. /api/* never cached
4a. update prompt shown (new worker waiting)
4b. after Reload: caches = ["forecast-v1","shell-2"]
OK
```
Not covered by this test: the real install prompts. Those need a person and a real device (`qa-engineer` device pass).
