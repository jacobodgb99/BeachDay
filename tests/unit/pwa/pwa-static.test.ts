// Unit tests for the PWA module (Pip): platform detection, manifest members, icon sizes, and static rules in public/sw.js.
// Run: npx vitest run tests/unit/pwa      Browser proof of the worker: node tests/unit/pwa/sw-proof.playwright.mjs
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  canAddToHomeScreenFrom,
  installDismissActive,
  installUiAllowedOn,
  iosBrowser,
  iosVersion,
  isIosDevice,
  isStandalone,
} from "../../../src/pwa/platform.ts";

const ROOT = resolve(import.meta.dirname, "../../..");
const read = (p: string) => readFileSync(resolve(ROOT, p));
const IPHONE_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0.0.0 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME_OLD = IPHONE_CHROME.replace("17_4", "16_3");
const IPHONE_FIREFOX_164 = "Mozilla/5.0 (iPhone; CPU iPhone OS 16_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/125.0 Mobile/15E148 Safari/605.1.15";
const IPHONE_INSTAGRAM = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0";
const IPAD_DESKTOP_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";
const PIXEL_CHROME = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";

describe("platform detection", () => {
  it("finds iPhone and iPadOS in desktop mode, not Mac or Android", () => {
    expect(isIosDevice(IPHONE_SAFARI, 5)).toBe(true);
    expect(isIosDevice(IPAD_DESKTOP_UA, 5)).toBe(true);
    expect(isIosDevice(IPAD_DESKTOP_UA, 0)).toBe(false); // a real Mac
    expect(isIosDevice(PIXEL_CHROME, 5)).toBe(false);
  });
  it("names the iOS browser and version", () => {
    expect(iosBrowser(IPHONE_SAFARI)).toBe("safari");
    expect(iosBrowser(IPHONE_CHROME)).toBe("chrome");
    expect(iosBrowser(IPHONE_FIREFOX_164)).toBe("firefox");
    expect(iosBrowser(IPHONE_INSTAGRAM)).toBe("other");
    expect(iosVersion(IPHONE_SAFARI)).toEqual([17, 4]);
    expect(iosVersion(IPAD_DESKTOP_UA)).toBeNull();
  });
  it("only offers the Share hint where Add to Home Screen exists", () => {
    expect(canAddToHomeScreenFrom(IPHONE_SAFARI)).toBe(true);
    expect(canAddToHomeScreenFrom(IPHONE_CHROME)).toBe(true); // iOS 16.4+
    expect(canAddToHomeScreenFrom(IPHONE_FIREFOX_164)).toBe(true);
    expect(canAddToHomeScreenFrom(IPHONE_CHROME_OLD)).toBe(false); // 16.3 and earlier: Safari only
    expect(canAddToHomeScreenFrom(IPHONE_INSTAGRAM)).toBe(false);
  });
  it("detects standalone from either signal", () => {
    expect(isStandalone({ displayModeStandalone: true })).toBe(true);
    expect(isStandalone({ displayModeStandalone: false, navigatorStandalone: true })).toBe(true);
    expect(isStandalone({ displayModeStandalone: false, navigatorStandalone: false })).toBe(false);
    expect(isStandalone({ displayModeStandalone: false })).toBe(false);
  });
  it("hides the Android button for 30 days after a dismissal", () => {
    const day = 24 * 60 * 60 * 1000;
    expect(installDismissActive(null, 1e12)).toBe(false);
    expect(installDismissActive(1e12 - 29 * day, 1e12)).toBe(true);
    expect(installDismissActive(1e12 - 31 * day, 1e12)).toBe(false);
    expect(installDismissActive(Number.NaN, 1e12)).toBe(false);
  });
  it("keeps install UI off sign-in and console routes", () => {
    expect(installUiAllowedOn("/")).toBe(true);
    expect(installUiAllowedOn("/guide/")).toBe(true);
    expect(installUiAllowedOn("/auth/callback")).toBe(false);
    expect(installUiAllowedOn("/auth")).toBe(false);
    expect(installUiAllowedOn("/console/")).toBe(false);
  });
});

describe("manifest and icons", () => {
  const m = JSON.parse(read("public/manifest.webmanifest").toString("utf8"));
  const size = (buf: Buffer) => `${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`;
  it("has every member Chromium needs to offer install (MDN)", () => {
    expect(m.name || m.short_name).toBeTruthy();
    expect(m.start_url).toBeTruthy();
    expect(["fullscreen", "standalone", "minimal-ui", "window-controls-overlay"]).toContain(m.display);
    expect(m.display).toBe("standalone");
    expect(m.prefer_related_applications ?? false).toBe(false);
    expect(m.short_name.length).toBeLessThanOrEqual(12);
    expect(m.scope).toBe("/");
    expect(m.id).toBe("/");
    expect(m.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(m.background_color).toMatch(/^#[0-9a-f]{6}$/i);
  });
  it("lists 192 and 512 icons plus a separate maskable 512, and every file has its declared size", () => {
    for (const s of ["192x192", "512x512"]) expect(m.icons.some((i: { sizes: string; purpose: string }) => i.sizes === s && i.purpose === "any")).toBe(true);
    expect(m.icons.some((i: { purpose: string; sizes: string }) => i.purpose === "maskable" && i.sizes === "512x512")).toBe(true);
    for (const i of m.icons as { src: string; sizes: string }[]) expect(size(read(`public${i.src}`))).toBe(i.sizes);
    expect(size(read("public/icons/apple-touch-icon-180.png"))).toBe("180x180");
    expect(size(read("public/icons/favicon-32.png"))).toBe("32x32");
  });
});

describe("public/sw.js static rules", () => {
  const sw = read("public/sw.js").toString("utf8");
  it("carries the build placeholder exactly once, where the cache name is built", () => {
    expect(sw.match(/__BUILD_ID__/g)?.length).toBe(1);
    expect(sw).toMatch(/const BUILD_ID = "__BUILD_ID__";\nconst SHELL = `beachday-shell-\$\{BUILD_ID\}`/);
  });
  it("never calls skipWaiting outside the SKIP_WAITING message handler", () => {
    const calls = sw.split("\n").filter((l) => /skipWaiting\(\)/.test(l) && !l.trim().startsWith("//"));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('data.type === "SKIP_WAITING"');
  });
  it("returns early for non-GET, Authorization and /api/*, and never mentions auth hosts", () => {
    expect(sw).toMatch(/req\.method !== "GET"\) return/);
    expect(sw).toMatch(/headers\.has\("authorization"\)\) return/);
    expect(sw).toMatch(/path\.startsWith\("\/api\/"\)\) return/);
    const code = sw.replace(/(^|\s)\/\/.*$/gm, "");
    expect(code).not.toMatch(/supabase|accounts\.google|googleapis/i); // those hosts are untouched because nothing names them
  });
  it("writes to Cache Storage from exactly the install, forecast and hashed-asset paths", () => {
    const puts = sw.split("\n").filter((l) => /cache\.put\(/.test(l) && !l.trim().startsWith("//"));
    expect(puts).toHaveLength(4); // precache "/", precache optional files, hashedAsset, forecast network (runtime behaviour: sw-proof)
  });
});
