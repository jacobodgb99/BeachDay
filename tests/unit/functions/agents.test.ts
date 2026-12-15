// GET /api/agents, the frontmatter parser, the model map, and static rules about the Function sources.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import agents from "../../../netlify/functions/agents.mts";
import { modelFor, parseFrontmatter, personaName, personalitySection } from "../../../netlify/functions/_lib/agents.ts";
import { body, ctx, leadToken, request, rig, startBlobs, stopBlobs, type Rig } from "./harness.ts";

let r: Rig;
beforeAll(startBlobs);
afterAll(stopBlobs);
afterEach(async () => { await r?.close(); });

describe("GET /api/agents", () => {
  it("lists every agent of the commit with persona, model ID, skills and knowledge files; no system prompt", async () => {
    r = await rig();
    const res = await agents(request("/api/agents", { token: await leadToken(r) }), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const list = await body(res);
    const files = readdirSync(".claude/agents").filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)).sort();
    expect(list.map((a: { id: string }) => a.id)).toEqual(files);
    const otto = list.find((a: { id: string }) => a.id === "agent-console-engineer");
    expect(otto).toMatchObject({ name: "agent-console-engineer", persona: "Otto", model: "opus", modelId: "claude-opus-5-5", effort: "high" });
    expect(otto.skills).toContain("claude-api");
    expect(otto.knowledge.map((k: { path: string }) => k.path)).toContain("knowledge/agent-console-engineer/docs/claude-models.md");
    expect(otto.personality).toMatch(/^I'm Otto/);
    for (const a of list) {
      expect(["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"]).toContain(a.modelId);
      expect(a.persona, a.id).toMatch(/^[A-Z][a-z]+$/);
      expect(Object.keys(a).sort()).toEqual(["description", "effort", "id", "knowledge", "model", "modelId", "name", "persona", "personality", "skills"]);
    }
  });
});

describe("frontmatter parser (strict YAML subset, no eval)", () => {
  it("parses quoted scalars, block lists and flow lists", () => {
    const p = parseFrontmatter('---\nname: a-b\ndescription: "Says \\"hi\\": yes"\nmodel: sonnet\nskills:\n  - x\n  - y\ntools: [Read, Grep]\n---\n## Personality\nI\'m **Ann**, careful.\n\n## Role\nStuff\n');
    expect(p?.data).toEqual({ name: "a-b", description: 'Says "hi": yes', model: "sonnet", skills: ["x", "y"], tools: ["Read", "Grep"] });
    expect(personalitySection(p!.body)).toBe("I'm **Ann**, careful.");
    expect(personaName(personalitySection(p!.body))).toBe("Ann");
  });
  it("rejects what isn't our subset: no fence, anchors, tags, block scalars, duplicate keys, stray list items", () => {
    for (const bad of ["name: x\n", "---\nname: &a x\n---\n", "---\nname: !!js/function x\n---\n", "---\ndescription: |\n  x\n---\n",
      "---\nname: a\nname: b\n---\n", "---\n  - x\n---\n", "---\nname: x\n", '---\nname: "open\n---\n']) {
      expect(parseFrontmatter(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe("model map (one place)", () => {
  it("aliases → API IDs; allow-listed full IDs pass; anything else falls back to opus", () => {
    expect(modelFor("opus")).toBe("claude-opus-5-5");
    expect(modelFor("inherit")).toBe("claude-opus-5-5");
    expect(modelFor(undefined)).toBe("claude-opus-5-5");
    expect(modelFor("sonnet")).toBe("claude-sonnet-5-5");
    expect(modelFor("haiku")).toBe("claude-haiku-5-5");
    expect(modelFor("fable")).toBe("claude-fable-5-2");
    expect(modelFor("claude-sonnet-5-5")).toBe("claude-sonnet-5-5");
    expect(modelFor("claude-opus-5-5-20260101")).toBe("claude-opus-5-5");
    expect(modelFor("gpt-5")).toBe("claude-opus-5-5");
  });
});

describe("static rules for netlify/functions", () => {
  const dir = "netlify/functions";
  const sources = [...readdirSync(dir).filter((f) => /\.m?ts$/.test(f)).map((f) => join(dir, f)),
    ...readdirSync(join(dir, "_lib")).filter((f) => f.endsWith(".ts")).map((f) => join(dir, "_lib", f))];
  const read = (f: string) => readFileSync(f, "utf8");

  it("SEC-04: GITHUB_TOKEN is read only in proposals.mts, GITHUB_READ_TOKEN only in agent-run-background.mts", () => {
    const writeToken = sources.filter((f) => /\bGITHUB_TOKEN\b/.test(read(f).replace(/^\s*\/\/.*$/gm, "")));
    const readToken = sources.filter((f) => /\bGITHUB_READ_TOKEN\b/.test(read(f).replace(/^\s*\/\/.*$/gm, "")));
    expect(writeToken).toEqual([join(dir, "proposals.mts")]);
    expect(readToken).toEqual([join(dir, "agent-run-background.mts")]);
  });

  it("console rules §5: Functions import only types from src/**", () => {
    for (const f of sources) {
      for (const m of read(f).matchAll(/^\s*(import|export)\s+([^;]*?)\s+from\s+["']([^"']+)["']/gm)) {
        if (!m[3]!.includes("/src/")) continue;
        expect(m[2]!.startsWith("type "), `${f}: ${m[0]}`).toBe(true);
      }
      expect(read(f)).not.toMatch(/import\s*\(\s*["'][^"']*\/src\//);
    }
  });

  it("route files export only default and config (Netlify reads nothing else)", () => {
    for (const f of sources.filter((x) => x.endsWith(".mts"))) {
      const named = [...read(f).matchAll(/^export\s+(?:const|function|async function|class|let)\s+(\w+)/gm)].map((m) => m[1]);
      expect(named, f).toEqual(["config"]);
    }
  });

  it("no forced tool_choice and no thinking budgets anywhere (400 on Opus/Sonnet 5.5)", () => {
    for (const f of sources) {
      expect(read(f), f).not.toMatch(/tool_choice|budget_tokens|type:\s*["']disabled["']/);
    }
  });
});
