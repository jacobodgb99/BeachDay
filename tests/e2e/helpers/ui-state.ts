// Which pages are still the wave-0 stubs ("<!-- stub: owner replaces -->"). A spec for a page that is still a stub is marked
// test.fixme for that reason only, and switches on by itself the moment the owner replaces the file: no edit here, no forgotten skip.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "@playwright/test";

const ROOT = resolve(import.meta.dirname, "..", "..", "..");
export type Entry = "index.html" | "console/index.html" | "auth/index.html" | "how-it-works/index.html" | "resources/index.html" | "guide/index.html";

export const isStub = (entry: Entry): boolean => /<!--\s*stub:\s*owner replaces\s*-->/i.test(readFileSync(join(ROOT, entry), "utf8"));

/** Call inside `test.beforeEach` (or a test): marks the test fixme while the page is a stub. */
export function fixmeWhileStub(entry: Entry, owner: string): void {
  test.fixme(isStub(entry), `${entry} is still a stub; ${owner} replaces it (wave 2). This test switches on by itself.`);
}
