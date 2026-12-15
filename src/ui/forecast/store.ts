// The forecast screen's one small store: selected beach (remembered in localStorage), the forecast, and the loading, error and offline
// flags. The view renders from this state; nothing else holds screen state. Plain module with subscribe.
import { isStale, loadForecast, OpenMeteoError, type OpenMeteoErrorKind } from "../../api/openMeteo.ts";
import { loadBeaches } from "../../api/beaches.ts";
import type { Beach, BeachForecast, LocalDate } from "../../types/forecast.ts";

export const KEYS = {
  beach: "beachday.beachId",
  forecast: "beachday.forecast.v1",
  visits: "beachday.visits",
  installDismissed: "beachday.installDismissed",
} as const;

export interface ForecastState {
  readonly beaches: readonly Beach[] | null;
  readonly beachesFailed: boolean;
  readonly beachId: string | null;
  readonly forecast: BeachForecast | null;
  /** A request is running (first load, refresh or retry). */
  readonly loading: boolean;
  /** The first load has taken more than 10 s. */
  readonly slow: boolean;
  /** The last request failed with this kind (never "aborted": cancelled requests are silent). */
  readonly errorKind: OpenMeteoErrorKind | null;
  readonly online: boolean;
  /** The day the person picked; null means the default day. */
  readonly selectedDate: LocalDate | null;
  /** "Forecast updated." for 3 s after a manual refresh succeeded. */
  readonly justRefreshed: boolean;
}

const REFETCH_AFTER_MS = 30 * 60 * 1000;
const SLOW_AFTER_MS = 10_000;

let state: ForecastState = {
  beaches: null, beachesFailed: false, beachId: null, forecast: null, loading: false, slow: false,
  errorKind: null, online: typeof navigator === "undefined" ? true : navigator.onLine, selectedDate: null, justRefreshed: false,
};
const listeners = new Set<() => void>();
let controller: AbortController | null = null;
let slowTimer: ReturnType<typeof setTimeout> | undefined;
let doneTimer: ReturnType<typeof setTimeout> | undefined;

export const getState = (): ForecastState => state;
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function set(patch: Partial<ForecastState>): void {
  state = { ...state, ...patch };
  for (const l of [...listeners]) l();
}

// ─── storage (every call may throw in private mode: the app then works for the session) ───

export function readStore(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function writeStore(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

function isForecastShape(v: unknown): v is BeachForecast {
  if (typeof v !== "object" || v === null) return false;
  const f = v as Record<string, unknown>;
  return typeof f["beachId"] === "string" && typeof f["fetchedAt"] === "string" && Array.isArray(f["days"]) && typeof f["marine"] === "object";
}

function readCachedForecast(beachId: string): BeachForecast | null {
  const raw = readStore(KEYS.forecast);
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isForecastShape(parsed) && parsed.beachId === beachId ? parsed : null;
  } catch {
    return null;
  }
}

// ─── loading ───

/** Loads one beach. If the service worker answered from its cache it says when it fetched the data (x-fetched-at); we show that time. */
async function loadStamped(beach: Beach, signal: AbortSignal): Promise<BeachForecast> {
  const stamps: number[] = [];
  const stamping: typeof fetch = async (input, init) => {
    const res = await fetch(input, init);
    const at = Date.parse(res.headers.get("x-fetched-at") ?? "");
    if (Number.isFinite(at)) stamps.push(at);
    return res;
  };
  const f = await loadForecast(beach, { signal, fetch: stamping });
  return stamps.length > 0 ? { ...f, fetchedAt: new Date(Math.min(...stamps)).toISOString() } : f;
}

export function currentBeach(): Beach | null {
  return state.beaches?.find((b) => b.id === state.beachId) ?? null;
}

export async function load(manual: boolean): Promise<void> {
  const beach = currentBeach();
  if (!beach) return;
  if (!manual && state.forecast && !isStale(state.forecast, Date.now(), REFETCH_AFTER_MS)) return;
  controller?.abort();
  const mine = new AbortController();
  controller = mine;
  clearTimeout(slowTimer);
  set({ loading: true, errorKind: null, slow: false, justRefreshed: false, online: navigator.onLine });
  slowTimer = setTimeout(() => {
    if (controller === mine) set({ slow: true });
  }, SLOW_AFTER_MS);
  try {
    const forecast = await loadStamped(beach, mine.signal);
    if (controller !== mine) return;
    clearTimeout(slowTimer);
    writeStore(KEYS.forecast, JSON.stringify(forecast));
    set({ forecast, loading: false, slow: false, errorKind: null, online: navigator.onLine, justRefreshed: manual });
    if (manual) {
      clearTimeout(doneTimer);
      doneTimer = setTimeout(() => set({ justRefreshed: false }), 3000);
    }
  } catch (e) {
    if (controller !== mine) return;
    clearTimeout(slowTimer);
    const kind = e instanceof OpenMeteoError ? e.kind : "network";
    if (kind === "aborted") {
      set({ loading: false, slow: false });
      return;
    }
    set({ loading: false, slow: false, errorKind: kind, online: navigator.onLine });
  }
}

export function chooseBeach(id: string): void {
  if (id === state.beachId) return;
  const known = state.beaches?.some((b) => b.id === id) ?? false;
  controller?.abort();
  if (!known) {
    writeStore(KEYS.beach, null);
    set({ beachId: null, forecast: null, errorKind: null, loading: false, slow: false, selectedDate: null });
    return;
  }
  writeStore(KEYS.beach, id);
  set({ beachId: id, forecast: readCachedForecast(id), errorKind: null, selectedDate: null, justRefreshed: false });
  void load(false);
}

export function selectDate(date: LocalDate): void {
  set({ selectedDate: date });
}

export async function loadBeachList(): Promise<void> {
  set({ beachesFailed: false });
  try {
    const beaches = await loadBeaches();
    set({ beaches });
    const stored = readStore(KEYS.beach);
    if (stored !== null && beaches.some((b) => b.id === stored)) chooseBeach(stored);
    else if (stored !== null) writeStore(KEYS.beach, null); // an id that left beaches.json is treated as first run, with no error
  } catch {
    set({ beachesFailed: true });
  }
}

/** Wire the page to the network and to coming back to the app. Call once. */
export function startListening(): void {
  window.addEventListener("online", () => {
    set({ online: true });
    void load(false);
  });
  window.addEventListener("offline", () => set({ online: false }));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void load(false);
  });
}
