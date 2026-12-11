# Playwright: locators, assertions, emulation and best practices

Sources:
- Locators: <https://playwright.dev/docs/locators>
- Assertions: <https://playwright.dev/docs/test-assertions>
- Emulation: <https://playwright.dev/docs/emulation>
- Clock: <https://playwright.dev/docs/clock>
- Best practices: <https://playwright.dev/docs/best-practices>

## Locators
- "To make tests resilient, we recommend prioritizing user-facing attributes and explicit contracts such as `page.getByRole()`."
- "The `page.getByRole()` locator reflects how users and assistive technology perceive the page". Pass the accessible name: `getByRole('button', { name: 'Sign in' })`.
- A role locator that can't find the element often means the accessibility is broken. Fix the markup, not the test.

## Assertions
- Web-first assertions retry: "The following assertions will retry until the assertion passes, or the assertion timeout is reached… retrying assertions are async, so you must await them." "By default, the timeout for assertions is set to 5 seconds."
- Non-retrying assertions on page state "can lead to a flaky test. Prefer auto-retrying assertions whenever possible", or use `expect.poll` / `expect.toPass`.
- `expect.soft(...)` records a failure and keeps going. Custom messages: `expect(locator, 'should be logged in')`.

## Emulation
- Devices: "Playwright comes with a registry of device parameters using `playwright.devices`". Override `viewport` after spreading the device.
- `colorScheme`: "Supported values are 'light', 'dark', and 'no-preference'". Use `page.emulateMedia()` for `reducedMotion`, `forcedColors` and `contrast`.
- `locale` and `timezoneId`. "this only affects the browser timezone and locale, not the test runner timezone. To set the test runner timezone, you can use the TZ environment variable." **Beach Day:** set `timezoneId: 'America/New_York'` and pin the clock (`page.clock`) so "today" matches the fixture.
- `geolocation` plus `permissions: ['geolocation']` for "nearest beach" tests.

## Best practices (headings from the guide)
- Test user-visible behavior.
- "Each test should be completely isolated from another test and should run independently with its own local storage, session storage, data, cookies etc."
- Avoid testing third-party dependencies: "Only test what you control". Mock Open-Meteo, Claude and GitHub.
- Use locators and web-first assertions. Use soft assertions for long checklists.
