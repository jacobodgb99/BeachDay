// AUTH-RED-04 (doc 05 §1.4): the Redirect URLs list the lead pastes into Supabase, kept in the repo as
// supabase/redirect-urls.txt, has no wildcard of any kind, no http, no localhost, no foreign origin, and exactly the two
// canonical routes. The lint is src/auth/redirects.ts lintRedirectAllowList (ported from
// knowledge/supabase-auth-engineer/examples/03-redirect-allowlist). Live counterpart: SEC-02 (doc 05 §1.7 check 9).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AUTH_CALLBACK_PATH, AUTH_CONFIRM_PATH } from "../../../src/auth/config.ts";
import {
  emailRedirectTo,
  lintRedirectAllowList,
  oauthRedirectTo,
  PRODUCTION_ORIGIN_PLACEHOLDER,
  redirectAllowList,
} from "../../../src/auth/redirects.ts";

const ORIGIN = "https://beach-day.example"; // placeholder origin, not the real site
const LIST_FILE = join(import.meta.dirname, "../../../supabase/redirect-urls.txt");

/** The entries of supabase/redirect-urls.txt with the placeholder replaced, as the lead would paste them. */
function repoList(origin = ORIGIN): string[] {
  return readFileSync(LIST_FILE, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#"))
    .map((l) => l.split(PRODUCTION_ORIGIN_PLACEHOLDER).join(origin));
}

describe("AUTH-RED-04: the production Redirect URLs list", () => {
  it("AUTH-RED-04: supabase/redirect-urls.txt passes the lint and is exactly the two canonical URLs", () => {
    const entries = repoList();
    expect(lintRedirectAllowList(entries, ORIGIN)).toEqual([]);
    expect(entries).toEqual([`${ORIGIN}${AUTH_CALLBACK_PATH}`, `${ORIGIN}${AUTH_CONFIRM_PATH}`]);
    expect(entries).toEqual(redirectAllowList(ORIGIN));
    // The raw file holds no wildcard and no other origin, even in an entry the substitution didn't touch.
    const raw = readFileSync(LIST_FILE, "utf8").split("\n").filter((l) => l.trim() !== "" && !l.trim().startsWith("#"));
    for (const line of raw) {
      expect(line.startsWith(PRODUCTION_ORIGIN_PLACEHOLDER)).toBe(true);
      expect(line.slice(PRODUCTION_ORIGIN_PLACEHOLDER.length)).not.toMatch(/[*?[\]]|localhost|127\.0\.0\.1|http:/i);
    }
  });

  it("AUTH-RED-04: what the code sends to Supabase is on that list (no ?next) or on the Site URL host", () => {
    const list = new Set(redirectAllowList(ORIGIN));
    expect(list.has(oauthRedirectTo(ORIGIN))).toBe(true);
    expect(list.has(emailRedirectTo(ORIGIN))).toBe(true);
    const withNext = new URL(oauthRedirectTo(ORIGIN, "/console/"));
    expect(list.has(withNext.origin + withNext.pathname)).toBe(true);
  });

  it.each([
    ["*", "wildcard"],
    [`${ORIGIN}/*`, "wildcard"],
    [`${ORIGIN}/**`, "wildcard"],
    ["https://**--beach-day.netlify.app/**", "wildcard"],
    ["https://*--beach-day.netlify.app/auth/callback", "wildcard"],
    [`${ORIGIN}/auth/callbac?`, "wildcard"],
    [`${ORIGIN}/auth/[c]allback`, "wildcard"],
    ["http://localhost:3000/**", "wildcard"],
    ["http://localhost:5173/auth/callback", "localhost"],
    ["https://localhost/auth/callback", "localhost"],
    ["https://127.0.0.1/auth/callback", "localhost"],
    ["http://beach-day.example/auth/callback", "not https"],
    ["https://beach-day.example.evil.example/auth/callback", "origin"],
    ["https://deploy-preview-1--beach-day.netlify.app/auth/callback", "origin"],
    [`${ORIGIN}/auth/reset`, "path"],
    [`${ORIGIN}/`, "path"],
    [`${ORIGIN}/auth/callback?next=/console/`, "exact"],
    [`${ORIGIN}/auth/callback#x`, "exact"],
    [`${ORIGIN}/auth/callback/`, "path"],
    ["https://user@beach-day.example/auth/callback", "exact"],
    ["not a url", "not a valid URL"],
  ])("AUTH-RED-04: refuses %s", (entry, problem) => {
    const findings = lintRedirectAllowList([entry, ...redirectAllowList(ORIGIN)], ORIGIN);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.entry).toBe(entry);
    expect(findings[0]?.problem).toContain(problem);
  });

  it("AUTH-RED-04: a list missing one of the two routes is reported", () => {
    expect(lintRedirectAllowList([`${ORIGIN}${AUTH_CALLBACK_PATH}`], ORIGIN)).toEqual([{ entry: `${ORIGIN}${AUTH_CONFIRM_PATH}`, problem: "missing" }]);
  });

  it("AUTH-RED-04: the deliberately bad list from example 03 is refused line by line", () => {
    const bad = readFileSync(join(import.meta.dirname, "../../../knowledge/supabase-auth-engineer/examples/03-redirect-allowlist/allowlist.bad.txt"), "utf8")
      .split("\n").map((l) => l.trim()).filter((l) => l !== "" && !l.startsWith("#"));
    expect(bad.length).toBeGreaterThan(0);
    const flagged = lintRedirectAllowList([...bad, ...redirectAllowList(ORIGIN)], ORIGIN).map((f) => f.entry);
    expect(flagged).toEqual(bad);
  });
});
