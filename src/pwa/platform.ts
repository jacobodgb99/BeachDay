// Pure platform detection for the install hints (Pip). No DOM access here, so Vitest can test it in plain Node.
// Sources: MDN display-mode media feature and Trigger installation from your PWA; web.dev Learn PWA installation;
// notes in knowledge/mobile-pwa-expert/docs/install-on-ios-and-android.md.

export type IosBrowser = "safari" | "chrome" | "firefox" | "edge" | "other";

/** iPhone, iPad, iPod. iPadOS 13+ Safari sends a desktop "Macintosh" user agent, so a touch screen gives it away. */
export function isIosDevice(userAgent: string, maxTouchPoints: number): boolean {
  if (/iPhone|iPad|iPod/.test(userAgent)) return true;
  return /Macintosh/.test(userAgent) && maxTouchPoints > 1;
}

/** Which browser an iOS device is running. Every iOS browser is WebKit, but only some can use Share > Add to Home Screen. */
export function iosBrowser(userAgent: string): IosBrowser {
  if (/CriOS/.test(userAgent)) return "chrome";
  if (/FxiOS/.test(userAgent)) return "firefox";
  if (/EdgiOS/.test(userAgent)) return "edge";
  // In-app browsers (Facebook, Instagram, Line, WeChat, Google app) have no Add to Home Screen.
  if (/FBAN|FBAV|Instagram|Line\/|MicroMessenger|GSA\/|DuckDuckGo|OPiOS|OPT\//.test(userAgent)) return "other";
  if (/Safari\//.test(userAgent) || /Version\/[\d.]+.*Mobile/.test(userAgent)) return "safari";
  return "other";
}

/** "iPhone OS 17_4" gives [17, 4]. Null when the user agent has no version (iPadOS in desktop mode, unusual agents). */
export function iosVersion(userAgent: string): [number, number] | null {
  const m = /OS (\d+)[_.](\d+)/.exec(userAgent);
  if (!m) return null;
  return [Number(m[1]), Number(m[2])];
}

/** iOS and iPadOS 16.4 and later can add a site from the Share menu of Chrome, Edge, Firefox and Orion. Earlier: Safari only (MDN). */
export function canAddToHomeScreenFrom(userAgent: string): boolean {
  const browser = iosBrowser(userAgent);
  if (browser === "safari") return true;
  if (browser === "other") return false;
  const v = iosVersion(userAgent);
  return v !== null && (v[0] > 16 || (v[0] === 16 && v[1] >= 4));
}

export interface StandaloneInput {
  displayModeStandalone: boolean; // matchMedia("(display-mode: standalone)").matches
  displayModeFullscreen?: boolean; // matchMedia("(display-mode: fullscreen)").matches
  navigatorStandalone?: boolean | undefined; // navigator.standalone (iOS only)
}

/** True when the page runs as an installed app: no install UI, and in-app Back buttons are needed. */
export function isStandalone(input: StandaloneInput): boolean {
  return input.displayModeStandalone || input.displayModeFullscreen === true || input.navigatorStandalone === true;
}

export const INSTALL_DISMISS_DAYS = 30;

/** Android button: hidden for 30 days after the person dismisses the browser prompt. */
export function installDismissActive(dismissedAtMs: number | null, nowMs: number): boolean {
  if (dismissedAtMs === null || !Number.isFinite(dismissedAtMs)) return false;
  return nowMs - dismissedAtMs < INSTALL_DISMISS_DAYS * 24 * 60 * 60 * 1000;
}

/** Install UI never appears on sign-in or console screens (sign-in must not be interrupted; the console is not for the installed app's users). */
export function installUiAllowedOn(pathname: string): boolean {
  return !(pathname === "/auth" || pathname.startsWith("/auth/") || pathname === "/console" || pathname.startsWith("/console/"));
}
