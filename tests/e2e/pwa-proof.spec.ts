// Adopts Pip's browser proof of the PWA layer (tests/unit/pwa/sw-proof.playwright.mjs): the real public/sw.js and src/pwa/register.ts
// around a one-page harness app, served by its own vite preview in a temp directory (so it never touches dist/ or the e2e snapshot).
// It proves what offline.spec.ts cannot without a second deploy: the update flow (new worker waits, prompt held then released, old
// shell cache deleted), the Open-Meteo cache rules, the install prompt and the iOS hint. The script exits non-zero on any failed
// check; this spec runs it once and shows its output on failure. Chromium only (no WebKit here), so it runs on the desktop project.
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";

const run = promisify(execFile);
const SCRIPT = resolve(import.meta.dirname, "..", "unit", "pwa", "sw-proof.playwright.mjs");

test("the service worker, update prompt, install prompt and iOS hint pass Pip's browser proof (9 checks)", async () => {
  test.setTimeout(180_000);
  const { stdout } = await run(process.execPath, [SCRIPT], { cwd: resolve(import.meta.dirname, "..", ".."), timeout: 170_000, env: { ...process.env, BEACHDAY_LOCAL_BUILD: "1" } })
    .catch((e: { stdout?: string; stderr?: string }) => { throw new Error(`sw-proof failed\n${e.stdout ?? ""}\n${e.stderr ?? ""}`); });
  const checks = stdout.split("\n").filter((l) => /^\d+\. /.test(l));
  expect(checks.length, stdout).toBeGreaterThanOrEqual(9);
  expect(stdout.trimEnd().endsWith("OK")).toBe(true);
});
