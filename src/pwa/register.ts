/**
 * Beach Day PWA client: service worker registration, update prompt and install hints. Owner: Pip (mobile-pwa-expert).
 * No UI in here: the front end (Remy) renders the toast and the install button and calls this API.
 *
 * ## Exported API
 *   initPwa(): Promise<void>
 *     Call once at start (src/main.ts). Safe to call twice. Never throws.
 *     - Registers /sw.js (scope "/") only in a production build (import.meta.env.PROD). In dev nothing is registered.
 *     - Captures `beforeinstallprompt` (Android Chrome, Samsung Internet, desktop Chromium), detects iOS, tracks standalone mode.
 *     - Checks for a new worker when the app returns to the foreground (installed apps rarely navigate), at most every 15 minutes.
 *     - In standalone mode asks the browser for persistent storage (navigator.storage.persist()), best effort.
 *
 *   Update flow (no silent reloads):
 *   onUpdateAvailable(listener: () => void): () => void
 *     Fires when a NEW worker has installed and is waiting (also right away, if one is already waiting when you subscribe).
 *     Show a toast "A new version of Beach Day is ready" with a Reload button. Returns an unsubscribe function.
 *   isUpdateAvailable(): boolean
 *   applyUpdate(): void
 *     Call from the Reload button. Tells the waiting worker to take over (SKIP_WAITING); the page reloads once, on controllerchange.
 *   holdUpdatePrompt(hold: boolean): void
 *     While true, onUpdateAvailable listeners are not called (they are called when you release it). Hold it on any screen where a
 *     reload would lose state, above all "Signing you in..." (the ?code= is single use). It is held automatically on /auth/*.
 *
 *   Install flow:
 *   getInstallState(): InstallState
 *   onInstallStateChange(listener: (state: InstallState) => void): () => void
 *   interface InstallState {
 *     standalone: boolean;       // running as an installed app: show no install UI, do show in-app Back buttons
 *     canPromptInstall: boolean; // show OUR Install button (Chromium only). Click handler calls promptInstall()
 *     showIosHint: boolean;      // iPhone/iPad browser tab that can Add to Home Screen, not dismissed: show the Share hint
 *     ios: boolean;
 *   }
 *   promptInstall(): Promise<"accepted" | "dismissed" | "unavailable">
 *     Must be called from a click. The browser prompt can be used once. A "dismissed" answer hides the button for 30 days.
 *   dismissIosHint(): void
 *     Call when the person closes the hint (and when they follow it). It never shows again on this device.
 *   Install UI is never offered on /auth/* or /console/* (installUiAllowedOn in ./platform).
 *
 * ## Rules this file keeps
 *   - The worker is never told about auth: /auth/*, /api/*, Supabase and Google are invisible to it (public/sw.js).
 *   - Nothing here stores a user's data. localStorage keys: bd.install.dismissedAt, bd.ios.hintDismissed.
 *   - Sources: MDN Using Service Workers; web.dev The service worker lifecycle; MDN Trigger installation from your PWA;
 *     knowledge/mobile-pwa-expert/docs/*.md and examples/02-offline-and-update-flow.
 */
import {
  canAddToHomeScreenFrom,
  installDismissActive,
  installUiAllowedOn,
  isIosDevice,
  isStandalone,
} from "./platform.ts";

export interface InstallState {
  standalone: boolean;
  canPromptInstall: boolean;
  showIosHint: boolean;
  ios: boolean;
}

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISSED_AT_KEY = "bd.install.dismissedAt";
const IOS_HINT_KEY = "bd.ios.hintDismissed";
const UPDATE_CHECK_EVERY_MS = 15 * 60 * 1000;

let started = false;
let registration: ServiceWorkerRegistration | null = null;
let installEvent: BeforeInstallPromptEvent | null = null;
let installed = false;
let updateWaiting: ServiceWorker | null = null;
let updateHeld = false;
let reloadRequested = false;
let lastUpdateCheck = Date.now();
const updateListeners = new Set<() => void>();
const installListeners = new Set<(state: InstallState) => void>();

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // Safari private mode, blocked storage
  }
}
function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore: the hint may show again, which is better than an error
  }
}

function standaloneNow(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return isStandalone({
    displayModeStandalone: matchMedia("(display-mode: standalone)").matches,
    displayModeFullscreen: matchMedia("(display-mode: fullscreen)").matches,
    navigatorStandalone: nav.standalone,
  });
}

export function getInstallState(): InstallState {
  const standalone = standaloneNow() || installed;
  const allowed = !standalone && installUiAllowedOn(location.pathname);
  const dismissedRaw = readStorage(DISMISSED_AT_KEY);
  const ios = isIosDevice(navigator.userAgent, navigator.maxTouchPoints);
  return {
    standalone,
    ios,
    canPromptInstall: allowed && installEvent !== null && !installDismissActive(dismissedRaw === null ? null : Number(dismissedRaw), Date.now()),
    showIosHint: allowed && ios && canAddToHomeScreenFrom(navigator.userAgent) && readStorage(IOS_HINT_KEY) === null,
  };
}

function emitInstall(): void {
  const state = getInstallState();
  for (const l of [...installListeners]) l(state);
}

export function onInstallStateChange(listener: (state: InstallState) => void): () => void {
  installListeners.add(listener);
  return () => installListeners.delete(listener);
}

export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const ev = installEvent;
  if (!ev || !getInstallState().canPromptInstall) return "unavailable";
  installEvent = null; // prompt() works once per event
  try {
    const { outcome } = await ev.prompt();
    if (outcome === "dismissed") writeStorage(DISMISSED_AT_KEY, String(Date.now()));
    return outcome;
  } catch {
    return "unavailable";
  } finally {
    emitInstall();
  }
}

export function dismissIosHint(): void {
  writeStorage(IOS_HINT_KEY, "1");
  emitInstall();
}

// ---- updates ----

export function isUpdateAvailable(): boolean {
  return updateWaiting !== null;
}

export function onUpdateAvailable(listener: () => void): () => void {
  updateListeners.add(listener);
  if (updateWaiting && !updateHeld) listener();
  return () => updateListeners.delete(listener);
}

export function holdUpdatePrompt(hold: boolean): void {
  const wasHeld = updateHeld;
  updateHeld = hold;
  if (wasHeld && !hold && updateWaiting) notifyUpdate();
}

function notifyUpdate(): void {
  if (updateHeld) return;
  for (const l of [...updateListeners]) l();
}

function markWaiting(worker: ServiceWorker): void {
  updateWaiting = worker;
  notifyUpdate();
}

export function applyUpdate(): void {
  reloadRequested = true;
  if (updateWaiting) updateWaiting.postMessage({ type: "SKIP_WAITING" });
  else location.reload(); // nothing waiting (another tab already applied it): a plain reload picks up the new worker
}

async function registerWorker(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    registration = reg;
    // An update, not the first install, is when the page already has a controller.
    if (reg.waiting && navigator.serviceWorker.controller) markWaiting(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const worker = reg.installing;
      if (!worker) return;
      worker.addEventListener("statechange", () => {
        if (worker.state === "installed" && navigator.serviceWorker.controller) markWaiting(worker);
      });
    });
    // The first install also fires controllerchange (the worker claims the page). Reload only after a tap on Reload.
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (reloadRequested) {
        reloadRequested = false;
        location.reload();
      }
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastUpdateCheck < UPDATE_CHECK_EVERY_MS) return;
      lastUpdateCheck = Date.now();
      registration?.update().catch(() => {}); // offline: try again next time
    });
  } catch {
    // Registration can fail (private mode, blocked, offline first load). The site works without it.
  }
}

async function requestPersistentStorage(): Promise<void> {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    // best effort: WebKit and Chromium decide by their own heuristics
  }
}

export async function initPwa(): Promise<void> {
  if (started) return;
  started = true;

  // Install UI (works in dev too: the events just never fire there).
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // we show our own button, not the browser's mini-infobar
    installEvent = e as BeforeInstallPromptEvent;
    emitInstall();
  });
  window.addEventListener("appinstalled", () => {
    installed = true;
    installEvent = null;
    emitInstall();
  });
  matchMedia("(display-mode: standalone)").addEventListener("change", () => {
    emitInstall();
    if (standaloneNow()) void requestPersistentStorage();
  });

  if (location.pathname === "/auth" || location.pathname.startsWith("/auth/")) updateHeld = true;
  if (standaloneNow()) void requestPersistentStorage();
  if (import.meta.env.PROD) await registerWorker();
}
