# Vitest: unit tests, environments, mocking and snapshots

Sources:
- Getting started: <https://vitest.dev/guide/>
- Test environment: <https://vitest.dev/guide/environment>
- Mocking: <https://vitest.dev/guide/mocking>
- Snapshots: <https://vitest.dev/guide/snapshot>

## Environment
- "node is default environment". "jsdom emulates browser environment by providing Browser API". "happy-dom … considered to be faster than jsdom, but lacks some API".
- Beach Day: `src/score/**` and `src/api/**` are pure and run in `node`. Functions run in `node`. Only DOM-rendering helpers need `jsdom` (per file: `// @vitest-environment jsdom`).

## Mocking (quotes)
- "a `vi.mock` call is hoisted to top of the file. It will always be executed before all imports."
- `vi.fn()` for spies and stubs, `vi.spyOn(obj, 'method')`, `vi.mock(import('./x.js'), async (importOriginal) => …)` for a partial mock.
- Time: "To mock Date and Temporal's time, you can use `vi.setSystemTime` helper function. This value will not automatically reset between different tests." Restore it in `afterEach` (`vi.useRealTimers()`).
- Prefer injecting dependencies (pass `fetch`, `now`, the Claude client and the GitHub client as parameters) over module mocks. The examples in `knowledge/*/examples` do this, so they also run under `node --test`.

## Snapshots
- "The snapshot artifact should be committed alongside code changes, and reviewed as part of your code review process."
- `toMatchInlineSnapshot()` writes the snapshot into the test file. Update with `vitest -u` (or `u` in watch mode) only after reviewing the diff.
- Beach Day uses snapshots sparingly: for parsed fixtures and the score breakdown, never for whole HTML pages.

## Contract tests with recorded fixtures
- Record real Open-Meteo responses once (by hand, from a developer machine, not from CI), commit them to `tests/fixtures/`, and test the parser and score against them. When a field disappears or a unit changes, the parser's assertions fail before users see wrong scores.
