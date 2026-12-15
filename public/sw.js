// Beach Day service worker (Pip). Served from the site root so its scope is "/".
// CHANGES TO THIS FILE GO THROUGH GIT AND NEED security-expert REVIEW (it is on the console deny-list; a bad worker persists on phones).
//
// Build stamping: scripts/write-version.mjs replaces the build id placeholder below in dist/sw.js with the commit
// (COMMIT_REF) on Netlify, or with "local-<time>" on a local build. Every deploy therefore changes this file byte for byte,
// so the browser installs the new worker and the old shell cache is dropped on activate.
//
// What it does (docs/02-pwa-installability.md section 3, knowledge/mobile-pwa-expert/docs/auth-in-installed-pwas.md section 5):
//  1. Install: precaches the app shell ("/", the hashed JS and CSS that "/" references, offline page, icons, beaches.json)
//     and the info pages (/how-it-works/, /resources/, /guide/ plus their assets; a missing info page never blocks the install).
//     It does NOT call skipWaiting(): the page asks for it (message SKIP_WAITING) after the person taps "Reload".
//  2. Open-Meteo forecast and marine GETs: served from a small cache when younger than FRESH_MS (refreshed in the
//     background), otherwise network first with a 4 s timeout and a stale cache as the fallback. Stamped with
//     x-fetched-at so the UI can say "Last updated ...". This is the ONLY runtime cache.put besides /assets/* below.
//  3. Navigations: "/" and the info pages come from the precache (instant, work offline). /auth/* is network first and never stored (offline it
//     gets the exact "/" shell). /console/* and every other page is network only, falling back to /offline.html.
//  4. Never touched (early return, no respondWith): non-GET, any request with an Authorization header, /api/*, and every
//     cross-origin host except the two Open-Meteo hosts (so *.supabase.co and accounts.google.com are invisible to this worker).
//  5. Nothing user specific ever reaches Cache Storage, so sign-out needs no cache purge.

const BUILD_ID = "__BUILD_ID__";
const SHELL = `beachday-shell-${BUILD_ID}`;
const DATA = "beachday-forecast-v1";

// Must all succeed or the install fails (and the old worker keeps running).
const REQUIRED = ["/offline.html", "/offline.css", "/offline.js"];
// Nice to have. A missing file here must not block an update (data and icons may land in a later commit).
const OPTIONAL = [
  "/manifest.webmanifest",
  "/data/beaches.json",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon-180.png",
  "/icons/favicon-32.png",
];
const INFO_PAGES = ["/how-it-works/", "/resources/", "/guide/"]; // precached, best effort
const PRECACHED_PATHS = new Set(["/offline.html", "/offline.css", "/offline.js", ...OPTIONAL]);

const OPEN_METEO_HOSTS = new Set(["api.open-meteo.com", "marine-api.open-meteo.com"]);
const FRESH_MS = 5 * 60 * 1000;          // younger than this: answer from cache
const REVALIDATE_AFTER_MS = 60 * 1000;   // ...and refresh in the background once older than this
const NETWORK_TIMEOUT_MS = 4000;         // network first for older data, then fall back to the cache
const MAX_STALE_MS = 3 * 24 * 60 * 60 * 1000; // an offline forecast older than this is not worth showing
const MAX_FORECAST_ENTRIES = 30;
const PAGE_TIMEOUT_MS = 8000;            // other pages: network first, offline page after this

self.addEventListener("install", (event) => {
  event.waitUntil(precache());
  // No skipWaiting() here on purpose: no silent reloads. See the "message" handler.
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k)));
      await self.clients.claim(); // first install: the page is controlled (and works offline) without a second visit
    })(),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "SKIP_WAITING") self.skipWaiting();
  else if (data.type === "GET_VERSION" && event.source) event.source.postMessage({ type: "VERSION", buildId: BUILD_ID });
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return; // POST /auth/v1/token and friends: untouched
  if (req.headers.has("authorization")) return; // anything carrying credentials: untouched, never cached
  const url = new URL(req.url);

  if (OPEN_METEO_HOSTS.has(url.hostname) && url.protocol === "https:") {
    if (url.searchParams.has("apikey")) return; // a keyed request is never stored
    event.respondWith(forecast(event));
    return;
  }
  if (url.origin !== self.location.origin) return; // *.supabase.co, accounts.google.com, everything else: untouched

  const path = url.pathname;
  if (path === "/api" || path.startsWith("/api/")) return; // our Functions: network only, never cached

  if (req.mode === "navigate") {
    if (path === "/console" || path.startsWith("/console/")) {
      event.respondWith(fetch(req).catch(offlinePage)); // never cached
    } else if (path === "/auth" || path.startsWith("/auth/")) {
      // Single-use ?code= and token_hash live here. Network first, never stored. Offline: the exact "/" shell
      // (no ignoreSearch) so the app can say "Reconnect to finish signing in".
      event.respondWith(fetch(req).catch(async () => (await shellMatch("/", false)) ?? offlinePage()));
    } else if (INFO_PAGES.includes(path)) {
      event.respondWith(shellMatch(path, true).then((hit) => hit ?? networkFirstPage(req)));
    } else if (path === "/" || path === "/index.html") {
      // The shell. ignoreSearch so "/?source=pwa" and "/?code=..." find "/". The navigation response is never stored.
      event.respondWith(
        shellMatch("/", true).then((hit) => hit ?? fetch(req).catch(offlinePage)),
      );
    } else {
      event.respondWith(networkFirstPage(req));
    }
    return;
  }

  // Sub-resources of our own origin. Only two things are ever answered from Cache Storage.
  if (path.startsWith("/assets/") && url.search === "") {
    event.respondWith(hashedAsset(req)); // content-hashed and immutable, public code only
  } else if (PRECACHED_PATHS.has(path) && url.search === "") {
    event.respondWith(shellMatch(path, false).then((hit) => hit ?? fetch(req)));
  }
  // anything else (for example /version.json): not intercepted, so it goes to the network
});

// ---- install ----

async function precache() {
  const cache = await caches.open(SHELL);
  const home = await fetch(new Request("/", { cache: "reload" }));
  if (!home.ok) throw new Error(`precache: / returned ${home.status}`);
  const html = await home.clone().text();
  await cache.put("/", home);

  // Vite writes content-hashed files under /assets/. Reading them from the HTML keeps this file free of build output names.
  const assetsIn = (html) => [...html.matchAll(/\b(?:src|href)\s*=\s*["'](\/assets\/[^"'?#\s]+)["']/g)].map((m) => m[1]).filter(Boolean);
  const assets = new Set(assetsIn(html));
  const mustHave = [...REQUIRED, ...assets].map((p) => new Request(p, { cache: "reload" }));
  await cache.addAll(mustHave); // all or nothing

  // Info pages: best effort, so a page that is missing or fails never blocks an update of the app itself.
  await Promise.allSettled(
    INFO_PAGES.map(async (p) => {
      const res = await fetch(new Request(p, { cache: "reload" }));
      if (!res.ok || res.redirected) return;
      const pageAssets = assetsIn(await res.clone().text()).filter((a) => !assets.has(a));
      const got = await Promise.all(pageAssets.map(async (a) => {
        const r = await fetch(new Request(a, { cache: "reload" }));
        if (r.ok) await cache.put(a, r);
        return r.ok;
      }));
      if (got.every(Boolean)) await cache.put(p, res); // stored last, and only if every asset it needs is in
    }),
  );

  await Promise.allSettled(
    OPTIONAL.map(async (p) => {
      const res = await fetch(new Request(p, { cache: "reload" }));
      if (res.ok) await cache.put(p, res);
    }),
  );
}

// ---- helpers ----

async function shellMatch(path, ignoreSearch) {
  const cache = await caches.open(SHELL);
  return cache.match(path, { ignoreSearch, ignoreVary: true });
}

async function offlinePage() {
  const hit = await shellMatch("/offline.html", false);
  return hit ?? new Response("Offline", { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } });
}

async function networkFirstPage(req) {
  try {
    return await Promise.race([
      fetch(req),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), PAGE_TIMEOUT_MS)),
    ]);
  } catch {
    return offlinePage();
  }
}

// Hashed build output. Cache first; a miss goes to the network and is stored (same origin, 200, no query string only).
async function hashedAsset(req) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(req, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.status === 200 && res.type === "basic") await cache.put(req, res.clone());
  return res;
}

// ---- Open-Meteo ----

const fetchedAtMs = (res) => {
  const t = Date.parse(res.headers.get("x-fetched-at") ?? "");
  return Number.isFinite(t) ? t : 0;
};

function stamped(body, contentType, source, fetchedAt) {
  const headers = new Headers({
    "content-type": contentType || "application/json; charset=utf-8",
    "x-fetched-at": new Date(fetchedAt).toISOString(),
    "x-bd-source": source, // "network" | "cache" | "cache-stale"
  });
  return new Response(body, { status: 200, headers });
}

async function fromNetwork(req, cache, signal) {
  const res = await fetch(req, signal ? { signal } : undefined);
  if (!(res.ok && res.status === 200)) return { res, stored: false };
  const body = await res.arrayBuffer();
  const now = Date.now();
  const type = res.headers.get("content-type");
  await cache.put(req.url, stamped(body, type, "network", now));
  await prune(cache);
  return { res: stamped(body, type, "network", now), stored: true };
}

async function prune(cache) {
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_FORECAST_ENTRIES))) await cache.delete(k);
}

async function forecast(event) {
  const req = event.request;
  const cache = await caches.open(DATA);
  const hit = await cache.match(req.url);
  const at = hit ? fetchedAtMs(hit) : 0;
  const age = hit ? Date.now() - at : Infinity;

  if (hit && age <= FRESH_MS) {
    // Young enough: instant answer. Refresh in the background once it is a minute old (stale-while-revalidate).
    if (age > REVALIDATE_AFTER_MS) event.waitUntil(fromNetwork(req, cache).catch(() => {}));
    return stamped(await hit.arrayBuffer(), hit.headers.get("content-type"), "cache", at);
  }

  if (!hit) {
    const { res } = await fromNetwork(req, cache); // nothing to fall back to, so no timeout
    return res;
  }

  try {
    const { res, stored } = await fromNetwork(req, cache, AbortSignal.timeout(NETWORK_TIMEOUT_MS));
    if (stored) return res;
  } catch {
    // offline or slow: use the stale copy below
  }
  if (age > MAX_STALE_MS) {
    await cache.delete(req.url);
    return Response.error();
  }
  return stamped(await hit.arrayBuffer(), hit.headers.get("content-type"), "cache-stale", at);
}
