// Change jobs (console-flows §6, visual console.md §5): the "Propose a change" sheet, and the progress screen at #/jobs/<id>,
// polled every 2.5 s with GET /api/jobs/{id}. Only state changes are announced, never each step. Job text is untrusted: text only.
// Cancel is not offered: the API has no cancel route in wave 1 (doc 04 §3.2).
import type { JobCreated, JobRequest, JobState, JobStatus, Proposal } from "../../types/console.ts";
import { t } from "../../ui/copy.ts";
import { h, icon, nextId } from "../../ui/dom.ts";
import { createSheet } from "../../ui/sheet.ts";
import { failureKey, type Failure } from "../api.ts";
import { plural, ta, tc } from "../copy.ts";
import { backButton, banner, button, displayName, h1, isDisabled, setBusy, type Ctx, type View } from "../ui.ts";

const JOB_ID = /^[A-Za-z0-9_-]{1,80}$/;
const FINAL: readonly JobState[] = ["done", "needs_continue", "failed", "cancelled"];
const STATE_ICON: Record<JobState, string> = { queued: "circle", running: "spinner", done: "check-circle", needs_continue: "alert", failed: "x-circle", cancelled: "x-circle" };

/** POST /api/jobs with exactly the contract's fields (JobRequest). */
export async function postJob(ctx: Ctx, req: JobRequest): Promise<{ ok: true; jobId: string } | { ok: false; failure: Failure }> {
  const r = await ctx.api.post<JobCreated>("/api/jobs", req);
  if (!r.ok) return r;
  if (typeof r.data.jobId !== "string" || !JOB_ID.test(r.data.jobId)) return { ok: false, failure: { kind: "unknown" } };
  return { ok: true, jobId: r.data.jobId };
}

interface SheetText { title: string; label: string; hint: string | null; notes: readonly string[]; submit: string }

/** A sheet with one instruction field. Shared by "Propose a change" and "Ask the agent to revise". */
export function openInstructionSheet(ctx: Ctx, opener: HTMLElement | null, text: SheetText, build: (instruction: string) => JobRequest): void {
  const sheet = createSheet(text.title);
  const fieldId = nextId("job-instruction");
  const hintId = nextId("job-hint");
  const errorId = nextId("job-error");
  const field = h("textarea", { class: "textarea", id: fieldId, rows: 5, maxlength: 8000, "aria-describedby": text.hint ? hintId : null });
  const error = h("p", { class: "field__error", id: errorId, role: "alert" });
  const submit = button(text.submit, "btn btn--primary");
  const cancel = button(tc("console.cancel"));
  cancel.addEventListener("click", () => sheet.close());
  const form = h(
    "form",
    { class: "stack", novalidate: true },
    h("div", { class: "field" }, h("label", { class: "field__label", for: fieldId }, text.label), text.hint ? h("p", { class: "field__hint", id: hintId }, text.hint) : null, field, error),
    ...text.notes.map((n) => h("p", {}, n)),
    h("div", { class: "cluster" }, submit, cancel),
  );
  submit.type = "submit";
  sheet.body.append(form);

  const fieldError = (key: string) => {
    error.textContent = tc(key);
    field.setAttribute("aria-invalid", "true");
    field.setAttribute("aria-describedby", [text.hint ? hintId : "", errorId].filter(Boolean).join(" "));
    field.focus();
  };
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (isDisabled(submit)) return;
    const instruction = field.value.trim();
    if (instruction === "") return fieldError("job.error.empty");
    error.textContent = "";
    field.removeAttribute("aria-invalid");
    setBusy(submit, true, ta("auth.status.sending"));
    void postJob(ctx, build(instruction)).then((r) => {
      setBusy(submit, false, text.submit);
      if (r.ok) {
        sheet.close();
        ctx.go(`#/jobs/${r.jobId}`);
        return;
      }
      if (r.failure.kind === "code" && ["no_token", "invalid_token", "not_super_admin"].includes(r.failure.code)) {
        sheet.close();
        ctx.takeOver(r.failure);
        return;
      }
      if (r.failure.kind === "code" && r.failure.code === "invalid_request") return fieldError("console.error.invalid_request");
      error.textContent = tc(failureKey(r.failure));
    });
  });
  sheet.open(opener);
}

export function openJobSheet(ctx: Ctx, agentId: string, opener: HTMLElement | null): void {
  openInstructionSheet(
    ctx,
    opener,
    { title: tc("job.sheet.title"), label: tc("job.instruction.label"), hint: tc("job.instruction.hint"), notes: [tc("job.note"), tc("job.scope")], submit: tc("job.submit") },
    (instruction) => ({ agentId, instruction }),
  );
}

const minutes = new Intl.NumberFormat("en-US", { style: "unit", unit: "minute", unitDisplay: "short", maximumFractionDigits: 0 });

export function jobView(ctx: Ctx, jobId: string): View {
  const heading = h1(tc("job.title"));
  const stateChip = h("span", { class: "chip" });
  const stateLine = h("div", { role: "status" }, stateChip);
  const elapsed = h("p", { class: "card__meta" });
  const steps = h("ol", { class: "steps" });
  const empty = h("p", {}, tc("job.progress.empty"));
  const pollNote = h("p", { role: "status", class: "card__meta" });
  const outcome = h("div", { class: "stack" });
  const element = h(
    "div",
    { class: "stack" },
    h("div", { class: "view-head" }, backButton(ctx)),
    heading,
    h("div", { class: "cluster" }, stateLine, elapsed),
    h("section", { class: "card stack stack--tight", "aria-labelledby": `${jobId}-progress` }, h("h2", { class: "card__title", id: `${jobId}-progress` }, tc("job.progress.label")), empty, steps),
    pollNote,
    h("p", { class: "card__meta" }, tc("job.keepOpen")),
    outcome,
  );

  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let lastState: JobState | null = null;
  let failures = 0;

  const showState = (s: JobState) => {
    stateChip.replaceChildren(icon(STATE_ICON[s], "icon--sm"), h("span", {}, tc(`job.state.${s}`)));
  };

  const finish = async (job: JobStatus) => {
    const agentName = displayName(ctx.agent(job.agentId), job.agentId);
    const again = () => {
      const b = button(tc("job.start"), "btn btn--primary");
      b.addEventListener("click", () => openJobSheet(ctx, job.agentId, b));
      return b;
    };
    if (job.state === "done" && job.proposalId) {
      const review = h("a", { class: "btn btn--primary", href: `#/proposals/${encodeURIComponent(job.proposalId)}` }, tc("job.review"));
      const summary = h("p", {});
      outcome.replaceChildren(summary, h("div", { class: "cluster" }, review));
      const p = await ctx.api.get<Proposal>(`/api/proposals/${encodeURIComponent(job.proposalId)}`);
      if (p.ok && Array.isArray(p.data.files)) summary.textContent = plural("job.done", p.data.files.length);
    } else if (job.state === "done") {
      outcome.replaceChildren(h("p", {}, tc("job.done.noProposal")), h("a", { class: "btn", href: `#/agents/${job.agentId}` }, tc("agent.chat.a11y", { name: agentName })));
    } else if (job.state === "needs_continue") {
      const cont = button(tc("job.continue"), "btn btn--primary");
      const err = h("p", { class: "field__error", role: "alert" });
      cont.addEventListener("click", () => {
        if (isDisabled(cont)) return;
        setBusy(cont, true);
        void postJob(ctx, { agentId: job.agentId, instruction: tc("chat.continue"), continueJobId: job.jobId }).then((r) => {
          setBusy(cont, false);
          if (r.ok) ctx.go(`#/jobs/${r.jobId}`);
          else if (!ctx.takeOver(r.failure)) err.textContent = tc(failureKey(r.failure));
        });
      });
      outcome.replaceChildren(h("p", {}, tc("job.paused.body")), err, h("div", { class: "cluster" }, cont));
    } else if (job.state === "failed") {
      const key = job.error ? `job.error.${job.error}` : "job.error.agent_failed";
      outcome.replaceChildren(banner("danger", null, [tc(key)]), h("div", { class: "cluster" }, again()));
    } else if (job.state === "cancelled") {
      outcome.replaceChildren(h("p", {}, tc("job.cancelled.body")), h("div", { class: "cluster" }, again()));
    }
  };

  const render = (job: JobStatus) => {
    if (job.state !== lastState) {
      showState(job.state);
      lastState = job.state;
    }
    empty.hidden = job.events.length > 0;
    steps.replaceChildren(
      ...job.events.map((e, i) => {
        const running = !FINAL.includes(job.state) && i === job.events.length - 1;
        return h("li", { class: running ? "step step--running" : "step step--done" }, icon(running ? "spinner" : "check-circle", "step__icon"), h("span", { class: "step__text" }, e.text));
      }),
    );
    const startedMs = Date.parse(job.createdAt);
    elapsed.textContent = Number.isFinite(startedMs) ? tc("job.elapsed", { time: minutes.format(Math.max(0, (Date.now() - startedMs) / 60_000)) }) : "";
  };

  const poll = async () => {
    if (stopped) return;
    const r = await ctx.api.get<JobStatus>(`/api/jobs/${encodeURIComponent(jobId)}`);
    if (stopped) return;
    if (!r.ok) {
      if (ctx.takeOver(r.failure)) return stop();
      if (r.failure.kind === "code" && r.failure.code === "not_found") {
        outcome.replaceChildren(banner("warn", null, [tc("console.error.not_found")], { role: "alert" }));
        return stop();
      }
      failures++;
      if (failures >= 3) pollNote.textContent = tc("job.pollFailed");
      timer = setTimeout(() => void poll(), Math.min(10_000, 2_500 * failures));
      return;
    }
    failures = 0;
    pollNote.textContent = "";
    render(r.data);
    if (FINAL.includes(r.data.state)) {
      stop();
      await finish(r.data);
      return;
    }
    timer = setTimeout(() => void poll(), 2_500);
  };

  function stop(): void {
    stopped = true;
    if (timer) clearTimeout(timer);
    ctx.hold("job", false);
  }

  ctx.hold("job", true);
  void poll();
  return { element, heading, title: tc("job.title"), dispose: stop };
}

/** Error text a refused POST /api/jobs shows (exported for the chat's own sheet button). */
export const jobFailureText = (f: Failure): string => tc(failureKey(f));
export const tryAgainLabel = (): string => t("action.tryAgain");
