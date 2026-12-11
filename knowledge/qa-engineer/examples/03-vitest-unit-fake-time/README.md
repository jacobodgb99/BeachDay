# 03 · Vitest unit tests: table-driven cases, fake time, injected fetch, inline snapshot

**What good looks like:** pure logic tested in Vitest's default `node` environment. Edge cases are listed as a table (`it.each`), including the boundaries and clock skew. Time is controlled with `vi.useFakeTimers()` and `vi.setSystemTime()` and restored in `afterEach`. `fetch` is injected as a `vi.fn()` instead of mocking modules. A small inline snapshot is reviewed in the diff.

Sources:
- <https://vitest.dev/guide/>
- <https://vitest.dev/guide/environment>: "node is default environment".
- <https://vitest.dev/guide/mocking>: "To mock Date and Temporal's time, you can use vi.setSystemTime helper function. This value will not automatically reset between different tests."
- <https://vitest.dev/guide/snapshot>: "The snapshot artifact should be committed alongside code changes, and reviewed as part of your code review process."

## Files
- `freshness.ts`: `describeFreshness(fetchedAt, now)` ("Updated 5 min ago", stale after 3 h) and `loadForecast(url, fetchFn)`.
- `freshness.test.ts`: 9 tests (7 table rows plus 2 fetch tests, one of them the 429 case: throw so the caller keeps its cached forecast).

## Run
From `knowledge/`:
```bash
npx vitest run --root qa-engineer/examples/03-vitest-unit-fake-time
```
Result when written (2026-12-11, Vitest 5.1.2): **9 passed**.
