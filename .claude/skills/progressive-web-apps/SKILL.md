---
name: progressive-web-apps
description: "Make Beach Day an installable, offline-capable PWA on iPhone and Android: manifest, icons, service worker caching and updates, install prompts, storage limits, and when a native wrapper like Capacitor is needed. Use when changing the manifest, sw.js, icons, install or update flows."
---

# Progressive Web Apps (E7)

Owner: mobile-pwa-expert. Shared by: frontend-engineer, netlify-engineer, qa-engineer, ui-designer-apple-liquid-glass. Full detail: `docs/02-pwa-installability.md`.

## Installable
- HTTPS (Netlify) + `manifest.webmanifest` with `name`, `short_name`, `start_url: "/"`, `scope: "/"`, `display: "standalone"`, `theme_color`, `background_color`, icons **192 and 512 px** plus a **maskable** 512, and `apple-touch-icon` 180 px.
- **Android/Chromium:** install prompt or menu → WebAPK. `beforeinstallprompt` is Chromium-only: stash it and show our own Install button.
- **iPhone (iOS/iPadOS 16.4+):** Share → Add to Home Screen (other browsers too). No prompt API: show a one-time, dismissible hint in Safari when not standalone.
- Detect standalone with `matchMedia('(display-mode: standalone)')` or `navigator.standalone`.

## Service worker (`/sw.js`, root scope)
- Pre-cache the app shell with a cache name versioned from the build (`COMMIT_REF`).
- Open-Meteo: network-first with ~4 s timeout, fall back to cache, show "Last updated …".
- `/api/*`: **network only**, never cached.
- `activate` deletes old caches. On a waiting worker, show "New version available → Reload" (no silent reloads).
- Serve `sw.js` with `Cache-Control: no-cache`. `public/sw.js` is on the console deny-list: change it only through git.

## Storage
WebKit can evict data; call `navigator.storage.persist()`, keep the offline payload small and never assume the cache survives.

## Capacitor?
Not for v1 (D-001). Reconsider only for App Store presence, widgets, background refresh or native push beyond Web Push.
