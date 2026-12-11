// Auth-safe service worker rules (part of the Proposed D-007 design). Demo, not the production sw.js.
// Invariant: the only cache writes are the install-time precache. Nothing seen at runtime is ever stored,
// so no URL with ?code= or #access_token= and no response from Supabase, Google or /api/* can land in Cache Storage.
const SHELL = "shell-auth-demo";
const SHELL_FILES = ["/", "/app.js"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting())); // demo only: the real worker waits for the Reload tap
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET") return;                         // 1. POST /auth/v1/token and friends: untouched
  if (url.origin !== location.origin) return;              // 2. *.supabase.co, accounts.google.com: untouched (the real worker only adds Open-Meteo here)
  if (url.pathname.startsWith("/api/")) return;            // 3. our Functions: network only
  if (req.mode === "navigate") {
    if (url.pathname.startsWith("/auth/")) {               // 4. callback and confirm pages: network first, never stored.
      // Offline: the exact "/" shell (no ignoreSearch), so the app can say "Reconnect to finish signing in".
      event.respondWith(fetch(req).catch(() => caches.match("/")));
      return;
    }
    if (url.pathname === "/") {                            // 5. app shell: ignoreSearch so /?code=… and /?source=pwa find "/"
      event.respondWith(caches.match("/", { ignoreSearch: true }).then((hit) => hit ?? fetch(req)));
    }
    return;                                                // other paths (for example /console/): network
  }
  event.respondWith(caches.match(req).then((hit) => hit ?? fetch(req)));  // 6. shell assets: precache or network, no put
});
