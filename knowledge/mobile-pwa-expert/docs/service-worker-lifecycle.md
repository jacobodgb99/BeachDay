# Service worker lifecycle, scope and updates

Sources:
- MDN, Using Service Workers: <https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers>
- web.dev, The service worker lifecycle: <https://web.dev/articles/service-worker-lifecycle>
- MDN, PWA caching guide: <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Caching>
- web.dev, The Offline Cookbook: <https://web.dev/articles/offline-cookbook>

## Basics (MDN)
- HTTPS only ("Service workers are restricted to running across HTTPS for security reasons"). `localhost` counts as secure for development.
- `navigator.serviceWorker.register("/sw.js", { scope: "/" })`. The scope defaults to the script's directory, so serve `sw.js` from the root.
- Lifecycle: download → **install** (pre-cache) → **activate** (clean old caches) → controls pages. "Existing documents will have to be reloaded to actually be controlled… a service worker can call `clients.claim()`."
- One worker serves many pages, so be careful with global variables.

## Updates (web.dev lifecycle)
- The browser checks for an update on navigation and on functional events "unless there's been an update check within the previous 24 hours".
- "Your service worker is considered updated if it's byte-different to the one the browser already has." → embed a build ID (commit) in `sw.js` so every deploy changes it.
- "Chrome 68 and later default to ignoring caching headers when checking for updates of the registered service worker script." Netlify still serves `sw.js` with `Cache-Control: no-cache` for older engines.
- The new worker **waits** until no page uses the old one. `self.skipWaiting()` skips that, but "your new service worker is likely controlling pages that were loaded with an older version… If this might break things, don't use skipWaiting()".
- Beach Day pattern: wait → show "New version available → Reload" → on tap, `postMessage({type: "SKIP_WAITING"})` → worker calls `skipWaiting()` → page reloads on `controllerchange`. The page detects a waiting worker with `reg.waiting` or `reg.installing.onstatechange`.

## Caching strategies (web.dev Offline Cookbook)
| Strategy | Beach Day use |
|---|---|
| Cache on install (pre-cache) | app shell: `/`, JS, CSS, icons, `beaches.json` |
| Network falling back to cache ("resources that update frequently") | Open-Meteo responses, 4 s timeout |
| Network only | `/api/*` (console, auth). Never cached. |
On `activate`, delete every cache whose name isn't the current shell or data cache.
