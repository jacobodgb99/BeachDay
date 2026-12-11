# Playwright: mocking APIs, offline mode and service workers

Sources:
- Mock APIs: <https://playwright.dev/docs/mock>
- Network: <https://playwright.dev/docs/network>
- Emulation (offline): <https://playwright.dev/docs/emulation>
- Service workers: <https://playwright.dev/docs/service-workers>

## Mocking (quotes)
- "Any requests that a page does, including XHRs and fetch requests, can be tracked, modified and mocked."
- Mock before navigating: `await page.route('*/**/api/v1/fruits', route => route.fulfill({ json }))`. "No requests to the API will be made."
- Patch a real response: `const response = await route.fetch(); … route.fulfill({ response, json })`.
- Abort: `route.abort()`. "Routes sit between the page and the browser's network stack… `route.continue()` passes it on, `route.fulfill()` answers it without touching the network, and `route.abort()`…" fails it.
- `browserContext.route()` applies to the whole context, including popups.
- **Beach Day:** route `https://api.open-meteo.com/v1/forecast**` and `https://marine-api.open-meteo.com/v1/marine**` to the recorded fixtures in `tests/fixtures/`. Route `/api/**` to canned console responses. Abort every other off-origin request so a forgotten real call fails loudly.

## Service workers and routing
- "Service workers are only supported on Chromium-based browsers" (in Playwright's SW APIs).
- "If you're using Playwright's native `browserContext.route()` and `page.route()`, and it appears network events are missing, disable Service Workers by setting `serviceWorkers` to 'block'."
- Requests made **by** the service worker: "`browserContext.route()` sees the request" and `request.serviceWorker()` is set. `response.fromServiceWorker()` is true when the page's request was answered by the SW fetch handler.
- To wait for activation, check `registration.active?.state === 'activated'` or wait for `controllerchange` (the doc gives this pattern).
- **Beach Day:** UI and scoring specs run with `serviceWorkers: 'block'` for predictability. One dedicated Chromium spec keeps the SW on and uses `context.route()` (not `page.route()`) so it also catches the SW's own fetches.

## Offline
- Config or context option `offline: true`, or `context.setOffline(true)` mid-test.
- "Offline emulation only affects requests that go through the browser's regular network stack, such as page navigations, fetch(), XMLHttpRequest and WebSockets."
- Beach Day offline test: load online once (SW installs and caches the shell and last forecast), go offline, reload, and expect the cached forecast with an "Updated … ago" stamp and an offline notice.
