// Proposal records in Blobs (`console-proposals`, key = id), the diff-hash binding (console rules §1.3),
// the red flags (console rules §3, shown not blocking) and the re-validation hook into Ward's allow-list.
import { createHash, timingSafeEqual } from "node:crypto";
import type { Proposal, ProposalFile, RedFlag } from "../../../src/types/console.ts";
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

/**
 * Proposal time and Approve #11: Ward's allow-list, path rules, sizes and content scan (`_lib/allowlist.ts`),
 * on the files exactly as stored (path, action, content, oldContent). oldContent lets `new_script` and
 * `external_host` flag only what the change adds. Violations are {path, code}; red flags are shown, never blocking.
 */
export function revalidate(files: readonly ProposalFile[]): { ok: boolean; violations: readonly string[]; redFlags: readonly RedFlag[] } {
  const r = validateProposalFiles(files);
  return { ok: r.ok, violations: r.violations.map((v) => (v.path ? `${v.code}: ${v.path}` : v.code)), redFlags: r.redFlags };
}
