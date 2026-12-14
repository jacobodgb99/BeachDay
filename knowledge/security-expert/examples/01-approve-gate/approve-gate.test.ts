// Run: node --test approve-gate.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { approveGate, diffHash, lastSignInAt, REAUTH_WINDOW_S, type ApproveInput, type AuthServerResult } from "./approve-gate.ts";

const NOW = 1_800_000_000;
const SUB = "3f1c2b6e-8a4d-4e2f-9b1a-0c5d7e9f1a2b", SID = "7a9b1c3d-5e7f-4a1b-8c2d-4e6f8a0b2c4d";
const proposal = () => ({ id: "p-20261214-01", baseSha: "a".repeat(40), status: "pending",
  files: [{ path: "src/score/score.ts", action: "update" as const, content: "export const x = 1;\n" },
          { path: "docs/old.md", action: "delete" as const }] });

function input(over: Partial<ApproveInput> = {}, calls = { n: 0 }): ApproveInput {
  const p = over.proposal ?? proposal();
  return {
    deployContext: "production", env: { CONSOLE_COMMITS_ENABLED: "true" }, headers: new Headers(),
    claims: { sub: SUB, session_id: SID, aal: "aal1", exp: NOW + 900, amr: [{ method: "password", timestamp: NOW - 60 }] },
    requireAal2: false,
    getUser: async (): Promise<AuthServerResult> => { calls.n++; return { status: 200, body: { id: SUB } }; },
    creditsLeft: 120, proposal: p, submittedDiffHash: diffHash(p), now: NOW, ...over,
  };
}
const code = (r: Awaited<ReturnType<typeof approveGate>>) => (r.ok ? "ok" : `${r.status} ${r.code}`);

test("happy path: production, switch on, fresh sign-in, session alive, budget, pending, same diff → ok, audit has no token", async () => {
  const calls = { n: 0 };
  const r = await approveGate(input({}, calls));
  assert.equal(code(r), "ok"); assert.equal(calls.n, 1);
  assert.ok(r.ok && !JSON.stringify(r.audit).includes("eyJ"));
});

test("cheap refusals happen before any network call", async () => {
  const cases: [Partial<ApproveInput>, string][] = [
    [{ headers: new Headers({ "x-job-mac": "abc" }) }, "403 job_mac_not_accepted"],
    [{ deployContext: "deploy-preview" }, "403 not_production"], [{ deployContext: "branch-deploy" }, "403 not_production"],
    [{ deployContext: undefined }, "403 not_production"],
    [{ env: {} }, "403 commits_disabled"], [{ env: { CONSOLE_COMMITS_ENABLED: "TRUE" } }, "403 commits_disabled"],
    [{ env: { CONSOLE_COMMITS_ENABLED: "1" } }, "403 commits_disabled"],
  ];
  for (const [over, want] of cases) {
    const calls = { n: 0 };
    assert.equal(code(await approveGate(input(over, calls))), want); assert.equal(calls.n, 0, want);
  }
});

test("session_id must be a real UUID (the Auth server skips the session check without one)", async () => {
  for (const session_id of [undefined, "", "not-a-uuid", "00000000-0000-0000-0000-000000000000"]) {
    const i = input(); i.claims = { ...i.claims, session_id };
    assert.equal(code(await approveGate(i)), "401 invalid_token", String(session_id));
  }
});

test("re-auth: only a real sign-in within 600 s counts; refresh, recovery and OTP entries don't", async () => {
  const withAmr = (amr: unknown) => { const i = input(); i.claims = { ...i.claims, amr }; return i; };
  assert.equal(code(await approveGate(withAmr([{ method: "password", timestamp: NOW - REAUTH_WINDOW_S }]))), "ok");
  assert.equal(code(await approveGate(withAmr([{ method: "oauth", timestamp: NOW - 10 }]))), "ok");
  const stale = [
    [{ method: "password", timestamp: NOW - REAUTH_WINDOW_S - 1 }],
    [{ method: "token_refresh", timestamp: NOW - 5 }, { method: "password", timestamp: NOW - 3600 }],
    [{ method: "recovery", timestamp: NOW - 5 }, { method: "password", timestamp: NOW - 3600 }],
    [{ method: "otp", timestamp: NOW - 5 }], [{ method: "magiclink", timestamp: NOW - 5 }], [{ method: "email/signup", timestamp: NOW - 5 }],
    ["password"], [], undefined, "password", [{ method: "password", timestamp: String(NOW) }],
    [{ method: "password", timestamp: NOW + 3600 }],          // from the future (beyond 30 s skew)
  ];
  for (const amr of stale) {
    const calls = { n: 0 }; const i = withAmr(amr); i.getUser = async () => { calls.n++; return { status: 200, body: { id: SUB } }; };
    assert.equal(code(await approveGate(i)), "401 reauth_required", JSON.stringify(amr)); assert.equal(calls.n, 0);
  }
  assert.equal(lastSignInAt([{ method: "password", timestamp: 5 }, { method: "totp", timestamp: 9 }, { method: "token_refresh", timestamp: 99 }]), 9);
});

test("MFA (lead's option): aal2 required; a fresh TOTP step-up counts as re-auth", async () => {
  assert.equal(code(await approveGate(input({ requireAal2: true }))), "401 mfa_required");
  const i = input({ requireAal2: true });
  i.claims = { ...i.claims, aal: "aal2", amr: [{ method: "totp", timestamp: NOW - 30 }, { method: "oauth", timestamp: NOW - 7200 }] };
  assert.equal(code(await approveGate(i)), "ok");
});

test("Auth server: signed-out session, deleted or banned user → 401; rate limit, 5xx or network → 503; other user → 401", async () => {
  const withUser = (r: AuthServerResult | Error) => input({ getUser: async () => { if (r instanceof Error) throw r; return r; } });
  assert.equal(code(await approveGate(withUser({ status: 403, body: { error_code: "session_not_found" } }))), "401 invalid_token");
  assert.equal(code(await approveGate(withUser({ status: 403, body: { error_code: "user_not_found" } }))), "401 invalid_token");
  assert.equal(code(await approveGate(withUser({ status: 403, body: { error_code: "user_banned" } }))), "401 invalid_token");
  assert.equal(code(await approveGate(withUser({ status: 401 }))), "401 invalid_token");
  assert.equal(code(await approveGate(withUser({ status: 429 }))), "503 auth_unavailable");
  assert.equal(code(await approveGate(withUser({ status: 502 }))), "503 auth_unavailable");
  assert.equal(code(await approveGate(withUser({ networkError: true }))), "503 auth_unavailable");
  assert.equal(code(await approveGate(withUser(new Error("ECONNRESET")))), "503 auth_unavailable");
  assert.equal(code(await approveGate(withUser({ status: 200, body: { id: "ffffffff-8a4d-4e2f-9b1a-0c5d7e9f1a2b" } }))), "401 invalid_token");
  assert.equal(code(await approveGate(withUser({ status: 200, body: "<html>" }))), "401 invalid_token");
});

test("credit budget (D-004): below 30 or unknown → refused", async () => {
  assert.equal(code(await approveGate(input({ creditsLeft: 29 }))), "409 credit_budget_low");
  assert.equal(code(await approveGate(input({ creditsLeft: null }))), "409 credit_budget_low");
  assert.equal(code(await approveGate(input({ creditsLeft: Number.NaN }))), "409 credit_budget_low");
  assert.equal(code(await approveGate(input({ creditsLeft: 30 }))), "ok");
});

test("only a pending proposal", async () => {
  for (const status of ["approving", "approved", "committed", "rejected", "stale", "failed"]) {
    const p = { ...proposal(), status };
    assert.equal(code(await approveGate(input({ proposal: p, submittedDiffHash: diffHash(p) }))), "409 not_pending", status);
  }
});

test("diff-hash binding: any change after review → 409; the hash ignores file order only", async () => {
  const seen = proposal(), reviewed = diffHash(seen);
  const tampered = [
    { ...seen, files: [{ ...seen.files[0]!, content: "export const x = 2;\n" }, seen.files[1]!] },
    { ...seen, files: [seen.files[0]!] },
    { ...seen, files: [...seen.files, { path: "src/ui/a.ts", action: "create" as const, content: "" }] },
    { ...seen, baseSha: "b".repeat(40) }, { ...seen, id: "p-other" },
    { ...seen, files: [seen.files[0]!, { path: "docs/old.md", action: "update" as const, content: "" }] },
  ];
  for (const p of tampered) assert.equal(code(await approveGate(input({ proposal: p, submittedDiffHash: reviewed }))), "409 proposal_changed");
  for (const h of [undefined, "", reviewed.toUpperCase(), reviewed.slice(1), 42])
    assert.equal(code(await approveGate(input({ submittedDiffHash: h }))), "409 proposal_changed", String(h));
  const reordered = { ...seen, files: [...seen.files].reverse() };
  assert.equal(diffHash(reordered), reviewed);
});

test("re-validation at approve: a proposal edited in Blobs to a denied path is refused even with a matching hash", async () => {
  const p = { ...proposal(), files: [{ path: "netlify/functions/approve.mts", action: "update" as const, content: "x" }] };
  assert.equal(code(await approveGate(input({ proposal: p, submittedDiffHash: diffHash(p) }))), "422 proposal_invalid");
  const q = { ...proposal(), files: [{ path: "src/ui/x.ts", action: "update" as const, content: "k='sb_secret_EXAMPLEnotreal1234'" }] };
  assert.equal(code(await approveGate(input({ proposal: q, submittedDiffHash: diffHash(q) }))), "422 proposal_invalid");
});
