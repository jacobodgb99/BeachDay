// GitHub REST for the console. This module never reads a token from the environment: the caller passes it in,
// so GITHUB_TOKEN is named only in proposals.mts (approve) and GITHUB_READ_TOKEN only in agent-run-background.mts
// (console rules §4; SEC-04 grep test). Base URL injectable for tests (deps().githubApi).
// Sources: knowledge/agent-console-engineer/docs/github-git-data-commits.md, github-contents-api.md.
import { deps } from "./deps.ts";

export interface GhConfig {
  readonly owner: string;
  readonly repo: string;
  readonly token: string;
}

export class GitHubError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** main moved since the proposal's baseSha and touched a proposed path (doc 04 §4 commit step 1). */
export class StaleError extends Error {}

const REPO_PART = /^[A-Za-z0-9_.-]{1,100}$/;

/** GITHUB_OWNER / GITHUB_REPO plus the token the caller chose; null if any is missing or malformed. */
export function ghConfig(token: string | undefined): GhConfig | null {
  const env = deps().env();
  const owner = env.GITHUB_OWNER, repo = env.GITHUB_REPO;
  if (!token || !owner || !repo || !REPO_PART.test(owner) || !REPO_PART.test(repo)) return null;
  return { owner, repo, token };
}

async function gh<T>(cfg: GhConfig, method: string, path: string, body?: unknown): Promise<T> {
  const d = deps();
  const res = await d.fetch(`${d.githubApi}/repos/${cfg.owner}/${cfg.repo}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${cfg.token}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "beach-day-agent-console",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  if (!res.ok) throw new GitHubError(res.status, `${method} ${path.split("?")[0]} → ${res.status}`);   // never the body
  return (text ? JSON.parse(text) : {}) as T;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const SHA = /^[0-9a-f]{40}$/;

// ─── Reads (agent-run with GITHUB_READ_TOKEN; approve with GITHUB_TOKEN) ────

export async function mainHead(cfg: GhConfig): Promise<string> {
  const r = await gh<{ object?: { sha?: unknown } }>(cfg, "GET", "/git/ref/heads/main");
  const sha = r.object?.sha;
  if (typeof sha !== "string" || !SHA.test(sha)) throw new GitHubError(502, "unexpected ref shape");
  return sha;
}

/** Every blob path at `sha` (one recursive tree call). */
export async function listTree(cfg: GhConfig, sha: string): Promise<{ paths: string[]; truncated: boolean }> {
  const r = await gh<{ tree?: { path?: unknown; type?: unknown }[]; truncated?: unknown }>(cfg, "GET", `/git/trees/${sha}?recursive=1`);
  const paths = (r.tree ?? []).filter((e) => e.type === "blob" && typeof e.path === "string").map((e) => e.path as string);
  return { paths: paths.sort(), truncated: r.truncated === true };
}

export const MAX_READ_BYTES = 200 * 1024;

/**
 * The path exists at that commit but is not a regular file: a folder (the Contents API answers an array), a submodule or a
 * symlink. Review F-03: this is "exists", never "does not exist", or a create of `src/score` would replace the whole folder.
 */
export class NotAFileError extends Error {}

/** A text file at `sha`, or null when nothing exists at the path. Throws NotAFileError for a folder, submodule or symlink,
 *  and GitHubError for files over 200 KB or that aren't UTF-8 text. */
export async function readFileAt(cfg: GhConfig, path: string, sha: string): Promise<string | null> {
  let r: unknown;
  try {
    r = await gh<unknown>(cfg, "GET", `/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${sha}`);
  } catch (e) {
    if (e instanceof GitHubError && e.status === 404) return null;
    throw e;
  }
  if (Array.isArray(r)) throw new NotAFileError("path is a folder");
  if (typeof r !== "object" || r === null) throw new GitHubError(502, "unexpected contents shape");
  const f = r as { type?: unknown; encoding?: unknown; content?: unknown; size?: unknown };
  if (f.type !== "file") throw new NotAFileError("path is not a regular file");
  if (typeof f.size === "number" && f.size > MAX_READ_BYTES) throw new GitHubError(413, "file too large");
  if (f.encoding !== "base64" || typeof f.content !== "string") throw new GitHubError(415, "unsupported encoding");
  const bytes = Buffer.from(f.content, "base64");
  if (bytes.length > MAX_READ_BYTES) throw new GitHubError(413, "file too large");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);   // throws on binary / non-UTF-8
  if (text.includes("\0")) throw new GitHubError(415, "binary file");
  return text;
}

/**
 * Paths changed between two commits (GET /compare/{base}...{head}). Returns null when GitHub can't give a full
 * answer (diverged history, or the 300-file cap), which the caller treats as stale (fail safe).
 */
export async function changedPaths(cfg: GhConfig, base: string, head: string): Promise<string[] | null> {
  const r = await gh<{ status?: unknown; files?: { filename?: unknown; previous_filename?: unknown }[] }>(cfg, "GET", `/compare/${base}...${head}`);
  if (r.status !== "ahead" && r.status !== "identical") return null;
  const files = r.files ?? [];
  if (files.length >= 300) return null;
  const out: string[] = [];
  for (const f of files) {
    if (typeof f.filename === "string") out.push(f.filename);
    if (typeof f.previous_filename === "string") out.push(f.previous_filename);
  }
  return out;
}

/**
 * Review F-02: commits on main since `sinceIso` (GET /commits?sha=main&since=…). Every push to main is a production deploy
 * (15 credits, D-004), including plain git pushes the console's ledger never sees. Counting commits rather than pushes, and
 * docs-only commits that skip the build, over-counts: the safe error. 100 or more simply means "far too many".
 * Throws on any failure; the caller treats that as an unknown estimate (refuse).
 */
export async function countMainCommitsSince(cfg: GhConfig, sinceIso: string): Promise<number> {
  const list = await gh<unknown>(cfg, "GET", `/commits?sha=main&since=${encodeURIComponent(sinceIso)}&per_page=100`);
  if (!Array.isArray(list)) throw new GitHubError(502, "unexpected commits shape");
  return list.length;
}

/**
 * After an ambiguous failure (timeout, 5xx on the ref update), the commit may have landed anyway. Look at main's
 * latest commits for our `Proposal: <id>` line (console rules §2.1) before calling the proposal `failed`.
 */
export async function findCommitForProposal(cfg: GhConfig, proposalId: string): Promise<string | null> {
  const list = await gh<{ sha?: unknown; commit?: { message?: unknown } }[]>(cfg, "GET", "/commits?sha=main&per_page=30");
  const marker = `\nProposal: ${proposalId}\n`;
  for (const c of Array.isArray(list) ? list : []) {
    if (typeof c.sha === "string" && SHA.test(c.sha) && typeof c.commit?.message === "string" && `${c.commit.message}\n`.includes(marker)) return c.sha;
  }
  return null;
}

// ─── The atomic commit (approve only, GITHUB_TOKEN) ─────────────────────────

export type CommitFile = { path: string; action: "create" | "update"; content: string } | { path: string; action: "delete" };

export interface CommitInput {
  readonly id: string;
  readonly agentName: string;
  readonly summary: string;
  readonly baseSha: string;
  readonly files: readonly CommitFile[];
}

/** One line, printable, bounded: the summary is model text and goes into a commit message. */
export function commitMessage(p: CommitInput): string {
  const summary = p.summary.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\[skip[^\]]*\]/gi, "").trim().slice(0, 120) || "proposed change";
  return `agent(${p.agentName}): ${summary}\n\nProposal: ${p.id}\nApproved-via: Beach Day Agent Console`;
}

/** A proposed path collides with the base tree's shape (a folder, a submodule, or a file used as a folder). Nothing was written. */
export class PathConflictError extends Error {}

/**
 * Defence in depth beside the allow-list (Juno's review): a tree entry whose path is an existing directory (or submodule)
 * in main would replace that whole folder, and a path under an existing file would turn the file into a folder. Both are
 * refused before any write. A truncated tree listing can't be checked, so it is refused too (fail closed).
 */
export async function assertNoPathConflicts(cfg: GhConfig, baseTree: string, paths: readonly string[]): Promise<void> {
  const r = await gh<{ tree?: { path?: unknown; type?: unknown }[]; truncated?: unknown }>(cfg, "GET", `/git/trees/${baseTree}?recursive=1`);
  if (r.truncated === true) throw new PathConflictError("base tree listing truncated");
  const type = new Map<string, string>();
  for (const e of r.tree ?? []) if (typeof e.path === "string" && typeof e.type === "string") type.set(e.path, e.type);
  for (const path of paths) {
    const own = type.get(path);
    if (own !== undefined && own !== "blob") throw new PathConflictError("path is an existing directory or submodule");
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) {
      const parent = type.get(parts.slice(0, i).join("/"));
      if (parent !== undefined && parent !== "tree") throw new PathConflictError("a parent of the path is a file or submodule");
    }
  }
}

/**
 * ONE commit on main with the Git Data API, fast-forward only (D-003):
 * ref → commit → tree (base_tree) → commit (parents: [head]) → PATCH ref { force: false }.
 * Staleness: if main moved past baseSha and touched a proposed path → StaleError, nothing written.
 * A non-fast-forward PATCH (someone pushed in between) is re-checked once from the top, never forced.
 * Requests are serial with a gap between writes (GitHub secondary rate limits).
 */
export async function commitProposal(cfg: GhConfig, p: CommitInput): Promise<{ commitSha: string; parent: string }> {
  const gap = deps().githubWriteGapMs;
  for (let attempt = 0; attempt < 2; attempt++) {
    const head = await mainHead(cfg);
    if (head !== p.baseSha) {
      const touched = await changedPaths(cfg, p.baseSha, head);
      if (touched === null) throw new StaleError("history not comparable");
      const set = new Set(touched);
      if (p.files.some((f) => set.has(f.path))) throw new StaleError("a proposed path changed on main");
    }
    const commit = await gh<{ tree?: { sha?: unknown } }>(cfg, "GET", `/git/commits/${head}`);
    const baseTree = commit.tree?.sha;
    if (typeof baseTree !== "string") throw new GitHubError(502, "unexpected commit shape");
    await assertNoPathConflicts(cfg, baseTree, p.files.map((f) => f.path));
    const tree = await gh<{ sha: string }>(cfg, "POST", "/git/trees", {
      base_tree: baseTree,
      tree: p.files.map((f) => f.action === "delete"
        ? { path: f.path, mode: "100644", type: "blob", sha: null }      // null sha deletes the file
        : { path: f.path, mode: "100644", type: "blob", content: f.content }),
    });
    await sleep(gap);
    const created = await gh<{ sha: string }>(cfg, "POST", "/git/commits", {
      message: commitMessage(p), tree: tree.sha, parents: [head],
    });
    await sleep(gap);
    try {
      await gh(cfg, "PATCH", "/git/refs/heads/main", { sha: created.sha, force: false });   // fast-forward only
      return { commitSha: created.sha, parent: head };
    } catch (e) {
      if (!(e instanceof GitHubError) || e.status !== 422 || attempt === 1) throw e;
      await sleep(gap);
    }
  }
  throw new StaleError("main kept moving");
}
