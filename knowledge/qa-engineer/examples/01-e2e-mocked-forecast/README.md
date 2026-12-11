# 01 · End-to-end test with mocked Open-Meteo, pinned clock and phone projects

**What good looks like:** a Playwright Test suite that never touches the real network (Open-Meteo is fulfilled from recorded fixtures, and any other off-origin request is aborted and recorded). It pins the clock and time zone, locates by role, and covers loaded, error → retry, and offline states on phone projects.

Sources: <https://playwright.dev/docs/mock>, <https://playwright.dev/docs/network>, <https://playwright.dev/docs/emulation>, <https://playwright.dev/docs/clock>, <https://playwright.dev/docs/test-projects>, <https://playwright.dev/docs/test-webserver>, <https://playwright.dev/docs/best-practices> ("Only test what you control").

## Files
- `site/`: a one-beach page (`index.html`, `app.js`) that calls Open-Meteo from the browser (D-001), shows today's noon conditions, the NWS rip-current link (D-002) and Open-Meteo attribution.
- `server.mjs`: a tiny static server, standing in for `vite preview`.
- `playwright.config.ts`: projects `android` (Pixel 7, Chromium), `iphone` (iPhone 15, WebKit) and `desktop`, plus `webServer`, `timezoneId: 'America/New_York'` and `serviceWorkers: 'block'`.
- `tests/fixtures.ts`: a `test.extend` fixture with a catch-all abort, the Open-Meteo routes and `page.clock.setFixedTime`.
- `tests/fixtures/*.json`: the Miami entry of real responses recorded on 2026-12-11.
- `tests/forecast.spec.ts`: 4 tests.

## Run
From `knowledge/`:
```bash
npx playwright test -c qa-engineer/examples/01-e2e-mocked-forecast/playwright.config.ts --project android --project desktop --trace off
```
Result when written (2026-12-11, Playwright 1.63): **8 passed** (4 tests × 2 projects).
- Mutation check: replacing the Miami-time date with `toISOString().slice(0,10)` made "'today' follows Miami time" fail, as it should.
- The `iphone` project needs the WebKit browser, which isn't installed in this cloud container. Run it on a machine with `npx playwright install webkit`.

## Lessons
- **Mocks keep answering while offline.** With Playwright 1.63, `context.route()` handlers still fulfilled requests after `context.setOffline(true)`. Call `context.unrouteAll()` before going offline so requests reach the offline network stack, as they would on a phone.
- **Recorded multi-location responses are arrays.** A request with several coordinates returns a JSON array. A one-beach request returns an object. Fixtures must match the request the page makes.
- **Route order:** the route registered last is matched first, so register the catch-all abort first and the specific mocks after it.
