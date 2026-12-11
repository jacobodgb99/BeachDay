// In-memory GitHub Git Data API: refs, commits, trees with base_tree, fast-forward-only ref updates (422 otherwise).
import { createServer } from "node:http";
import { createHash } from "node:crypto";

export function startMockGitHub() {
  const sha = (s: string) => createHash("sha1").update(s).digest("hex");
  const trees = new Map<string, Record<string, string>>();       // tree sha → {path: content}
  const commits = new Map<string, { tree: string; parents: string[]; message: string }>();
  const t0 = sha("tree0"); trees.set(t0, { "README.md": "# BeachDay\n", "src/ui/strings.ts": "old\n" });
  const c0 = sha("c0"); commits.set(c0, { tree: t0, parents: [], message: "init" });
  const state = { main: c0, inFlight: 0, maxInFlight: 0, log: [] as string[] };
  const isAncestor = (anc: string, of: string): boolean => of === anc || (commits.get(of)?.parents ?? []).some(p => isAncestor(anc, p));

  const server = createServer(async (req, res) => {
    state.inFlight++; state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
    let b = ""; for await (const c of req) b += c;
    const body = b ? JSON.parse(b) : {};
    const path = req.url!.replace(/^\/repos\/o\/r/, "");
    state.log.push(`${req.method} ${path}`);
    const send = (code: number, json: unknown) => { state.inFlight--; res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(json)); };
    if (req.headers.authorization !== "Bearer test-pat") return send(401, { message: "Bad credentials" });
    if (req.method === "GET" && path === "/git/ref/heads/main") return send(200, { ref: "refs/heads/main", object: { sha: state.main, type: "commit" } });
    if (req.method === "GET" && path.startsWith("/git/commits/")) { const c = commits.get(path.split("/").pop()!); return c ? send(200, { sha: path.split("/").pop(), tree: { sha: c.tree } }) : send(404, {}); }
    if (req.method === "POST" && path === "/git/trees") {
      const files = { ...(trees.get(body.base_tree) ?? {}) };
      for (const e of body.tree) if (e.sha === null) delete files[e.path]; else files[e.path] = e.content;
      const s = sha(JSON.stringify(files)); trees.set(s, files); return send(201, { sha: s });
    }
    if (req.method === "POST" && path === "/git/commits") { const s = sha(JSON.stringify(body) + Math.random()); commits.set(s, body); return send(201, { sha: s }); }
    if (req.method === "PATCH" && path === "/git/refs/heads/main") {
      if (!body.force && !isAncestor(state.main, body.sha)) return send(422, { message: "Update is not a fast forward" });
      state.main = body.sha; return send(200, { object: { sha: body.sha } });
    }
    send(404, { message: "Not Found" });
  }).listen(0);
  const files = (commit = state.main) => trees.get(commits.get(commit)!.tree)!;
  // Simulate a human pushing to main (for staleness tests).
  const push = (changes: Record<string, string>) => {
    const t = { ...files(), ...changes }; const ts = sha(JSON.stringify(t) + Math.random()); trees.set(ts, t);
    const cs = sha(ts); commits.set(cs, { tree: ts, parents: [state.main], message: "human" }); state.main = cs; return cs;
  };
  return { url: () => `http://127.0.0.1:${(server.address() as any).port}`, server, state, files, commits, push, c0 };
}
