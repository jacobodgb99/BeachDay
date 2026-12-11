// Minimal worker so Chromium sees an offline-capable app (a fetch handler is no longer required for install).
self.addEventListener("install", (e) => e.waitUntil(caches.open("shell-v1").then((c) => c.addAll(["/", "/manifest.webmanifest"]))));
self.addEventListener("fetch", (e) => e.respondWith(fetch(e.request).catch(() => caches.match(e.request))));
