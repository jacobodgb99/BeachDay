// Beach Day service worker (demo). BUILD changes on every deploy, so the file is byte-different and the browser
// installs the new version ("considered updated if it's byte-different", web.dev service-worker-lifecycle).
const BUILD = "__BUILD__";
const SHELL = `shell-${BUILD}`;
const DATA = "forecast-v1";
const SHELL_FILES = ["/", "/index.html", "/app.js"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)));
  // No skipWaiting() here: the page asks for it after the person taps Reload.
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) =>
    Promise.all(keys.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k)))));
});

self.addEventListener("message", (event) => { if (event.data?.type === "SKIP_WAITING") self.skipWaiting(); });

async function networkFirst(request, timeoutMs = 4000) {
  const cache = await caches.open(DATA);
  try {
    const res = await fetch(request, { signal: AbortSignal.timeout(timeoutMs) });
    if (res.ok) {
      const headers = new Headers(res.headers);
      headers.set("x-fetched-at", new Date().toISOString());
      const body = await res.arrayBuffer();
      await cache.put(request, new Response(body, { status: res.status, headers }));
      return new Response(body, { status: res.status, headers });
    }
    return (await cache.match(request)) ?? res;          // 429/5xx: keep serving good data
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw new Error("offline and not cached");
  }
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET") return;
  if (url.origin === location.origin && url.pathname.startsWith("/api/")) return;   // network only, never cached
  if (url.hostname.endsWith("open-meteo.com") || url.pathname === "/forecast.json") {
    event.respondWith(networkFirst(event.request));
    return;
  }
  event.respondWith(caches.match(event.request).then((hit) => hit ?? fetch(event.request)));  // shell: cache first
});
