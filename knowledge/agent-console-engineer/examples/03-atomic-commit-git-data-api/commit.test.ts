// Run: node --test commit.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { commitProposal, assertProduction, StaleError } from "./commit.ts";
import { startMockGitHub } from "./mock-github.ts";

const proposal = (baseSha: string) => ({
  baseSha, agent: "frontend-engineer", summary: "Clearer safety line", id: "prop_42",
  files: [
    { path: "src/ui/strings.ts", action: "update" as const, content: "Swim near a lifeguard and obey beach flags.\n" },
    { path: "src/ui/new.ts", action: "create" as const, content: "export {};\n" },
    { path: "README.md", action: "delete" as const },
  ],
});

test("three file changes become ONE fast-forward commit, made serially", async () => {
  const gh = startMockGitHub();
  const cfg = { owner: "o", repo: "r", token: "test-pat", api: gh.url(), writeGapMs: 5 };
  const r = await commitProposal(cfg, proposal(gh.c0), async () => []);
  gh.server.close();
  assert.equal(gh.state.main, r.commitSha);
  assert.deepEqual(gh.commits.get(r.commitSha)!.parents, [gh.c0]);
  assert.deepEqual(gh.files(), { "src/ui/strings.ts": "Swim near a lifeguard and obey beach flags.\n", "src/ui/new.ts": "export {};\n" });
  assert.match(gh.commits.get(r.commitSha)!.message, /^agent\(frontend-engineer\): Clearer safety line\n\nProposal: prop_42/);
  assert.equal(gh.state.maxInFlight, 1, "requests are serial");
  console.log(gh.state.log.join(" → "));
});

test("main moved but touched other files → commit on top of the new head", async () => {
  const gh = startMockGitHub();
  const human = gh.push({ "docs/notes.md": "hi\n" });
  const r = await commitProposal({ owner: "o", repo: "r", token: "test-pat", api: gh.url(), writeGapMs: 1 }, proposal(gh.c0), async () => ["docs/notes.md"]);
  gh.server.close();
  assert.deepEqual(r.parent, human);
  assert.equal(gh.files()["docs/notes.md"], "hi\n");
});

test("main moved and touched the same file → StaleError, nothing written", async () => {
  const gh = startMockGitHub();
  const human = gh.push({ "src/ui/strings.ts": "human edit\n" });
  await assert.rejects(commitProposal({ owner: "o", repo: "r", token: "test-pat", api: gh.url(), writeGapMs: 1 }, proposal(gh.c0), async () => ["src/ui/strings.ts"]), StaleError);
  gh.server.close();
  assert.equal(gh.state.main, human);
});

test("approve outside production is refused (D-003)", () => {
  assert.throws(() => assertProduction({ deploy: { context: "deploy-preview" } }), /refused/);
  assert.doesNotThrow(() => assertProduction({ deploy: { context: "production" } }));
});
