// "Updated … ago" label for cached forecasts. Pure, so it is easy to unit-test.
export const STALE_AFTER_MS = 3 * 60 * 60 * 1000; // 3 h: older forecasts get a warning

export function describeFreshness(fetchedAtMs: number, nowMs = Date.now()): { text: string; stale: boolean } {
  const age = Math.max(0, nowMs - fetchedAtMs);
  const min = Math.floor(age / 60_000);
  const text =
    min < 1 ? "Updated just now"
    : min < 60 ? `Updated ${min} min ago`
    : min < 48 * 60 ? `Updated ${Math.floor(min / 60)} h ago`
    : `Updated ${Math.floor(min / 1440)} days ago`;
  return { text, stale: age > STALE_AFTER_MS };
}

/** Fetch with an injected fetch, so tests pass a vi.fn() instead of mocking modules. */
export async function loadForecast(url: string, fetchFn: typeof fetch = fetch) {
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
  return { data: await res.json(), fetchedAt: Date.now() };
}
