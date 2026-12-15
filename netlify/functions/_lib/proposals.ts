// Proposal records in Blobs (`console-proposals`, key = id), the diff-hash binding (console rules §1.3),
// the red flags (console rules §3, shown not blocking) and the re-validation hook into Ward's allow-list.
import { createHash, timingSafeEqual } from "node:crypto";
import type { Proposal, ProposalFile, ProposedFile, RedFlag, RedFlagKind } from "../../../src/types/console.ts";
import { validateProposalFiles } from "./allowlist.ts";

/** What Blobs holds: the public Proposal plus who it belongs to and the agent's name for the commit message. */
export interface StoredProposal extends Proposal {
  readonly createdFor: string;        // verified `sub` of the lead who ran the job
  readonly agentName: string;         // frontmatter name, for `agent(<name>): …`
}

export const PROPOSAL_ID = /^p_[0-9a-f]{32}$/;
export const newProposalId = () => `p_${crypto.randomUUID().replace(/-/g, "")}`;

/** Strips the internal fields before a proposal leaves the server. */
export function publicProposal(p: StoredProposal): Proposal {
  return {
    id: p.id, jobId: p.jobId, agentId: p.agentId, summary: p.summary, baseSha: p.baseSha, files: p.files,
    diffHash: p.diffHash, redFlags: p.redFlags, status: p.status, createdAt: p.createdAt,
    commitSha: p.commitSha, commitUrl: p.commitUrl,
  };
}

const sha256hex = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

/**
 * diffHash = SHA-256(JSON ["beachday-proposal-v1", id, baseSha, [[path, action, sha256(content) | null] …sorted by path]])
 * (console rules §1.3; same recipe as Ward's examples/01-approve-gate). oldContent is not part of it: it is what main
 * had at baseSha, which the staleness check covers.
 */
export function diffHash(p: { id: string; baseSha: string; files: readonly ProposalFile[] }): string {
  const files = [...p.files]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((f) => [f.path, f.action, f.action === "delete" ? null : sha256hex(f.content)]);
  return sha256hex(JSON.stringify(["beachday-proposal-v1", p.id, p.baseSha, files]));
}

/** #10: the submitted hash equals the recomputed one (constant time). Never reads a stored hash back. */
export function diffHashMatches(p: StoredProposal, submitted: unknown): boolean {
  const expected = diffHash(p);
  return typeof submitted === "string" && /^[0-9a-f]{64}$/.test(submitted) &&
    timingSafeEqual(Buffer.from(submitted, "utf8"), Buffer.from(expected, "utf8"));
}

/** The files as the allow-list sees them (old content plays no part). */
export function proposedFiles(files: readonly ProposalFile[]): ProposedFile[] {
  return files.map((f) => (f.action === "delete" ? { path: f.path, action: "delete" } : { path: f.path, action: f.action, content: f.content }));
}

/** #11 and proposal time: Ward's allow-list, path rules, sizes and content scan (`_lib/allowlist.ts`). */
export function revalidate(files: readonly ProposalFile[]): { ok: boolean; violations: readonly string[] } {
  const r = validateProposalFiles(proposedFiles(files));
  return { ok: r.ok, violations: r.violations.map(String) };
}

// ─── Red flags (shown, not blocking; console rules §3) ──────────────────────

const ALLOWED_HOSTS = /^(?:[a-z0-9-]+\.)*(open-meteo\.com|weather\.gov|noaa\.gov)$/i;
const RULES: readonly [RedFlagKind, RegExp][] = [
  ["storage", /\b(localStorage|sessionStorage|indexedDB|document\.cookie|cookieStore)\b/],
  ["supabase", /supabase/i],
  ["navigation", /\b(location\s*(\.\s*(href|assign|replace)\s*[=(]|\s*=)|window\.open\s*\(|sendBeacon\s*\(|history\.(push|replace)State\s*\()/],
  ["dynamic_code", /\beval\s*\(|\bnew\s+Function\s*\(|\bFunction\s*\(\s*["'`]|setTimeout\s*\(\s*["'`]|setInterval\s*\(\s*["'`]/],
  ["new_script", /<script\b|<iframe\b|new\s+(Shared)?Worker\s*\(|serviceWorker\.register\s*\(|importScripts\s*\(|\bimport\s*\(\s*["'`]https?:/i],
];

export function redFlags(files: readonly ProposedFile[]): RedFlag[] {
  const out: RedFlag[] = [];
  for (const f of files) {
    if (f.action === "delete") continue;
    for (const [kind, re] of RULES) if (re.test(f.content)) out.push({ path: f.path, kind });
    for (const m of f.content.matchAll(/\bhttps?:\/\/([a-z0-9.-]+)/gi)) {
      if (!ALLOWED_HOSTS.test(m[1]!)) { out.push({ path: f.path, kind: "external_host" }); break; }
    }
  }
  return out;
}
