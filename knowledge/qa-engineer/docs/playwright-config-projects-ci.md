# Playwright Test: config, projects, webServer, CI and traces

Sources:
- Installation and first test: <https://playwright.dev/docs/intro>
- Projects: <https://playwright.dev/docs/test-projects>
- Web server: <https://playwright.dev/docs/test-webserver>
- Continuous integration: <https://playwright.dev/docs/ci>
- Trace viewer: <https://playwright.dev/docs/trace-viewer>

## Projects (one per browser or device)
- "By using projects you can run your tests in multiple browsers such as chromium, webkit and firefox as well as branded browsers". Each project uses a device preset, e.g. `use: { ...devices['Pixel 5'] }` or `use: { ...devices['iPhone 12'] }`.
- "Tests in the 'chromium', 'webkit' and 'firefox' projects run together. By default, these projects will run in parallel, subject to the maximum workers limit."
- Projects can depend on a `setup` project (e.g. logging in to the console once).
- **Beach Day projects:** `iphone` (WebKit, iPhone preset) and `android` (Chromium, Pixel preset) for the forecast app, plus `desktop-chromium` for the console. Service-worker tests run on Chromium only (see the network note).

## webServer
- "Playwright comes with a `webServer` option in the config file which gives you the ability to launch a local dev server before running your tests."
- Keys: `command`, `url`, `reuseExistingServer: !process.env.CI`, `timeout`, `env` ("Defaults to inheriting process.env with PLAYWRIGHT_TEST=1 added").
- Beach Day serves the **built** `dist/` (`vite preview`), not the dev server, so the service worker and hashed assets behave like production.

## CI
- Install browsers with `npx playwright install --with-deps`.
- "We recommend setting workers to "1" in CI environments to prioritize stability and reproducibility." → `workers: process.env.CI ? 1 : undefined`.
- Use `forbidOnly: !!process.env.CI` and `retries: process.env.CI ? 2 : 0`.
- **D-004:** CI never calls the real Open-Meteo or Claude APIs. Every external request is mocked, which also avoids Open-Meteo's daily limit on shared IPs (see the open-meteo expert's limits note).

## Traces
- "Traces are a great way for debugging your tests when they fail on CI." Open with `npx playwright show-trace path/to/trace.zip`.
- "Trace Viewer loads the trace entirely in your browser and does not transmit any data externally."
- Use `trace: 'on-first-retry'` in CI. Locally, pass `--trace off` unless you are debugging: recording every test costs CPU. Re-run one failing test with `--trace on`.
- Traces contain request and response bodies. Never record traces against a console session that has real cookies or tokens.
