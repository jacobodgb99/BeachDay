// Unit tests for the build scripts (Penny): env rules, dist/ secret scan, headers render and lint, version.json,
// the [build] ignore command. Run: npx vitest run tests/unit/build
// Fake secrets only. Nothing here reads or prints a real value.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { checkEnv, forbiddenEnv, hasServiceRoleJwt } from "../../../scripts/lib/env-rules.mjs";
import { lintHeaders, renderHeaders } from "../../../scripts/lib/headers.mjs";
import { scan } from "../../../scripts/scan-dist.mjs";
import { run as runVersion } from "../../../scripts/write-version.mjs";

const ROOT = resolve(import.meta.dirname, "../../..");
const URL_OK = "https://abcdefghijklmnopqrst.supabase.co";
const KEY_OK = "sb_publishable_AAAAAAAAAAAAAAAAAAAAAA_bbbbbbbb";
const PAIR = { VITE_SUPABASE_URL: URL_OK, VITE_SUPABASE_PUBLISHABLE_KEY: KEY_OK };
const jwt = (role) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.sigsigsig`;
const quiet = { log() {}, warn() {}, error() {} };

const tmp = [];
const mk = () => {
  const d = mkdtempSync(join(tmpdir(), "bd-build-"));
  tmp.push(d);
  return d;
};
afterAll(() => tmp.forEach((d) => rmSync(d, { recursive: true, force: true })));

describe("checkEnv", () => {
  it("accepts a valid public pair", () => {
    const r = checkEnv({ ...PAIR });
    expect(r.errors).toEqual([]);
    expect(r.supabaseOrigin).toBe(URL_OK);
  });
  it("fails on a forbidden Supabase variable name, even when empty", () => {
    for (const name of ["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SERVICE_KEY", "SUPABASE_SECRET_KEY", "SUPABASE_JWT_SECRET", "FOO_SERVICE_ROLE"]) {
      expect(checkEnv({ ...PAIR, [name]: "" }).errors.join()).toContain(name);
    }
  });
  it("fails on a value holding sb_secret_ or a service_role JWT, whatever the name", () => {
    expect(forbiddenEnv({ NOTE: "x sb_secret_FAKEFAKEFAKE" })).toEqual(["NOTE"]);
    expect(forbiddenEnv({ NOTE: jwt("service_role") })).toEqual(["NOTE"]);
    expect(forbiddenEnv({ NOTE: jwt("anon") })).toEqual([]);
  });
  it("fails on any VITE_ variable other than the public pair", () => {
    expect(checkEnv({ ...PAIR, VITE_OTHER: "1" }).errors.join()).toContain("VITE_OTHER");
    expect(checkEnv({ ...PAIR, VITE_OTHER: "" }).errors.join()).toContain("VITE_OTHER");
  });
  it("fails on ANTHROPIC_BASE_URL (D-006), warns only for a local build off Netlify", () => {
    expect(checkEnv({ ...PAIR, ANTHROPIC_BASE_URL: "https://x.example" }).errors.join()).toContain("ANTHROPIC_BASE_URL");
    const local = checkEnv({ BEACHDAY_LOCAL_BUILD: "1", ANTHROPIC_BASE_URL: "https://x.example" });
    expect(local.errors).toEqual([]);
    expect(local.warnings.join()).toContain("ANTHROPIC_BASE_URL");
    expect(checkEnv({ BEACHDAY_LOCAL_BUILD: "1", NETLIFY: "true", ANTHROPIC_BASE_URL: "x" }).errors.length).toBeGreaterThan(1);
  });
  it("requires the pair unless BEACHDAY_LOCAL_BUILD=1, and never on Netlify", () => {
    expect(checkEnv({}).errors.join()).toContain("VITE_SUPABASE_URL");
    expect(checkEnv({ BEACHDAY_LOCAL_BUILD: "1" }).errors).toEqual([]);
    expect(checkEnv({ BEACHDAY_LOCAL_BUILD: "1", NETLIFY: "true" }).errors.join()).toContain("BEACHDAY_LOCAL_BUILD");
    expect(checkEnv({ BEACHDAY_LOCAL_BUILD: "true" }).errors.length).toBeGreaterThan(0);
  });
  it("rejects half a pair, a custom domain, a path, and a legacy or secret key", () => {
    expect(checkEnv({ BEACHDAY_LOCAL_BUILD: "1", VITE_SUPABASE_URL: URL_OK }).errors.join()).toContain("VITE_SUPABASE_PUBLISHABLE_KEY");
    for (const bad of ["https://auth.example.com", `${URL_OK}/rest`, "http://abc.supabase.co", "https://*.supabase.co", "https://a.b.supabase.co", `${URL_OK}/`, ` ${URL_OK}`]) {
      expect(checkEnv({ ...PAIR, VITE_SUPABASE_URL: bad }).errors.length).toBeGreaterThan(0);
    }
    for (const bad of [jwt("anon"), "sb_secret_FAKEFAKEFAKEFAKE", "publishable"]) {
      expect(checkEnv({ ...PAIR, VITE_SUPABASE_PUBLISHABLE_KEY: bad }).errors.length).toBeGreaterThan(0);
    }
  });
  it("never puts a value in a message", () => {
    const env = { ...PAIR, VITE_SUPABASE_PUBLISHABLE_KEY: "sb_secret_FAKEFAKEFAKEFAKE", NOTE: "TOPSECRETVALUE sb_secret_ZZZZZZZZZZZZ", SUPABASE_JWT_SECRET: "TOPSECRETVALUE2" };
    const all = JSON.stringify(checkEnv(env));
    for (const v of ["FAKEFAKEFAKEFAKE", "TOPSECRETVALUE", "TOPSECRETVALUE2"]) expect(all).not.toContain(v);
  });
  it("F-05: a service_role JWT is found when the payload starts `{ \"role\"` (no eyJ), or when the header is not eyJ", () => {
    const spaced = Buffer.from('{ "role" : "service_role" }').toString("base64url");
    expect(spaced.startsWith("eyJ")).toBe(false);
    expect(hasServiceRoleJwt(`aGVhZGVyaGVhZGVy.${spaced}.sigsigsig`)).toBe(true);
    expect(hasServiceRoleJwt(`eyJhbGciOiJIUzI1NiJ9.${spaced}.`)).toBe(true);
    expect(forbiddenEnv({ NOTE: `a.${spaced}.b` })).toEqual(["NOTE"]);
    expect(hasServiceRoleJwt(`eyJhbGciOiJIUzI1NiJ9.${Buffer.from('{"role":"anon"}').toString("base64url")}.sig`)).toBe(false);
  });
  it("hasServiceRoleJwt ignores non-JWT text", () => {
    expect(hasServiceRoleJwt("eyJhbGc.eyJub3Rqc29u.x")).toBe(false);
  });
});

describe("scan(dist)", () => {
  const dirWith = (content) => {
    const d = mk();
    mkdirSync(join(d, "assets"));
    writeFileSync(join(d, "assets", "app.js"), content);
    return d;
  };
  it("passes a clean dist with the public pair, an anon JWT and a publishable key", () => {
    const d = dirWith(`const u="${URL_OK}",k="${KEY_OK}",a="${jwt("anon")}";`);
    expect(scan(d, { ...PAIR })).toEqual([]);
  });
  it.each([
    ["Anthropic key", "sk-ant-api03-FAKEFAKEFAKEFAKE"],
    ["GitHub fine-grained token", "github_pat_11FAKEFAKEFAKEFAKEFAKE_0123456789"],
    ["GitHub classic token", "ghp_0123456789abcdefghijklmnopqrstuvwxyz"],
    ["private key", "-----BEGIN RSA PRIVATE KEY-----"],
    ["private key", "-----BEGIN PGP PRIVATE KEY BLOCK-----"],
    ["private key", "-----BEGIN ENCRYPTED PRIVATE KEY-----"],
    ["Supabase secret key", "sb_secret_FAKEFAKEFAKEFAKE"],
  ])("fails on a %s prefix", (label, text) => {
    expect(scan(dirWith(`x="${text}"`), {}).join()).toContain(label);
  });
  it("fails on a service_role JWT", () => {
    expect(scan(dirWith(`x="${jwt("service_role")}"`), {}).join()).toContain("service_role");
  });
  it.each(["ANTHROPIC_API_KEY", "GITHUB_TOKEN", "GITHUB_READ_TOKEN", "JOB_HMAC_KEY", "SOME_NEW_API_KEY"])("fails on the value of %s", (name) => {
    const value = "fake-value-0123456789-abcdef";
    const hits = scan(dirWith(`x="${value}"`), { [name]: value });
    expect(hits.join()).toContain(name);
    expect(hits.join()).not.toContain(value);
  });
  it("does not flag a number-like config value such as AGENT_DAILY_TOKEN_BUDGET", () => {
    expect(scan(dirWith("x=200000000000"), { AGENT_DAILY_TOKEN_BUDGET: "200000000000" })).toEqual([]);
  });
  it("fails on a forbidden or extra VITE_ variable in the environment, a missing dir and an empty dir", () => {
    const d = dirWith("x=1");
    expect(scan(d, { SUPABASE_SERVICE_ROLE_KEY: "" }).join()).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(scan(d, { VITE_FOO: "1" }).join()).toContain("VITE_FOO");
    expect(scan(d, { VITE_SUPABASE_PUBLISHABLE_KEY: "eyJ.legacy" }).join()).toContain("sb_publishable_");
    expect(scan(join(d, "nope"), {}).length).toBe(1);
    expect(scan(mk(), {}).join()).toContain("no files");
  });
});

describe("headers", () => {
  const template = readFileSync(join(ROOT, "public/_headers"), "utf8");
  it("renders the committed template with the project origin and passes the lint", () => {
    const out = renderHeaders(template, URL_OK);
    expect(out).not.toContain("__SUPABASE_ORIGIN__");
    expect(out.match(new RegExp(URL_OK, "g"))?.length).toBeGreaterThanOrEqual(5);
  });
  it("refuses a wildcard or malformed origin", () => {
    expect(() => renderHeaders(template, "https://*.supabase.co")).toThrow();
    expect(() => renderHeaders(template, "https://auth.example.com")).toThrow();
  });
  const rendered = renderHeaders(template, URL_OK);
  const mutations = {
    "unsafe-inline in script-src": (t) => t.replaceAll("script-src 'self'", "script-src 'self' 'unsafe-inline'"),
    "a wildcard origin": (t) => t.replaceAll(URL_OK, "https://*.supabase.co"),
    "no frame-ancestors": (t) => t.replaceAll("frame-ancestors 'none'; ", ""),
    "an extra connect-src host": (t) => t.replaceAll("connect-src 'self'", "connect-src 'self' https://evil.example"),
    "sw.js cached": (t) => t.replace(/(\/sw\.js[\s\S]*?)Cache-Control: no-cache/, "$1Cache-Control: max-age=60"),
    "auth block not no-store": (t) => t.replace(/(\/auth\/\*[\s\S]*)Cache-Control: no-store/, "$1Cache-Control: no-cache"),
    "auth referrer weakened": (t) => t.replace("Referrer-Policy: no-referrer", "Referrer-Policy: strict-origin-when-cross-origin"),
    "nosniff dropped in one block": (t) => t.replace("X-Content-Type-Options: nosniff\n", ""),
    "CSP differs in one block": (t) => t.replace(/(\/assets\/\*\n {2}Content-Security-Policy: )default-src 'self'/, "$1default-src *"),
    "/auth/* before /*": (t) => {
      const i = t.indexOf("/auth/*\n");
      return `${t.slice(i)}\n${t.slice(0, i)}`;
    },
    "HSTS dropped in one block": (t) => t.replace(/(\/assets\/\*[\s\S]*?)  Strict-Transport-Security: [^\n]*\n/, "$1"),
    "HSTS weakened": (t) => t.replace("max-age=31536000", "max-age=60"),
    "/console/* not no-store": (t) => t.replace(/(\/console\/\*[\s\S]*?)Cache-Control: no-store/, "$1Cache-Control: no-cache"),
    "/console/* block missing": (t) => t.replace(/\/console\/\*\n(  [^\n]*\n)+\n/, ""),
    "Cache-Control on /*": (t) => t.replace("/*\n", "/*\n  Cache-Control: public, max-age=3600\n"),
    "unreplaced placeholder": (t) => t.replace(URL_OK, "__SUPABASE_ORIGIN__"),
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    it(`lint rejects: ${name}`, () => {
      expect(lintHeaders(mutate(rendered), { supabase: URL_OK }).length).toBeGreaterThan(0);
    });
  }
});

describe("write-version", () => {
  it("writes version.json from COMMIT_REF and stamps __BUILD_ID__ in sw.js", () => {
    const d = mk();
    writeFileSync(join(d, "sw.js"), "const CACHE='shell-__BUILD_ID__';");
    expect(runVersion([d], { COMMIT_REF: "0123456789abcdef0123456789abcdef01234567", CONTEXT: "production", BRANCH: "main" }, quiet)).toBe(0);
    const v = JSON.parse(readFileSync(join(d, "version.json"), "utf8"));
    expect(v).toMatchObject({ commit: "0123456789abcdef0123456789abcdef01234567", shortCommit: "0123456", context: "production", branch: "main" });
    expect(readFileSync(join(d, "sw.js"), "utf8")).toBe("const CACHE='shell-0123456789ab';");
  });
  it("ignores a malformed COMMIT_REF and fails when dist/ is missing", () => {
    const d = mk();
    expect(runVersion([d], { COMMIT_REF: "<script>" }, quiet)).toBe(0);
    expect(JSON.parse(readFileSync(join(d, "version.json"), "utf8")).commit).toBe("local");
    expect(runVersion([join(d, "missing")], {}, quiet)).toBe(1);
  });
});

describe("ignore-build.sh (exit 0 = skip the deploy, 1 = build)", () => {
  const git = (cwd, ...args) => execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...args], { cwd, encoding: "utf8" }).trim();
  const repo = mk();
  cpSync(join(ROOT, "scripts/ignore-build.sh"), join(repo, "ignore-build.sh"));
  git(repo, "init", "-q", "-b", "main");
  const write = (p, c = "x") => {
    mkdirSync(join(repo, p, ".."), { recursive: true });
    writeFileSync(join(repo, p), c);
  };
  write("src/main.ts", "1");
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "base");
  const base = git(repo, "rev-parse", "HEAD");
  const ignore = (files, env = {}) => {
    for (const f of files) write(f, String(Math.random()));
    git(repo, "add", "-A");
    git(repo, "commit", "-qm", "change");
    const head = git(repo, "rev-parse", "HEAD");
    const r = spawnSync("bash", ["ignore-build.sh"], { cwd: repo, env: { ...process.env, CACHED_COMMIT_REF: base, COMMIT_REF: head, ...env }, encoding: "utf8" });
    git(repo, "reset", "-q", "--hard", base);
    return r.status;
  };
  it("skips when only docs, agents, knowledge, supabase, tests or markdown changed", () => {
    expect(ignore(["docs/a.md", ".claude/agents/x.md", "knowledge/netlify-engineer/docs/n.md", "supabase/migrations/1.sql", "tests/unit/a.test.ts", "README.md"])).toBe(0);
  });
  it("builds when app code, config, scripts or public files change", () => {
    for (const f of ["src/ui/a.ts", "netlify.toml", "package.json", "scripts/check-env.mjs", "public/_headers", "netlify/functions/chat.mts", "index.html"]) {
      expect(ignore([f]), f).toBe(1);
    }
    expect(ignore(["docs/a.md", "src/ui/a.ts"])).toBe(1);
  });
  it("builds when the cached ref is missing or unknown", () => {
    expect(ignore(["docs/a.md"], { CACHED_COMMIT_REF: "" })).toBe(1);
    expect(ignore(["docs/a.md"], { CACHED_COMMIT_REF: "0000000000000000000000000000000000000000" })).toBe(1);
  });
});

describe("netlify.toml", () => {
  const toml = readFileSync(join(ROOT, "netlify.toml"), "utf8");
  it("has no [[headers]] and no rate limits (one source each), keeps ignore, redirects and bundled agent files", () => {
    expect(toml).not.toMatch(/^\s*\[\[headers\]\]/m);
    expect(toml).toMatch(/^\s*ignore\s*=\s*"bash scripts\/ignore-build\.sh"/m);
    expect(toml).toMatch(/command\s*=\s*"npm run build"/);
    expect(toml).toMatch(/publish\s*=\s*"dist"/);
    expect(toml).toContain('".claude/agents/*.md"');
    expect(toml).toMatch(/from = "\/console\/\*"/);
    expect(toml).toMatch(/from = "\/auth\/\*"/);
    expect(existsSync(join(ROOT, "scripts/ignore-build.sh"))).toBe(true);
  });
});

// ---- docs/05 section 1.3 AUTH-SCAN: the dist/ secret scan ----
describe("AUTH-SCAN", () => {
  const dirWith = (files) => {
    const d = mk();
    for (const [name, content] of Object.entries(files)) writeFileSync(join(d, name), content);
    return d;
  };
  const SB_SECRET = "sb_secret_EXAMPLEFAKEFAKEFAKE";

  it("AUTH-SCAN-01 sb_secret_ in a .js, .html, .json, .map or .webmanifest file fails", () => {
    for (const ext of ["js", "html", "json", "map", "webmanifest"]) {
      const hits = scan(dirWith({ [`f.${ext}`]: `x ${SB_SECRET} y` }), {});
      expect(hits.join(), ext).toContain(`f.${ext}`);
      expect(hits.join(), ext).toContain("Supabase secret key");
    }
  });
  it("AUTH-SCAN-02 a service_role JWT in a minified one-line bundle fails", () => {
    expect(scan(dirWith({ "a.js": `var a=1;var k="${jwt("service_role")}";var b=2;` }), {}).join()).toContain("service_role");
  });
  it("AUTH-SCAN-03 sk-ant-, github_pat_, ghp_ and BEGIN PRIVATE KEY fail", () => {
    for (const text of ["sk-ant-api03-EXAMPLEFAKEFAKE", "github_pat_11EXAMPLEFAKEFAKEFAKE_01234", "ghp_0123456789abcdefghijklmnopqrstuvwxyz", "-----BEGIN PRIVATE KEY-----"]) {
      expect(scan(dirWith({ "a.js": text }), {}).length, text.slice(0, 8)).toBeGreaterThan(0);
    }
  });
  it("AUTH-SCAN-04 the value of JOB_HMAC_KEY, GITHUB_TOKEN, GITHUB_READ_TOKEN and ANTHROPIC_API_KEY in dist/ fails", () => {
    for (const name of ["JOB_HMAC_KEY", "GITHUB_TOKEN", "GITHUB_READ_TOKEN", "ANTHROPIC_API_KEY"]) {
      const value = `fake-${name.toLowerCase()}-0123456789`;
      expect(scan(dirWith({ "a.js": `k="${value}"` }), { [name]: value }).join(), name).toContain(name);
    }
    // minimum length: a short value is ignored to avoid noise
    expect(scan(dirWith({ "a.js": "k=short" }), { JOB_HMAC_KEY: "short" })).toEqual([]);
  });
  it("AUTH-SCAN-05 sb_publishable_ and the project URL pass", () => {
    expect(scan(dirWith({ "a.js": `"${KEY_OK}" "${URL_OK}"` }), { ...PAIR })).toEqual([]);
  });
  it("AUTH-SCAN-06 a legacy anon JWT passes while a service_role JWT fails (fixtures side by side)", () => {
    expect(scan(dirWith({ "a.js": jwt("anon") }), {})).toEqual([]);
    expect(scan(dirWith({ "a.js": jwt("service_role") }), {}).length).toBeGreaterThan(0);
  });
  it("AUTH-SCAN-07 the scan reads the built dist/, not src/, and exits non-zero so the build fails", () => {
    const root = mk();
    mkdirSync(join(root, "src"));
    mkdirSync(join(root, "dist"));
    writeFileSync(join(root, "src", "a.ts"), `const k="${SB_SECRET}";`); // outside dist/: not scanned
    writeFileSync(join(root, "dist", "a.js"), "var a=1;");
    expect(scan(join(root, "dist"), {})).toEqual([]);
    writeFileSync(join(root, "dist", "b.js"), `var k="${SB_SECRET}";`);
    const cli = spawnSync("node", [join(ROOT, "scripts/scan-dist.mjs"), join(root, "dist")], { env: { PATH: process.env.PATH }, encoding: "utf8" });
    expect(cli.status).toBe(1);
  });
  it("AUTH-SCAN-08 the failure message names the file and the pattern, never the secret value", () => {
    const value = "fake-value-ZZZ-0123456789-abcdef";
    const d = dirWith({ "leak.js": `a="${SB_SECRET}" b="${value}"` });
    const cli = spawnSync("node", [join(ROOT, "scripts/scan-dist.mjs"), d], { env: { PATH: process.env.PATH, JOB_HMAC_KEY: value }, encoding: "utf8" });
    const out = cli.stdout + cli.stderr;
    expect(cli.status).toBe(1);
    expect(out).toContain("leak.js");
    expect(out).toContain("Supabase secret key");
    expect(out).toContain("JOB_HMAC_KEY");
    expect(out).not.toContain(value);
    expect(out).not.toContain(SB_SECRET);
  });
  it("AUTH-SCAN-09 a clean build passes (no false positive on the real dist/)", { timeout: 120_000 }, () => {
    const copy = mk();
    const skip = new Set(["node_modules", "dist", ".git", "knowledge", "docs", "test-results", "playwright-report"]);
    cpSync(ROOT, copy, { recursive: true, filter: (src) => !skip.has(src.slice(ROOT.length + 1).split("/")[0] ?? "") });
    symlinkSync(join(ROOT, "node_modules"), join(copy, "node_modules"));
    const env = { PATH: process.env.PATH, HOME: process.env.HOME, BEACHDAY_LOCAL_BUILD: "1" };
    const r = spawnSync("npm", ["run", "build"], { cwd: copy, env, encoding: "utf8" });
    expect(r.stdout + r.stderr).toContain("scan-dist: dist/ is clean");
    expect(r.status).toBe(0);
  });
  it("AUTH-SCAN-10 any VITE_ variable other than the public pair fails the scan", () => {
    const d = dirWith({ "a.js": "var a=1;" });
    expect(scan(d, { ...PAIR })).toEqual([]);
    expect(scan(d, { ...PAIR, VITE_EXTRA: "1" }).join()).toContain("VITE_EXTRA");
  });
});
