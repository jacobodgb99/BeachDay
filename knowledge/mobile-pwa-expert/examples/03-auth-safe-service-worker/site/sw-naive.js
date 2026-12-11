// DELIBERATELY WRONG worker used by `node auth-sw.test.mjs --naive`. Do not copy.
// It caches every response it sees (cache-first), including Supabase calls, /api/* and ?code= navigations.
const SHELL = "shell-auth-demo";
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(["/", "/app.js"])).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  event.respondWith(caches.open(SHELL).then(async (cache) => {
    const hit = await cache.match(req);
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok) await cache.put(req, res.clone());
    return res;
  }));
});
