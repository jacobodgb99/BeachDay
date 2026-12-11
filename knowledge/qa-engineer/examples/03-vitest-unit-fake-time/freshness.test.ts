import { describe, it, expect, vi, afterEach } from "vitest";
import { describeFreshness, loadForecast, STALE_AFTER_MS } from "./freshness.ts";

const T0 = new Date("2026-12-11T09:00:00-05:00").getTime();

describe("describeFreshness", () => {
  it.each([
    [0, "Updated just now", false],
    [59_000, "Updated just now", false],
    [5 * 60_000, "Updated 5 min ago", false],
    [STALE_AFTER_MS, "Updated 3 h ago", false],
    [STALE_AFTER_MS + 1, "Updated 3 h ago", true],
    [3 * 86_400_000, "Updated 3 days ago", true],
    [-5_000, "Updated just now", false], // clock skew never shows "in the future"
  ])("age %i ms → %s (stale=%s)", (age, text, stale) => {
    expect(describeFreshness(T0, T0 + age)).toEqual({ text, stale });
  });
});

describe("loadForecast", () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("stamps fetchedAt from the (fake) system time", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0); // "This value will not automatically reset between different tests."
    const fetchFn = vi.fn(async () => Response.json({ hourly: { time: [] } }));
    const r = await loadForecast("https://api.open-meteo.com/v1/forecast?x", fetchFn as typeof fetch);
    expect(fetchFn).toHaveBeenCalledOnce();
    expect(r.fetchedAt).toBe(T0);
    expect(r.data).toMatchInlineSnapshot(`
      {
        "hourly": {
          "time": [],
        },
      }
    `);
  });

  it("throws on 429 so the caller keeps the cached forecast", async () => {
    const fetchFn = vi.fn(async () => new Response('{"error":true}', { status: 429 }));
    await expect(loadForecast("u", fetchFn as typeof fetch)).rejects.toThrow("Open-Meteo HTTP 429");
  });
});
