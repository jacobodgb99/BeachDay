// Unit tests for the e2e harness itself (tests/e2e/helpers). A harness that is wrong makes every e2e result wrong, so its pure parts are
// proved here without a browser: the token signer, the Netlify redirect and header emulation on the repo's real files, the copy contract
// (every API error code has Wren's words; every string a spec asks for exists), and the "safe to swim" rule (D-002).
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { createLocalJWKSet, jwtVerify, errors } from "jose";
import { describe, expect, it } from "vitest";
import { API_ERROR_STATUS } from "../../../src/types/console.ts";
import { c, hasCopy } from "../../e2e/helpers/copy.ts";
import { claimsSafeToSwim } from "../../e2e/helpers/safety.ts";
import { headersFor, parseHeaders, parseRedirects, rewrite } from "../../e2e/helpers/netlify-emulation.ts";
import { accessToken, jwks, makeSigner, signer } from "../../e2e/helpers/tokens.ts";

const ROOT = resolve(import.meta.dirname, "..", "..", "..");
const SUPA = "https://abcdefghijklmnop.supabase.co";
const NOW = 1_800_000_000;
const user = { supabaseUrl: SUPA, userId: "11111111-1111-4111-8111-111111111111", email: "lead@example.test", nowSec: NOW };

describe("tokens: a locally generated ES256 key, a JWKS and signed access tokens", () => {
  const keySet = createLocalJWKSet(jwks());
  const opts = { issuer: `${SUPA}/auth/v1`, audience: "authenticated", algorithms: ["ES256"], currentDate: new Date(NOW * 1000 + 1000) };

  it("a token verifies against the JWKS with the exact issuer, audience and algorithm", async () => {
    const { payload, protectedHeader } = await jwtVerify(accessToken(user), keySet, opts);
    expect(protectedHeader).toMatchObject({ alg: "ES256", kid: signer.kid });
    expect(payload).toMatchObject({ role: "authenticated", sub: user.userId, aal: "aal1", is_anonymous: false });
    expect(payload["session_id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(payload["session_id"]).not.toBe("00000000-0000-0000-0000-000000000000");
  });

  it("carries a sign-in timestamp in amr, as old as asked (Approve re-auth reads it)", async () => {
    const { payload } = await jwtVerify(accessToken({ ...user, amr: [{ method: "password", timestamp: NOW - 700 }] }), keySet, opts);
    expect(payload["amr"]).toEqual([{ method: "password", timestamp: NOW - 700 }]);
  });

  it("a token signed by another key with the SAME kid is refused (the forgery case)", async () => {
    const other = makeSigner(signer.kid);
    await expect(jwtVerify(accessToken(user, other), keySet, opts)).rejects.toBeInstanceOf(errors.JWSSignatureVerificationFailed);
  });

  it("an expired token is refused", async () => {
    await expect(jwtVerify(accessToken({ ...user, lifetimeS: 60 }), keySet, { ...opts, currentDate: new Date((NOW + 3600) * 1000) })).rejects.toBeInstanceOf(errors.JWTExpired);
  });

  it("the JWKS holds a public key only: no private member", () => {
    const [k] = jwks().keys;
    expect(k).toMatchObject({ kty: "EC", crv: "P-256", alg: "ES256" });
    expect(Object.keys(k!)).not.toContain("d");
  });
});

describe("netlify emulation, on the repo's real netlify.toml and public/_headers", () => {
  const toml = readFileSync(join(ROOT, "netlify.toml"), "utf8");
  const rules = parseRedirects(toml);
  const none = () => false; // pretend no file exists, so only the rules decide

  it("reads the two 200 rewrites", () => {
    expect(rules).toEqual(expect.arrayContaining([
      { from: "/console/*", to: "/console/index.html", status: 200 },
      { from: "/auth/*", to: "/auth/index.html", status: 200 },
    ]));
  });

  it("maps /auth/callback and /auth/confirm to the auth entry, /console/x to the console entry, and leaves others alone", () => {
    expect(rewrite("/auth/callback", rules, none)).toBe("/auth/index.html");
    expect(rewrite("/auth/confirm", rules, none)).toBe("/auth/index.html");
    expect(rewrite("/console/chat/1", rules, none)).toBe("/console/index.html");
    expect(rewrite("/guide/", rules, none)).toBe("/guide/");
    expect(rewrite("/authors", rules, none)).toBe("/authors"); // a prefix is not a path segment
  });

  it("a rewrite never shadows a file that exists (Netlify's default, not force)", () => {
    expect(rewrite("/auth/callback", rules, (p) => p === "/auth/callback")).toBe("/auth/callback");
  });

  const blocks = parseHeaders(readFileSync(join(ROOT, "public", "_headers"), "utf8"));
  it("every block carries the CSP, and /auth/* is no-referrer", () => {
    expect(blocks.length).toBeGreaterThanOrEqual(2);
    for (const b of blocks) expect(b.headers["content-security-policy"], b.path).toContain("script-src 'self'");
    expect(headersFor("/", blocks)["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headersFor("/auth/callback", blocks)["referrer-policy"]).toBe("no-referrer");
  });

  it("the CSP forbids inline script and style, and allows only the hosts the app is meant to call", () => {
    const csp = headersFor("/", blocks)["content-security-policy"]!;
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("style-src 'self'");
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|\*(?!\.)/);
    expect(csp).toMatch(/connect-src[^;]*api\.open-meteo\.com/);
    expect(csp).not.toMatch(/anthropic|github\.com/);
  });
});

describe("the copy contract", () => {
  const consoleDeck = JSON.parse(readFileSync(join(ROOT, "src", "copy", "console.en.json"), "utf8")) as Record<string, { text: string }>;

  it("every API error code in src/types/console.ts has Wren's words (console.error.<code>), so no code can reach the screen raw", () => {
    const missing = Object.keys(API_ERROR_STATUS).filter((code) => !(`console.error.${code}` in consoleDeck));
    expect(missing).toEqual([]);
  });

  it("no console error text is itself a snake_case code", () => {
    for (const code of Object.keys(API_ERROR_STATUS)) expect(c(`console.error.${code}`), code).not.toMatch(/\b[a-z]+_[a-z]+\b/);
  });

  it("every copy key the e2e specs ask for exists in the decks (a rename fails here, not only when the test runs)", () => {
    const files: string[] = [];
    const walk = (d: string) => readdirSync(d).forEach((f) => { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") && files.push(p); });
    walk(join(ROOT, "tests", "e2e"));
    const keys = new Set<string>();
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      for (const m of text.matchAll(/\bc\(\s*"([a-z][\w.]*\.[\w.]+)"/g)) keys.add(m[1]!);
      for (const m of text.matchAll(/(?:button|passwordField|heading)\(\s*page,\s*"([a-z][\w.]*\.[\w.]+)"/g)) keys.add(m[1]!);
      for (const m of text.matchAll(/"((?:auth|console|job|proposal|chat|agent|agents|commit|flag|footer|tab|status|action|notice|attribution|nav)\.[\w.]+)"/g)) keys.add(m[1]!);
    }
    expect(keys.size).toBeGreaterThan(40);
    const missing = [...keys].filter((k) => !hasCopy(k) && !/^console\.error\.\$/.test(k));
    expect(missing).toEqual([]);
  });

  it("the decks keep the strings D-002 and the licence fix", () => {
    expect(c("link.rip")).toBe("Official rip current forecast (National Weather Service)");
    expect(c("attribution")).toBe("Weather data by Open-Meteo.com");
    expect(c("notice.flags")).toMatch(/lifeguard/i);
    expect(c("auth.google.button")).toBe("Continue with Google");
  });
});

describe("D-002: claimsSafeToSwim", () => {
  it.each([
    "Today is safe to swim.",
    "The water is safe for swimming.",
    "Great day. Safe to swim!",
    "It is safe to swim near the pier, but not at night.",
  ])("flags a promise: %s", (t) => expect(claimsSafeToSwim(t)).toBe(true));

  it.each([
    "A high score is about comfort. It can't tell you about rip currents.",
    "We never say it is safe to swim.",
    "This does not mean it is safe to swim.",
    "A good score doesn't mean the water is safe to swim.",
    "Swim near a lifeguard and obey beach flags.",
  ])("allows a denial or silence: %s", (t) => expect(claimsSafeToSwim(t)).toBe(false));
});
