// Review the change, Approve, Reject, Revise, and what happens after Approve (console-flows §7–9, visual console.md §6–7).
// The buttons sit after the diffs on purpose (the lead reads first); nothing is sticky (WCAG 2.4.11). Approve sends back the
// diffHash this screen was drawn from, is never retried by the page, and only the server decides (checks #1–#11).
// Every string from the proposal (summary, paths, file lines) is untrusted: text nodes only.
import type { ApproveResult, BudgetStatus, Proposal, ProposalFile, ProposalStatus, RedFlag, RejectResult } from "../../types/console.ts";
import { h, icon, nextId } from "../../ui/dom.ts";
import { externalLink } from "../../ui/links.ts";
import { createSheet, type Sheet } from "../../ui/sheet.ts";
import { failureKey, type Failure } from "../api.ts";
import { hasConsoleKey, plural, ta, tc } from "../copy.ts";
import { diffLines, isNoDeploy } from "../diff.ts";
import { backButton, banner, button, displayName, h1, isDisabled, setBusy, type Ctx, type View } from "../ui.ts";
import { openInstructionSheet } from "./job.ts";

const present = <T>(x: T | null): T[] => (x === null ? [] : [x]);
const OPEN_LIMIT = 200; // a diff with more rows starts closed
const LIVE_POLL_MS = 5_000;
const LIVE_GIVE_UP_MS = 10 * 60_000;
const STATUS_ICON: Record<ProposalStatus, string> = {
  pending: "circle", approving: "spinner", approved: "check-circle", committed: "check-circle", rejected: "x-circle", stale: "alert", failed: "alert-octagon",
};
const RELOAD_CODES = new Set(["proposal_changed", "not_pending", "commit_failed"]);
const REVISE_CODES = new Set(["proposal_invalid", "proposal_stale"]);

export const flagText = (kind: string): string => (hasConsoleKey(`flag.${kind}`) ? tc(`flag.${kind}`) : tc("proposal.flags.title"));
const flagLine = (f: RedFlag): string => tc("proposal.flag.line", { flag: flagText(f.kind), path: f.path });
/** Red-flag badges: a warning icon and the words (never colour alone), one line per flag, named again in the confirmation. */
const flagList = (flags: readonly RedFlag[]): HTMLUListElement =>
  h("ul", { class: "console-list console-flags", "data-testid": "red-flags" },
    ...flags.map((f) => h("li", { class: "console-flag", "data-flag": f.kind }, icon("alert", "icon--sm"), h("span", {}, flagLine(f)))));
const oldOf = (f: ProposalFile): string | null => (f.action === "create" ? null : f.oldContent);
const newOf = (f: ProposalFile): string | null => (f.action === "delete" ? null : f.content);

function fileSection(f: ProposalFile, index: number): { section: HTMLElement; details: HTMLDetailsElement; title: HTMLElement } {
  const d = diffLines(oldOf(f), newOf(f));
  const titleId = nextId(`file-${index}`);
  const title = h("h3", { class: "diff__path", id: titleId, tabindex: "-1" }, f.path);
  const head = h(
    "header",
    { class: "diff__head" },
    title,
    h("span", { class: "chip" }, icon("file", "icon--sm"), h("span", {}, tc(`file.action.${f.action}`))),
    h("span", { class: "diff__stat" }, tc("proposal.diff.stats", { added: d.added, removed: d.removed })),
  );
  const details = h("details", { class: "console-diff" }, h("summary", {}, tc("proposal.diff.region.a11y", { path: f.path })));
  if (d.rows.length <= OPEN_LIMIT) details.open = true;
  if (d.rows.length === 0) {
    details.append(h("p", { class: "diff-note" }, tc("proposal.diff.empty")));
  } else {
    const tbody = h("tbody", {});
    for (const row of d.rows) {
      if (row.kind === "skip") {
        tbody.append(h("tr", { class: "diff-line diff-line--hunk" }, h("td", { class: "diff-line__no" }), h("td", { class: "diff-line__mark" }), h("td", { class: "diff-line__code" }, tc("proposal.diff.skipped", { count: row.count }))));
        continue;
      }
      const mark =
        row.kind === "add" ? [h("span", { "aria-hidden": "true" }, "+"), h("span", { class: "sr-only" }, ` ${tc("proposal.diff.added.a11y")}`)]
        : row.kind === "remove" ? [h("span", { "aria-hidden": "true" }, "−"), h("span", { class: "sr-only" }, ` ${tc("proposal.diff.removed.a11y")}`)]
        : [];
      const cls = row.kind === "add" ? "diff-line diff-line--add" : row.kind === "remove" ? "diff-line diff-line--remove" : "diff-line";
      tbody.append(h("tr", { class: cls }, h("td", { class: "diff-line__no", "aria-hidden": "true" }, String(row.no)), h("td", { class: "diff-line__mark" }, ...mark), h("td", { class: "diff-line__code" }, row.text)));
    }
    // The region scrolls sideways on its own and is focusable, so a keyboard can scroll it; "Wrap long lines" is the other way
    // to read a long line (console-flows §7, WCAG 1.4.10). The table keeps its caption for screen readers.
    const region = h("div", { class: "console-diff__scroll", role: "region", tabindex: "0", "aria-label": tc("proposal.diff.region.a11y", { path: f.path }) },
      h("table", { class: "diff__table" }, h("caption", { class: "sr-only" }, tc("proposal.diff.region.a11y", { path: f.path })), tbody));
    details.append(region);
  }
  return { section: h("section", { class: "diff", "aria-labelledby": titleId, "data-testid": "proposal-file", "data-path": f.path, "data-action": f.action }, head, details), details, title };
}

interface State {
  proposal: Proposal;
  budget: BudgetStatus | null;
}

export function proposalView(ctx: Ctx, id: string): View {
  const heading = h1(tc("proposal.title"));
  const notice = h("div", { role: "status" });
  const body = h("div", { class: "stack" }, h("p", {}, tc("agents.loading")));
  const element = h("div", { class: "stack", "data-testid": "proposal-view" }, h("div", { class: "view-head" }, backButton(ctx)), heading, notice, body);
  let wrap = true; // "Wrap long lines": on by default, kept across reloads of this screen
  let state: State | null = null;
  let liveTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  const path = `/api/proposals/${encodeURIComponent(id)}`;

  async function load(note?: string): Promise<void> {
    const [p, b] = await Promise.all([ctx.api.get<Proposal>(path), ctx.api.get<BudgetStatus>("/api/budget")]);
    if (disposed) return;
    if (!p.ok) {
      if (ctx.takeOver(p.failure)) return;
      const reload = button(tc("proposal.reload"));
      reload.addEventListener("click", () => void load());
      body.replaceChildren(banner("warn", null, [tc(failureKey(p.failure))], { role: "alert", actions: p.failure.kind === "code" && p.failure.code === "not_found" ? [] : [reload] }));
      return;
    }
    state = { proposal: p.data, budget: b.ok ? b.data : null };
    render();
    notice.textContent = note ?? "";
  }

  function creditFacts(b: BudgetStatus | null): string[] {
    if (!b || b.estimateLeft === null) return [tc("proposal.credits.unknown")];
    const out = [tc("proposal.credits.line", { used: b.monthlyCredits - b.estimateLeft })];
    if (b.state === "confirm" || b.state === "refuse") out.push(tc("proposal.credits.low", { left: b.estimateLeft }));
    return out;
  }

  function render(): void {
    if (!state) return;
    const { proposal: p, budget } = state;
    const agentName = displayName(ctx.agent(p.agentId), p.agentId);
    const noDeploy = isNoDeploy(p.files.map((f) => f.path));
    const parts: HTMLElement[] = [];

    parts.push(
      h(
        "div",
        { class: "cluster" },
        h("span", {}, tc("proposal.by", { name: agentName })),
        h("span", { class: "chip", "data-testid": "proposal-status", "data-status": p.status }, icon(STATUS_ICON[p.status], "icon--sm"), h("span", {}, tc(`proposal.status.${p.status}`))),
        h("span", { class: "chip" }, plural("proposal.files", p.files.length)),
        h("span", { class: "chip chip--mono", "data-testid": "proposal-fingerprint", "data-diff-hash": p.diffHash }, tc("proposal.fingerprint", { id: p.diffHash.slice(0, 8) })),
      ),
      h("section", { class: "card stack stack--tight" }, h("h2", { class: "card__title" }, tc("proposal.summary.label")), h("p", { class: "msg__body" }, p.summary)),
    );
    parts.push(
      p.redFlags.length === 0
        ? banner("info", null, [tc("proposal.sensitive.none")], { icon: "check-circle" })
        : banner("warn", tc("proposal.flags.title"), [flagList(p.redFlags)]),
    );
    if (p.status === "pending") parts.push(banner("info", null, creditFacts(budget)));
    parts.push(...statusBanner(p));

    // Files and diffs
    const files = p.files.map((f, i) => fileSection(f, i));
    const tools = h("div", { class: "cluster" });
    if (p.status === "pending") {
      const jump = button(tc("proposal.diff.jump"), "btn btn--quiet");
      jump.addEventListener("click", () => decision.querySelector<HTMLElement>("button")?.focus());
      tools.append(jump);
    }
    const expand = button(tc("proposal.diff.expandAll"));
    const collapse = button(tc("proposal.diff.collapseAll"));
    expand.addEventListener("click", () => files.forEach((f) => (f.details.open = true)));
    collapse.addEventListener("click", () => files.forEach((f) => (f.details.open = false)));
    const wrapId = nextId("diff-wrap");
    const wrapBox = h("input", { type: "checkbox", id: wrapId, checked: wrap });
    const filesBox = h("div", { class: wrap ? "stack" : "stack console-diff--nowrap" });
    wrapBox.addEventListener("change", () => {
      wrap = wrapBox.checked;
      filesBox.classList.toggle("console-diff--nowrap", !wrap);
    });
    tools.append(expand, collapse, h("div", { class: "console-check" }, wrapBox, h("label", { for: wrapId }, tc("proposal.diff.wrap"))));
    parts.push(tools);
    if (files.length > 3) {
      parts.push(
        h(
          "ul",
          { class: "console-list" },
          ...files.map((f, i) => {
            const go = button(p.files[i]?.path ?? "", "btn btn--quiet");
            go.addEventListener("click", () => {
              f.details.open = true;
              f.title.focus();
            });
            return h("li", {}, go);
          }),
        ),
      );
    }
    filesBox.append(...files.map((f) => f.section));
    parts.push(filesBox);

    // The decision, after the diffs
    const decision = h("div", { class: "console-decision", "data-testid": "proposal-decision" });
    if (p.status === "pending") {
      decision.append(
        h("p", {}, tc(noDeploy ? "proposal.deploy.none" : "proposal.deploy.hint")),
        ...present(noDeploy ? null : h("p", {}, tc("proposal.deploy.credits"))),
        h("div", { class: "console-actions" }, approveButton(noDeploy), rejectButton(), reviseButton()),
      );
    } else if (p.status === "committed" || p.status === "approved") {
      decision.append(committedSection(p, noDeploy));
    } else if (p.status === "rejected") {
      decision.append(h("a", { class: "btn", href: `#/agents/${p.agentId}` }, tc("agent.chat.a11y", { name: agentName })));
    }
    parts.push(decision);
    body.replaceChildren(...parts);
  }

  function statusBanner(p: Proposal): HTMLElement[] {
    const reload = () => {
      const b = button(tc("proposal.reload"));
      b.addEventListener("click", () => void load());
      return b;
    };
    switch (p.status) {
      case "approving": return [banner("info", tc("proposal.status.approving"), [], { icon: "spinner", actions: [reload()] })];
      case "stale": return [banner("warn", tc("proposal.status.stale"), [tc("console.error.proposal_stale")], { actions: [reviseButton()] })];
      case "failed": return [banner("danger", tc("proposal.status.failed"), [tc("console.error.commit_failed")], { actions: [reload()] })];
      case "rejected": return [banner("info", tc("proposal.status.rejected"), [], { icon: "x-circle" })];
      default: return [];
    }
  }

  // ─── After Approve ───────────────────────────────────────────────────────

  function committedSection(p: Proposal, noDeploy: boolean): HTMLElement {
    const title = h("h2", { tabindex: "-1", class: "card__title" }, tc("commit.title"));
    const section = h("section", { class: "card stack stack--tight", "aria-labelledby": nextId("commit") }, title);
    section.setAttribute("aria-labelledby", (title.id = nextId("commit-title")));
    if (p.commitSha && p.commitUrl && /^https:\/\//.test(p.commitUrl)) {
      const link = externalLink(tc("commit.link", { sha: p.commitSha.slice(0, 7) }), p.commitUrl, { icon: true });
      link.dataset.testid = "commit-link";
      section.append(h("p", {}, link));
    }
    if (noDeploy) {
      section.append(h("p", { role: "status" }, tc("commit.noDeploy")));
    } else {
      const live = h("p", { role: "status", "data-testid": "commit-live" }, tc("commit.deploying"));
      section.append(live, h("p", { class: "card__meta" }, tc("commit.deploying.hint")));
      if (p.commitSha) watchLive(p.commitSha, live);
    }
    section.append(h("p", {}, tc("commit.rollback")));
    return section;
  }

  /** Polls /version.json (no-store) until COMMIT_REF equals the commit (doc 04 §4 step 5). */
  function watchLive(sha: string, out: HTMLElement): void {
    if (liveTimer) clearTimeout(liveTimer);
    const started = Date.now();
    const tick = async () => {
      if (disposed) return;
      try {
        const res = await fetch("/version.json", { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(10_000) });
        const v = (await res.json()) as { commit?: unknown };
        if (v.commit === sha) {
          out.textContent = tc("commit.live");
          return;
        }
      } catch {
        // keep polling
      }
      if (Date.now() - started > LIVE_GIVE_UP_MS) {
        out.textContent = tc("commit.slow");
        return;
      }
      liveTimer = setTimeout(() => void tick(), LIVE_POLL_MS);
    };
    void tick();
  }

  // ─── Approve ─────────────────────────────────────────────────────────────

  function approveButton(noDeploy: boolean): HTMLButtonElement {
    const b = button(tc("proposal.approve"), "btn btn--primary", { "data-testid": "approve-open" });
    b.addEventListener("click", () => openConfirm(b, noDeploy));
    return b;
  }

  function openConfirm(opener: HTMLButtonElement, noDeploy: boolean): void {
    if (!state) return;
    const shown = state.proposal; // the diff and hash this screen was drawn from
    const budget = state.budget;
    const sheet = createSheet(tc("proposal.approve.confirm.title"));
    sheet.dialog.dataset.testid = "approve-confirm";
    const alert = h("div", { role: "alert", class: "stack stack--tight", "data-testid": "approve-alert" });
    const approve = button(tc("proposal.approve"), "btn btn--primary", { "data-testid": "approve-send" });
    const cancel = button(tc("console.cancel"));
    const actions = h("div", { class: "console-actions" }, cancel, approve);
    let sending = false;

    const low = budget !== null && budget.estimateLeft !== null && budget.state !== "ok";
    let lowBox: HTMLInputElement | null = null;
    const lowField = (() => {
      if (!low || noDeploy) return null;
      const boxId = nextId("low-credits");
      lowBox = h("input", { type: "checkbox", id: boxId });
      setBusy(approve, true);
      lowBox.addEventListener("change", () => setBusy(approve, !lowBox?.checked));
      return h("div", { class: "console-check" }, lowBox, h("label", { for: boxId }, tc("proposal.approve.confirm.lowCredits")));
    })();

    const unknownCredits = !budget || budget.estimateLeft === null;
    const credits = h("a", { href: "#/credits" }, tc("budget.link"));
    credits.addEventListener("click", () => sheet.close());
    sheet.body.append(h(
      "div",
      { class: "stack" },
      h("p", {}, tc(noDeploy ? "proposal.approve.confirm.noDeploy" : "proposal.approve.confirm.deploy")),
      h("ul", { class: "console-list" }, ...shown.files.map((f) => h("li", {}, h("span", { class: "chip" }, tc(`file.action.${f.action}`)), " ", h("span", { class: "text-mono" }, f.path)))),
      shown.redFlags.length ? h("div", {}, h("p", { class: "banner__title" }, tc("proposal.flags.title")), flagList(shown.redFlags)) : null,
      noDeploy ? null : h("p", {}, tc("proposal.deploy.credits")),
      ...creditFacts(budget).map((line) => h("p", {}, line)),
      unknownCredits ? h("p", {}, credits) : null,
      lowField,
      h("p", {}, tc("proposal.approve.confirm.undo")),
      alert,
      actions,
    ));
    sheet.dialog.addEventListener("cancel", (e) => {
      if (sending) e.preventDefault(); // Esc does nothing while "Approving…"
    });
    cancel.addEventListener("click", () => {
      if (!sending) sheet.close();
    });

    const refuse = (keys: readonly string[], replace?: HTMLButtonElement) => {
      alert.replaceChildren(...keys.map((k) => h("p", {}, tc(k))));
      if (replace) actions.replaceChildren(cancel, replace);
    };

    approve.addEventListener("click", () => {
      if (sending || isDisabled(approve)) return;
      sending = true;
      alert.replaceChildren();
      setBusy(approve, true, tc("proposal.approve.sending"));
      approve.setAttribute("aria-busy", "true");
      setBusy(cancel, true);
      ctx.announce(tc("proposal.approve.sending"));
      ctx.hold("approve", true);
      void ctx.api.post<ApproveResult>(`${path}/approve`, { diffHash: shown.diffHash }, 60_000).then((r) => {
        sending = false;
        ctx.hold("approve", false);
        approve.removeAttribute("aria-busy");
        setBusy(approve, false, tc("proposal.approve"));
        setBusy(cancel, false);
        if (r.ok) {
          sheet.close();
          committed(r.data);
          return;
        }
        onApproveFailure(r.failure, sheet, opener, noDeploy, refuse);
      });
    });
    sheet.open(opener);
  }

  function onApproveFailure(f: Failure, sheet: Sheet, opener: HTMLButtonElement, noDeploy: boolean, refuse: (keys: readonly string[], replace?: HTMLButtonElement) => void): void {
    if (f.kind === "code" && f.code === "reauth_required") {
      sheet.close();
      // Approve is NOT sent again for the person: after sign-in the confirmation opens and the lead taps Approve again.
      void ctx.reauth(opener).then((ok) => {
        if (ok) openConfirm(opener, noDeploy);
      });
      return;
    }
    if (f.kind === "code" && f.code === "mfa_required") {
      sheet.close();
      openMfaSheet(opener);
      return;
    }
    if (f.kind === "code" && ["no_token", "invalid_token", "not_super_admin"].includes(f.code)) {
      sheet.close();
      ctx.takeOver(f);
      return;
    }
    if (f.kind === "timeout" || f.kind === "network" || f.kind === "server" || f.kind === "unknown") {
      // No answer: the commit may or may not exist. Reload before anything else.
      refuse(["commit.unknown.title", "commit.unknown.body"], reloadButton(sheet));
      return;
    }
    if (f.kind === "code" && f.code === "commits_disabled") return refuse(["console.error.commits_disabled", "console.error.commits_disabled.hint"]);
    if (f.kind === "code" && RELOAD_CODES.has(f.code)) return refuse([failureKey(f)], reloadButton(sheet));
    if (f.kind === "code" && REVISE_CODES.has(f.code)) {
      const revise = button(tc("proposal.revise"), "btn btn--primary");
      revise.addEventListener("click", () => {
        sheet.close();
        openRevise(opener);
        void load();
      });
      return refuse([failureKey(f)], revise);
    }
    refuse([failureKey(f)]);
  }

  function reloadButton(sheet: Sheet): HTMLButtonElement {
    const b = button(tc("proposal.reload"), "btn btn--primary");
    b.addEventListener("click", () => {
      sheet.close();
      void load().then(() => heading.focus());
    });
    return b;
  }

  function openMfaSheet(opener: HTMLElement): void {
    // Two-step sign-in isn't set up for the console yet (lead decision L2; REQUIRE_AAL2_AT_APPROVE is false).
    const sheet = createSheet(ta("auth.mfa.title"));
    const close = button(tc("console.cancel"));
    close.addEventListener("click", () => sheet.close());
    sheet.body.append(h("p", {}, ta("auth.mfa.body")), h("p", {}, ta("auth.mfa.notSetUp.body")), h("div", { class: "cluster" }, close));
    sheet.open(opener);
  }

  function committed(r: ApproveResult): void {
    if (!state) return;
    state = { ...state, proposal: { ...state.proposal, status: "committed", commitSha: r.commitSha, commitUrl: r.commitUrl } };
    render();
    ctx.announce(tc("commit.title"));
    element.querySelector<HTMLElement>(".console-decision h2")?.focus();
  }

  // ─── Reject and Revise ───────────────────────────────────────────────────

  function rejectButton(): HTMLButtonElement {
    const b = button(tc("proposal.reject"), "btn btn--danger", { "data-testid": "reject-open" });
    b.addEventListener("click", () => {
      const sheet = createSheet(tc("proposal.reject.confirm.title"));
      sheet.dialog.dataset.testid = "reject-confirm";
      const alert = h("div", { role: "alert" });
      const yes = button(tc("proposal.reject"), "btn btn--danger");
      const no = button(tc("console.cancel"));
      no.addEventListener("click", () => sheet.close());
      yes.addEventListener("click", () => {
        if (isDisabled(yes)) return;
        setBusy(yes, true);
        void ctx.api.post<RejectResult>(`${path}/reject`, {}).then((r) => {
          setBusy(yes, false);
          if (r.ok && state) {
            sheet.close();
            state = { ...state, proposal: { ...state.proposal, status: "rejected" } };
            render();
            notice.textContent = tc("proposal.reject.done");
            heading.focus();
            return;
          }
          if (!r.ok && ["no_token", "invalid_token", "not_super_admin"].includes(r.failure.kind === "code" ? r.failure.code : "")) {
            sheet.close();
            ctx.takeOver(r.failure);
            return;
          }
          if (!r.ok) {
            alert.replaceChildren(h("p", {}, tc(failureKey(r.failure))));
            if (r.failure.kind === "code" && r.failure.code === "not_pending") yes.replaceWith(reloadButton(sheet));
          }
        });
      });
      sheet.body.append(h("p", {}, tc("proposal.reject.confirm.body")), alert, h("div", { class: "console-actions" }, no, yes));
      sheet.open(b);
    });
    return b;
  }

  function openRevise(opener: HTMLElement | null): void {
    if (!state) return;
    const p = state.proposal;
    openInstructionSheet(
      ctx,
      opener,
      { title: tc("proposal.revise.title"), label: tc("proposal.revise.label"), hint: null, notes: [], submit: tc("proposal.revise.submit") },
      (instruction) => ({ agentId: p.agentId, instruction, revisesProposalId: p.id }),
    );
  }

  function reviseButton(): HTMLButtonElement {
    const b = button(tc("proposal.revise"));
    b.addEventListener("click", () => openRevise(b));
    return b;
  }

  void load();
  return {
    element,
    heading,
    title: tc("proposal.title"),
    dispose: () => {
      disposed = true;
      if (liveTimer) clearTimeout(liveTimer);
      ctx.hold("approve", false);
    },
  };
}

