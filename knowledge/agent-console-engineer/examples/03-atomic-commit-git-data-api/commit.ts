// Commit an approved proposal to main as ONE commit with the Git Data API (fast-forward only).
// Docs: https://docs.github.com/en/rest/git/refs · /git/trees · /git/commits
//       https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api (serial writes, ~1 s apart)
export type FileChange = { path: string; action: "create" | "update" | "delete"; content?: string };
export type Gh = { owner: string; repo: string; token: string; api?: string; fetchFn?: typeof fetch; writeGapMs?: number };

export class StaleError extends Error {}

async function gh(cfg: Gh, method: string, path: string, body?: unknown) {
  const res = await (cfg.fetchFn ?? fetch)(`${cfg.api ?? "https://api.github.com"}/repos/${cfg.owner}/${cfg.repo}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${cfg.token}`, accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28", "user-agent": "beach-day-agent-console",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(`${method} ${path} → ${res.status} ${json.message ?? ""}`), { status: res.status });
  return json;
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/**
 * baseSha: the commit the agent read when it made the proposal.
 * changedSince(base, head): paths changed between two commits (GET /compare/{base}...{head} in production).
 */
export async function commitProposal(cfg: Gh, p: { baseSha: string; agent: string; summary: string; id: string; files: FileChange[] },
  changedSince: (base: string, head: string) => Promise<string[]>) {
  const gap = cfg.writeGapMs ?? 1000;
  for (let attempt = 0; attempt < 2; attempt++) {
    const head = (await gh(cfg, "GET", "/git/ref/heads/main")).object.sha as string;
    if (head !== p.baseSha) {
      const touched = new Set(await changedSince(p.baseSha, head));
      const clash = p.files.filter(f => touched.has(f.path)).map(f => f.path);
      if (clash.length) throw new StaleError(`main changed ${clash.join(", ")} since the proposal; ask the agent to redo it`);
    }
    const baseTree = (await gh(cfg, "GET", `/git/commits/${head}`)).tree.sha as string;
    const tree = await gh(cfg, "POST", "/git/trees", {
      base_tree: baseTree,
      tree: p.files.map(f => f.action === "delete"
        ? { path: f.path, mode: "100644", type: "blob", sha: null }           // null sha deletes the file
        : { path: f.path, mode: "100644", type: "blob", content: f.content }),
    });
    await sleep(gap);
    const commit = await gh(cfg, "POST", "/git/commits", {
      message: `agent(${p.agent}): ${p.summary}\n\nProposal: ${p.id}\nApproved-via: Beach Day Agent Console`,
      tree: tree.sha, parents: [head],
    });
    await sleep(gap);
    try {
      await gh(cfg, "PATCH", "/git/refs/heads/main", { sha: commit.sha, force: false });   // fast-forward only
      return { commitSha: commit.sha as string, parent: head };
    } catch (e: any) {
      if (e.status !== 422 || attempt === 1) throw e;                     // someone pushed in between: re-check once
    }
  }
  throw new StaleError("main kept moving");
}

/** The approve Function refuses outside production (D-003): Deploy Previews see the same env vars on Free. */
export function assertProduction(context: { deploy?: { context?: string } }) {
  if (context.deploy?.context !== "production") throw new Error(`approve refused in deploy context "${context.deploy?.context}"`);
}
