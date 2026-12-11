# Storage quotas and eviction (WebKit and the Storage API)

Sources:
- WebKit blog, Updates to Storage Policy (Safari 17 / iOS 17): <https://webkit.org/blog/14403/updates-to-storage-policy/>
- MDN, `StorageManager.persist()`: <https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist>

## WebKit facts (quotes)
- "When a web app is running standalone (as Home Screen Web App on iOS…), it has the same origin quota and overall quota as when it is opened in a browser app."
- "Eviction… can happen under a few conditions: when exceeding the overall quota, when the system is under storage pressure, or when the site has not been interacted with by the user for some time (see Intelligent Tracking Prevention)."
- "WebKit normally evicts data on an origin basis… using a least-recently-used policy."
- "By default, all origins use a best-effort mode… An origin can request persistent mode using the Storage API." "WebKit currently grants a request based on heuristics like whether the website is opened as a Home Screen Web App."

## What to do
```js
if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
  await navigator.storage.persist();   // may be granted silently, or refused
}
```
- Call it after install (in standalone mode), not on first visit.
- Keep the offline payload small: the shell plus the last few forecasts.
- **Never assume cached data survives.** Every screen must handle "no cache" (the offline empty state).
