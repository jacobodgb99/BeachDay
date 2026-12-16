// Shared rig for the Function tests (owner: agent-console-engineer; reviewed by qa-engineer).
// Nothing here touches the network: Blobs is the local BlobsServer from @netlify/blobs, Claude is a scripted local
// HTTP server driven by the REAL @anthropic-ai/sdk, GitHub is an in-memory Git Data API behind an injected fetch,
// and Supabase is Juno's fakeSupabase with really signed ES256 tokens verified by the REAL verifier (createVerifier).
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { BlobsServer } from "@netlify/blobs/server";
import type { Context } from "@netlify/functions";
import { resetDeps, setDepsForTests } from "../../../netlify/functions/_lib/deps.ts";
import { createVerifier } from "../../../netlify/functions/_lib/supabase-auth.ts";
import {
  createTestSigner, fakeSupabase, LEAD_ID, mintAccessToken, TEST_ENV, TEST_NOW_S, USER_ID,
  type FakeSupabase, type TestSigner,
} from "../../helpers/supabase-test-tokens.ts";

export { LEAD_ID, USER_ID, TEST_NOW_S };
export const SITE = "https://beachday.example";
export const GH_API = "https://api.github.test";
export const HMAC_KEY = "k".repeat(48);

/** Every variable a fully configured production deploy has (test values, none real). */
export function baseEnv(): Record<string, string | undefined> {
  return {
    ...TEST_ENV,
    ANTHROPIC_API_KEY: "test-anthropic-key",
    GITHUB_TOKEN: "test-pat",
    GITHUB_READ_TOKEN: "test-read-pat",
    GITHUB_OWNER: "o",
    GITHUB_REPO: "r",
    JOB_HMAC_KEY: HMAC_KEY,
    CONSOLE_COMMITS_ENABLED: "true",
    URL: SITE,                         // Netlify's read-only site address: the only base for the agent-run call (F-04)
  };
}

// ─── Scripted Claude API ────────────────────────────────────────────────────

type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: unknown };
export interface ScriptedTurn {
  content: Block[];
  stop_reason?: string;
  status?: number;                      // e.g. 529: answer with an error instead
  usage?: { input_tokens: number; output_tokens: number };
}

export interface FakeClaude {
  url: string;
  server: Server;
  requests: { path: string; headers: Record<string, string | string[] | undefined>; body: any }[];
  script: ScriptedTurn[];
  close(): Promise<void>;
}

/** Replays the streaming event order from the docs (message_start → blocks → message_delta → message_stop). */
export async function startFakeClaude(script: ScriptedTurn[]): Promise<FakeClaude> {
  const requests: FakeClaude["requests"] = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const body = JSON.parse(raw);
    requests.push({ path: req.url ?? "", headers: req.headers, body });
    const turn = script.shift() ?? { content: [{ type: "text", text: "(script empty)" }] };
    if (turn.status) {
      res.writeHead(turn.status, { "content-type": "application/json" });
      res.end(JSON.stringify({ type: "error", error: { type: turn.status === 529 ? "overloaded_error" : "api_error", message: "fake" } }));
      return;
    }
    const usage = turn.usage ?? { input_tokens: 100, output_tokens: 20 };
    const stop = turn.stop_reason ?? (turn.content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn");
    res.writeHead(200, { "content-type": "text/event-stream" });
    const ev = (name: string, data: object) => res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
    ev("message_start", { type: "message_start", message: { id: "msg_fake", type: "message", role: "assistant", content: [], model: body.model, stop_reason: null, stop_sequence: null, usage: { input_tokens: usage.input_tokens, output_tokens: 1 } } });
    turn.content.forEach((b, index) => {
      if (b.type === "text") {
        ev("content_block_start", { type: "content_block_start", index, content_block: { type: "text", text: "" } });
        for (const part of b.text.match(/.{1,12}/gs) ?? []) ev("content_block_delta", { type: "content_block_delta", index, delta: { type: "text_delta", text: part } });
      } else {
        ev("content_block_start", { type: "content_block_start", index, content_block: { type: "tool_use", id: b.id, name: b.name, input: {} } });
        ev("content_block_delta", { type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(b.input) } });
      }
      ev("content_block_stop", { type: "content_block_stop", index });
    });
    ev("message_delta", { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: usage.output_tokens } });
    ev("message_stop", { type: "message_stop" });
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const port = (server.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${port}`, server, requests, script,
    close: () => new Promise((r) => server.close(() => r())),
  };
}

// ─── In-memory GitHub Git Data API ──────────────────────────────────────────

const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");

type FakeCommit = { tree: string; parents: string[]; message: string; at: number };

/** `now` dates new commits (the rig's clock); the initial commit is dated 0, before any baseline. */
export function fakeGitHub(initial: Record<string, string>, now: () => number = () => Date.now()) {
  const trees = new Map<string, Record<string, string>>();
  const commits = new Map<string, FakeCommit>();
  const t0 = sha1(JSON.stringify(initial)); trees.set(t0, { ...initial });
  const c0 = sha1("c0" + t0); commits.set(c0, { tree: t0, parents: [], message: "init", at: 0 });
  const state = { main: c0, inFlight: 0, maxInFlight: 0, log: [] as string[], tokens: [] as string[], failNext: new Map<string, number>(), patchLandsThenFails: false, treeTruncated: false, failCommitList: false, failMessage: "fake failure" };
  const isAncestor = (anc: string, of: string): boolean => of === anc || (commits.get(of)?.parents ?? []).some((p) => isAncestor(anc, p));
  const files = (commit = state.main) => trees.get(commits.get(commit)!.tree)!;
  const treeOf = (shaOrCommit: string) => trees.get(shaOrCommit) ?? trees.get(commits.get(shaOrCommit)?.tree ?? "");
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  const handle = async (req: Request): Promise<Response> => {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/repos\/o\/r/, "");
    const key = `${req.method} ${path}`;
    state.log.push(`${key}${url.search}`);
    state.tokens.push(req.headers.get("authorization") ?? "");
    if (!/^Bearer test-(read-)?pat$/.test(req.headers.get("authorization") ?? "")) return json(401, { message: "Bad credentials" });
    const writing = req.method !== "GET";
    if (writing && req.headers.get("authorization") !== "Bearer test-pat") return json(403, { message: "Resource not accessible by personal access token" });
    for (const [prefix, status] of state.failNext) if (key.startsWith(prefix)) { state.failNext.delete(prefix); return json(status, { message: state.failMessage }); }
    const body = writing ? await req.json() as any : {};

    if (key === "GET /git/ref/heads/main") return json(200, { ref: "refs/heads/main", object: { sha: state.main, type: "commit" } });
    if (req.method === "GET" && path.startsWith("/git/commits/")) {
      const s = path.split("/").pop()!; const c = commits.get(s);
      return c ? json(200, { sha: s, tree: { sha: c.tree }, parents: c.parents.map((p) => ({ sha: p })) }) : json(404, {});
    }
    if (req.method === "GET" && path.startsWith("/git/trees/")) {
      const t = treeOf(path.split("/").pop()!);
      if (!t) return json(404, {});
      const dirs = new Set<string>();
      for (const p of Object.keys(t)) { const parts = p.split("/"); for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/")); }
      return json(200, { tree: [...[...dirs].map((p) => ({ path: p, type: "tree", mode: "040000" })), ...Object.keys(t).map((p) => ({ path: p, type: "blob", mode: "100644" }))], truncated: state.treeTruncated });
    }
    if (req.method === "GET" && path.startsWith("/contents/")) {
      const p = decodeURIComponent(path.slice("/contents/".length));
      const t = treeOf(url.searchParams.get("ref") ?? state.main);
      const content = t?.[p];
      // A folder: the Contents API answers an array of entries (review F-03 treats it as "exists").
      if (content === undefined && t && Object.keys(t).some((k) => k.startsWith(`${p}/`))) {
        return json(200, Object.keys(t).filter((k) => k.startsWith(`${p}/`)).map((k) => ({ type: k.slice(p.length + 1).includes("/") ? "dir" : "file", path: k })));
      }
      return content === undefined ? json(404, { message: "Not Found" })
        : json(200, { type: "file", encoding: "base64", content: Buffer.from(content).toString("base64"), size: Buffer.byteLength(content), path: p });
    }
    if (req.method === "GET" && path.startsWith("/compare/")) {
      const [base, head] = path.slice("/compare/".length).split("...") as [string, string];
      if (!isAncestor(base, head)) return json(200, { status: "diverged", files: [] });
      const a = files(base), b = files(head);
      const changed = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((p) => a[p] !== b[p]).map((filename) => ({ filename }));
      return json(200, { status: base === head ? "identical" : "ahead", files: changed });
    }
    if (key === "GET /commits") {
      if (state.failCommitList) return json(503, { message: "fake outage" });
      const since = url.searchParams.get("since");
      const sinceMs = since === null ? -Infinity : Date.parse(since);
      const cap = Number(url.searchParams.get("per_page") ?? 30);
      const out = []; let c: string | undefined = state.main;
      while (c && out.length < cap) {
        const x: FakeCommit = commits.get(c)!;
        if (x.at < sinceMs) break;                     // newest first: everything after this is older
        out.push({ sha: c, commit: { message: x.message, committer: { date: new Date(x.at).toISOString() } } }); c = x.parents[0];
      }
      return json(200, out);
    }
    if (key === "POST /git/trees") {
      for (const e of body.tree) if (e.mode !== "100644" || e.type !== "blob") return json(422, { message: "bad mode" });
      const next = { ...(trees.get(body.base_tree) ?? {}) };
      for (const e of body.tree) if (e.sha === null) delete next[e.path]; else next[e.path] = e.content;
      const s = sha1(JSON.stringify(next)); trees.set(s, next); return json(201, { sha: s });
    }
    if (key === "POST /git/commits") {
      const s = sha1(JSON.stringify(body) + Math.random()); commits.set(s, { tree: body.tree, parents: body.parents, message: body.message, at: now() });
      return json(201, { sha: s });
    }
    if (key === "PATCH /git/refs/heads/main") {
      if (body.force !== false) return json(422, { message: "force must be false in these tests" });
      if (!isAncestor(state.main, body.sha)) return json(422, { message: "Update is not a fast forward" });
      state.main = body.sha;
      if (state.patchLandsThenFails) { state.patchLandsThenFails = false; return json(502, { message: "Bad gateway (but it landed)" }); }
      return json(200, { object: { sha: body.sha } });
    }
    return json(404, { message: "Not Found" });
  };

  const fetchFn = async (req: Request): Promise<Response> => {
    state.inFlight++; state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
    try { return await handle(req); } finally { state.inFlight--; }
  };

  /** A human pushes to main (for staleness tests). */
  const push = (changes: Record<string, string>) => {
    const t = { ...files(), ...changes }; const ts = sha1(JSON.stringify(t) + Math.random()); trees.set(ts, t);
    const cs = sha1(ts); commits.set(cs, { tree: ts, parents: [state.main], message: "human", at: now() }); state.main = cs; return cs;
  };
  /** Console commits (message carries "Approved-via") reachable from main: what actually landed. */
  const consoleCommits = () => {
    const out: [string, FakeCommit][] = [];
    for (let c: string | undefined = state.main; c; c = commits.get(c)?.parents[0]) {
      const x: FakeCommit = commits.get(c)!;
      if (x.message.includes("Approved-via: Beach Day Agent Console")) out.unshift([c, x]);
    }
    return out;
  };
  return { fetchFn, state, files, commits, push, c0, consoleCommits };
}
export type FakeGitHub = ReturnType<typeof fakeGitHub>;

// ─── The rig ────────────────────────────────────────────────────────────────

export interface Rig {
  env: Record<string, string | undefined>;
  clock: { ms: number };
  sb: FakeSupabase;
  signer: TestSigner;
  gh: FakeGitHub;
  claude: FakeClaude;
  /** Every fetch the Functions made that wasn't GitHub (e.g. invoking agent-run). */
  invocations: { url: string; headers: Headers; body: string }[];
  /** Calls into Claude, GitHub and Supabase so far (for "zero outbound calls" checks). */
  outbound(): { claude: number; github: number; supabase: number };
  close(): Promise<void>;
}

let blobs: { server: BlobsServer; dir: string; url: string } | null = null;

export async function startBlobs(): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "bd-blobs-"));
  const server = new BlobsServer({ directory: dir, token: "blobs-test-token" });
  const { port } = await server.start();
  blobs = { server, dir, url: `http://localhost:${port}` };
}
export async function stopBlobs(): Promise<void> {
  if (!blobs) return;
  await blobs.server.stop();
  await rm(blobs.dir, { recursive: true, force: true });
  blobs = null;
}

let siteCounter = 0;

/** A fresh rig: its own Blobs site (so tests don't share state), a fresh GitHub and a scripted Claude. */
export async function rig(opts: { script?: ScriptedTurn[]; repo?: Record<string, string>; profiles?: Record<string, string> } = {}): Promise<Rig> {
  if (!blobs) throw new Error("call startBlobs() in beforeAll");
  const signer = await createTestSigner();
  const sb = fakeSupabase({ signer, profiles: opts.profiles ?? { [LEAD_ID]: "super_admin", [USER_ID]: "user" } });
  const clock = { ms: TEST_NOW_S * 1000 };
  const gh = fakeGitHub(opts.repo ?? { "README.md": "# Beach Day\n", "src/ui/strings.ts": 'export const SAFETY = "Obey flags.";\n' }, () => clock.ms);
  const claude = await startFakeClaude(opts.script ?? []);
  const env = baseEnv();
  const invocations: Rig["invocations"] = [];
  const verify = createVerifier({ env, fetch: sb.fetch, jwks: signer.keySet, now: () => clock.ms / 1000, log: () => undefined });
  const site = `site-${process.pid}-${++siteCounter}`;

  setDepsForTests({
    env: () => env,
    now: () => clock.ms,
    verifyAccessToken: verify,
    anthropic: ({ apiKey, timeoutMs }) => new Anthropic({ apiKey, baseURL: claude.url, timeout: timeoutMs, maxRetries: 0 }),
    githubApi: GH_API,
    fetch: async (input, init) => {
      const req = new Request(input, init);
      if (req.url.startsWith(GH_API)) return gh.fetchFn(req);
      invocations.push({ url: req.url, headers: req.headers, body: await req.text() });
      return new Response(null, { status: 202 });
    },
    blobs: { siteID: site, token: "blobs-test-token", edgeURL: blobs.url, uncachedEdgeURL: blobs.url },
    repoRoot: () => process.cwd(),
    githubWriteGapMs: 0,
  });

  return {
    env, clock, sb, signer, gh, claude, invocations,
    outbound: () => ({ claude: claude.requests.length, github: gh.state.log.length, supabase: sb.calls.length }),
    close: async () => { await claude.close(); resetDeps(); },
  };
}

// ─── Requests ───────────────────────────────────────────────────────────────

export const leadToken = (r: Rig, claims: Record<string, unknown> = {}) =>
  mintAccessToken(r.signer, { nowS: Math.floor(r.clock.ms / 1000), claims: { sub: LEAD_ID, ...claims } });
export const userToken = (r: Rig) => mintAccessToken(r.signer, { nowS: Math.floor(r.clock.ms / 1000), claims: { sub: USER_ID } });

export function request(path: string, init: { method?: string; token?: string | null; body?: unknown; headers?: Record<string, string> } = {}): Request {
  const method = init.method ?? "GET";
  const headers = new Headers(init.headers ?? {});
  if (init.token) headers.set("authorization", `Bearer ${init.token}`);
  if (method !== "GET" && method !== "HEAD" && !headers.has("sec-fetch-site") && !headers.has("origin")) headers.set("sec-fetch-site", "same-origin");
  const body = init.body === undefined ? null : typeof init.body === "string" ? init.body : JSON.stringify(init.body);
  return new Request(`${SITE}${path}`, { method, headers, ...(body !== null && method !== "GET" && method !== "HEAD" ? { body } : {}) });
}

export function ctx(params: Record<string, string> = {}, deployContext = "production"): Context {
  return { params, deploy: { context: deployContext, id: "d", published: true }, site: { url: SITE } } as unknown as Context;
}

/** Reads our SSE format (the same parser the console will use). */
export async function readSse(res: Response): Promise<{ event: string; data: any }[]> {
  const text = await res.text();
  return text.split("\n\n").filter((f) => f.trim() && !f.startsWith(":")).map((f) => ({
    event: /^event: (.*)$/m.exec(f)?.[1] ?? "message",
    data: JSON.parse(/^data: (.*)$/m.exec(f)?.[1] ?? "null"),
  }));
}

export async function body(res: Response): Promise<any> {
  return JSON.parse(await res.text());
}
