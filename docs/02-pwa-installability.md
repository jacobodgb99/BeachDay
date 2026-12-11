# 02 — Making Beach Day an installable PWA (iPhone and Android)

> Audience: the front-end and PWA agents. Researched 2026-12-10 from MDN, WebKit, web.dev/Chrome and Capacitor docs.

## 1. What "installable" means, platform by platform

**Hard requirements (MDN, "Making PWAs installable"):**

1. Served over **HTTPS** (or `localhost`/`127.0.0.1` for development). Netlify serves HTTPS by default.
2. A **web app manifest** linked from **every page**: `<link rel="manifest" href="/manifest.webmanifest">`.
3. For **Chromium browsers** (Chrome, Edge, Samsung Internet) the manifest must have:
   - `name` or `short_name`
   - `icons` with a **192 px and a 512 px** icon
   - `start_url`
   - `display` and/or `display_override`
   - `prefer_related_applications` **false or absent**

A **service worker is not required for installability** (MDN: "While not a requirement for a PWA to be installable, many PWAs use service workers to provide an offline experience"). Chrome relaxed its criteria in 2024 and Lighthouse 12 removed its PWA category for that reason. We still ship a service worker because offline "last forecast" is a user story (U6).

| Platform | How the user installs | Notes |
|---|---|---|
| **Android, Chrome** (with Google Mobile Services) or **Samsung Internet** on Samsung | Browser prompt / menu → *Install app*; our own button through `beforeinstallprompt` | Installed as a real **WebAPK** (launcher, app switcher, system settings). |
| Android, Firefox / Edge / Opera / Chrome without GMS | Menu → *Add to Home screen* | **Browser-badged shortcut** that opens in the browser, not a WebAPK (MDN). |
| **iOS / iPadOS 16.4+** | **Share → Add to Home Screen** in Safari, Chrome, Edge, Firefox or Orion | No install prompt API. With a manifest whose `display` is `standalone` or `fullscreen`, it opens as a **Home Screen web app** (own app-switcher entry) (WebKit). |
| iOS ≤ 16.3 | Safari only | |
| Desktop Chrome/Edge | Install icon in the address bar | |
| macOS Safari 17+ | File → Add to Dock | Works with or without a manifest. |
| Desktop Firefox | Not supported | Works as a normal website. |

### `beforeinstallprompt` (custom Install button)

Non-standard, **Chromium only**, *"not supported on iOS"* (MDN). Pattern:

```js
let deferred;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; showInstallButton(); });
installBtn.addEventListener('click', async () => {
  if (!deferred) return;
  const { outcome } = await deferred.prompt(); // 'accepted' | 'dismissed'; prompt() works once per event
  deferred = null; hideInstallButton();
});
window.addEventListener('appinstalled', hideInstallButton);
```

**iOS:** detect iOS Safari when not standalone (`!matchMedia('(display-mode: standalone)').matches && !navigator.standalone`) and show a short, dismissible hint: "Tap Share, then **Add to Home Screen**". Don't nag: remember dismissal in `localStorage`.

## 2. Manifest for Beach Day

`public/manifest.webmanifest` (MIME `application/manifest+json`; Netlify serves `.webmanifest` correctly, otherwise set it in `_headers`):

```json
{
  "id": "/",
  "name": "Beach Day — South Florida beach forecast",
  "short_name": "Beach Day",
  "description": "Is today a good beach day? Scores for South Florida beaches from weather, waves, water temperature and UV.",
  "start_url": "/?source=pwa",
  "scope": "/",
  "display": "standalone",
  "background_color": "#FFF8EC",
  "theme_color": "#0077B6",
  "orientation": "portrait",
  "lang": "en-US",
  "categories": ["weather", "travel", "lifestyle"],
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" },
    { "src": "/icons/maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ],
  "screenshots": [
    { "src": "/screenshots/today-portrait.png", "sizes": "1080x1920", "type": "image/png", "form_factor": "narrow", "label": "Today's beach score" }
  ],
  "shortcuts": [
    { "name": "Today", "url": "/?view=today" }
  ]
}
```

Notes:
- `id` gives a stable identity (WebKit uses the manifest ID since iOS 16.4, e.g. to sync Focus settings across devices).
- `description` and `screenshots` are shown in the **Android install sheet** only (MDN).
- **Maskable icon:** Android applies masks (e.g. a circle); non-maskable icons are shrunk onto a white background (MDN). Keep the logo inside the central safe zone (about 80 %).
- **The Agent Console must not be in the installed app's main navigation for normal users.** Keep it at `/console/`; it can live under the same scope, but see `04-agent-console.md` for gating.

`<head>` additions (iOS still reads these):

```html
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#0077B6">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon-180.png">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
```

Use `env(safe-area-inset-*)` padding for the notch and home indicator in standalone mode. **Do not** set `maximum-scale=1` or `user-scalable=no` (accessibility: users must be able to zoom).

## 3. Service worker and offline strategy

Lifecycle (MDN, "Using Service Workers"): `register()` → `install` (pre-cache the app shell) → `activate` (delete old caches) → `fetch` (serve). It requires a secure context, and its **scope** is its path, so serve it from the root: `/sw.js`.

| Request | Strategy | Why |
|---|---|---|
| App shell (`/`, `index.html`, JS, CSS, icons, `beaches.json`) | **Pre-cache** at install, versioned cache name (`shell-v{BUILD_ID}`) | Opens instantly and offline |
| Open-Meteo `api.open-meteo.com` / `marine-api.open-meteo.com` | **Network-first with a timeout (~4 s), fall back to cache**; store a copy in the cache (or IndexedDB) stamped with fetch time | Users want fresh data; offline shows "Last updated 7:42 am" |
| `/api/*` (our Functions, Agent Console) | **Network only**, never cached | Auth, freshness, no secrets in caches |
| Any other origin (`*.supabase.co`, `accounts.google.com`, anything not Open-Meteo) and every non-GET request | **Not intercepted**: return early, no `respondWith` | Sign-in traffic carries tokens and one-time codes. A controlled page's cross-origin `fetch()` does reach the worker. *Proposed D-007* |
| `/auth/callback`, `/auth/confirm` (sign-in return and email-link pages) | **Network first, never stored.** Offline: the exact `/` shell, so the app can say "Reconnect to finish signing in" | The URL carries a single-use `?code=` or `token_hash`. *Proposed D-007* |
| Shell navigations (`/`, `/?code=…`, `/?source=pwa`) | Cache first, looked up with `ignoreSearch: true`, then network | A full-URL lookup of `/?code=…` misses the cache and fails offline |
| Other same-origin GETs | Pre-cache or network. **No runtime `cache.put`** except the Open-Meteo handler | Nothing seen at runtime (an auth URL, a token) can reach Cache Storage |

```js
// sw.js (sketch). Auth rules are part of the Proposed D-007 design (Supabase Auth).
// Runnable, tested version of the auth rules: knowledge/mobile-pwa-expert/examples/03-auth-safe-service-worker
const SHELL = `shell-${self.BUILD_ID ?? 'v1'}`;
const DATA = 'forecast-v1';
self.addEventListener('install', (e) => e.waitUntil(caches.open(SHELL).then(c => c.addAll(['/', '/index.html', '/app.js', '/styles.css', '/data/beaches.json', '/icons/icon-192.png']))));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => ![SHELL, DATA].includes(k)).map(k => caches.delete(k))))));
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;                                    // POST /auth/v1/token etc.: untouched
  if (url.hostname.endsWith('open-meteo.com')) { e.respondWith(networkFirst(req, DATA, 4000)); return; }  // the only runtime cache.put
  if (url.origin !== location.origin) return;                          // *.supabase.co, accounts.google.com: untouched
  if (url.pathname.startsWith('/api/')) return;                        // network only
  if (req.mode === 'navigate') {
    if (url.pathname.startsWith('/auth/')) {                           // network first, never stored; exact '/' shell offline
      e.respondWith(fetch(req).catch(() => caches.match('/')));
    } else if (url.pathname === '/') {                                 // ignoreSearch for the shell only
      e.respondWith(caches.match('/', { ignoreSearch: true }).then(r => r || fetch(req)));
    }
    return;                                                            // other paths (e.g. /console/): network
  }
  e.respondWith(caches.match(req).then(r => r || fetch(req)));         // pre-cached assets, else network; no put
});
```

Rules:
- **Version the shell cache from the build** (Netlify `COMMIT_REF`/`BUILD_ID`, injected at build time) so an agent-approved redeploy reaches installed apps. On update, show "New version available → Reload" (listen for `controllerchange` / a waiting worker) instead of reloading silently.
- **Sign-in rules (Proposed D-007, Supabase Auth; sources and tests in `knowledge/mobile-pwa-expert/docs/auth-in-installed-pwas.md`):** never respond to or cache `*.supabase.co`, Google, non-GET requests or `/api/*`; never store a navigation response; no per-user data in Cache Storage (so logout needs no cache purge); `?code=` and `token_hash` URLs are never cached. Do not show the update prompt over the "Signing you in…" state: reloading would spend the single-use code. If D-007 is not accepted, drop these rows and the `/auth/` branch; the rest of this section stands.
- Serve `sw.js` with `Cache-Control: no-cache` (Netlify `_headers`) so browsers pick up new workers.
- Optionally use **Workbox** (Capacitor's docs recommend it over hand-writing SWs); a ~60-line hand-written SW is fine for this size of app and has no build dependency.
- **Storage on iOS:** WebKit evicts per origin, least recently used, under storage pressure or after a period without interaction. Home Screen web apps have the same quotas as in the browser. Call `navigator.storage.persist()` (WebKit grants it based on heuristics such as being a Home Screen web app). Keep the offline payload small (a few forecasts) and **never assume cached data survives**.

## 4. Do we need a native wrapper (Capacitor)?

**Not for v1.** Beach Day only needs: fetch JSON, render, cache offline, maybe geolocation (works in browsers with permission) and maybe notifications later.

| Need | PWA can do it? | Native wrapper needed when… |
|---|---|---|
| Home-screen icon, standalone window, offline | Yes (Android WebAPK; iOS Add to Home Screen) | — |
| Push notifications ("Saturday looks great!") | **Yes on Android; iOS/iPadOS 16.4+ only for Home Screen web apps**, permission asked from a user gesture (WebKit) | you need reliable iOS push for users who won't add to Home Screen |
| App badge | Badging API on iOS 16.4+ Home Screen apps | — |
| **Discovery in the App Store / Play Store** | No (iOS); Play Store via TWA/PWABuilder packaging (MDN, PWABuilder) | you want store listings and reviews, mainly the **Apple App Store** |
| Background fetch / scheduled refresh, geofencing ("you're at the beach") | Limited / not on iOS | **Yes, use Capacitor** |
| Home-screen widgets, Live Activities, Apple Watch | No | **Native (Capacitor + native Swift/Kotlin code)** |
| Native share sheet, haptics | Web Share API works; haptics limited on iOS | marginal |

**Capacitor** (capacitorjs.com, v9 docs) wraps the same web build in native iOS/Android projects and exposes native APIs through plugins. Its docs say "If it works in the browser, it probably works in a mobile app when using Capacitor". Path if needed later: keep the app a framework-agnostic static build in `dist/`, then `npm i @capacitor/core @capacitor/cli && npx cap init && npx cap add ios android`; the same code keeps deploying to Netlify as the PWA. Costs: Apple Developer Program, Xcode/macOS, app review, store maintenance. **Recommendation:** ship the PWA; revisit Capacitor only if the push or widget use cases become priorities.

## 5. Checklist for the PWA agent

- [ ] HTTPS (Netlify) and manifest linked on every HTML page (including `/console/`).
- [ ] 192 and 512 icons, a 512 maskable icon, a 180 apple-touch-icon.
- [ ] `display: standalone`, `start_url`, `scope`, `id`, `theme_color`, `background_color`.
- [ ] `/sw.js` at the root, `Cache-Control: no-cache`, versioned caches, `/api/*` never cached; Supabase, Google and `/auth/*` URLs never cached (Proposed D-007).
- [ ] Offline: last forecast with a "Last updated" timestamp; clear offline banner.
- [ ] Android custom install button (`beforeinstallprompt`); iOS "Add to Home Screen" hint.
- [ ] Update flow ("New version available").
- [ ] Check in Chrome DevTools → Application → Manifest / Service workers; test on a real iPhone (Safari) and a real Android phone (Chrome).

## Sources

- MDN, Making PWAs installable: <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable>
- MDN, Web app manifest: <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest>
- MDN, Trigger install prompt: <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/How_to/Trigger_install_prompt>
- MDN, Define app icons: <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/How_to/Define_app_icons>
- MDN, Using Service Workers: <https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers>
- MDN, Caching: <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Caching> · Offline and background operation: <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Offline_and_background_operation> · Best practices: <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Best_practices>
- WebKit, Web Push for Web Apps on iOS and iPadOS (16.4): <https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/>
- WebKit, Updates to Storage Policy: <https://webkit.org/blog/14403/updates-to-storage-policy/>
- Chrome, Revisiting Chrome's installability criteria: <https://developer.chrome.com/blog/update-install-criteria>
- Lighthouse releases (PWA category removed in v12): <https://github.com/GoogleChrome/lighthouse/releases>
- web.dev, Learn PWA, Installation: <https://web.dev/learn/pwa/installation> · Caching: <https://web.dev/learn/pwa/caching>
- Capacitor docs: <https://capacitorjs.com/docs> · Capacitor and PWAs: <https://capacitorjs.com/docs/web/progressive-web-apps>
