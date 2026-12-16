// #/credits: the credit baseline Approve check #8 reads (D-004, doc 04 §4.2, console-flows §13 "Credits screen").
// GET /api/budget shows the estimate; POST /api/budget {creditsUsed} saves the number from Netlify's usage page. Saving uses
// the approve-level guard (a sign-in under 10 minutes): on reauth_required the usual re-auth sheet opens, then the save is
// sent once more (a save, unlike Approve, may be retried for the person: it is idempotent).
import type { BudgetStatus, BudgetUpdate } from "../../types/console.ts";
import { h, nextId } from "../../ui/dom.ts";
import { failureKey } from "../api.ts";
import { tc } from "../copy.ts";
import { backButton, banner, button, h1, isDisabled, setBusy, type Ctx, type View } from "../ui.ts";

const date = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/New_York" });

export function creditsView(ctx: Ctx): View {
  const heading = h1(tc("budget.title"));
  const facts = h("div", { class: "stack stack--tight", "data-testid": "credits-facts" });
  const fieldId = nextId("credits");
  const hintId = nextId("credits-hint");
  const errorId = nextId("credits-error");
  const input = h("input", { class: "input", id: fieldId, type: "text", inputmode: "numeric", autocomplete: "off", "aria-describedby": hintId, "data-testid": "credits-field" });
  const error = h("p", { class: "field__error", id: errorId, role: "alert" });
  const saved = h("p", { role: "status" });
  const save = button(tc("budget.action.save"), "btn btn--primary");
  save.type = "submit";
  const form = h(
    "form",
    { class: "card stack", novalidate: true },
    h("div", { class: "field" }, h("label", { class: "field__label", for: fieldId }, tc("budget.field.label")), h("p", { class: "field__hint", id: hintId }, tc("budget.field.hint")), input, error),
    saved,
    h("div", { class: "cluster" }, save),
  );
  const element = h("div", { class: "stack" }, h("div", { class: "view-head" }, backButton(ctx)), heading, h("p", {}, tc("budget.intro")), facts, form);

  const show = (b: BudgetStatus) => {
    facts.replaceChildren(
      banner(b.state === "ok" ? "info" : b.state === "confirm" ? "warn" : "danger", b.estimateLeft === null ? null : tc("budget.estimate", { left: b.estimateLeft }), [
        tc(`budget.state.${b.state}`),
        ...(b.baseline ? [tc("budget.since", { commits: b.commitsSince, jobs: b.jobsSince })] : []),
        ...(b.baselineExpiresAt && Number.isFinite(Date.parse(b.baselineExpiresAt)) ? [tc("budget.expires", { date: date.format(new Date(b.baselineExpiresAt)) })] : []),
      ]),
    );
  };
  const fieldError = (key: string) => {
    error.textContent = tc(key);
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", `${hintId} ${errorId}`);
    input.focus();
  };

  void ctx.api.get<BudgetStatus>("/api/budget").then((r) => {
    if (r.ok) show(r.data);
    else if (!ctx.takeOver(r.failure)) facts.replaceChildren(banner("warn", null, [tc(failureKey(r.failure))], { role: "alert" }));
  });

  async function submit(value: number, retried: boolean): Promise<void> {
    setBusy(save, true);
    const update: BudgetUpdate = { creditsUsed: value };
    const r = await ctx.api.post<BudgetStatus>("/api/budget", update);
    setBusy(save, false);
    if (r.ok) {
      show(r.data);
      saved.textContent = tc("budget.saved");
      return;
    }
    const f = r.failure;
    if (f.kind === "code" && f.code === "reauth_required" && !retried) {
      if (await ctx.reauth(save)) await submit(value, true);
      return;
    }
    if (ctx.takeOver(f)) return;
    if (f.kind === "code" && f.code === "invalid_request") return fieldError("budget.error.range");
    error.textContent = tc(failureKey(f));
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (isDisabled(save)) return;
    saved.textContent = "";
    error.textContent = "";
    input.removeAttribute("aria-invalid");
    input.setAttribute("aria-describedby", hintId);
    const raw = input.value.trim();
    const n = Number(raw);
    if (!/^\d{1,3}$/.test(raw) || n > 300) return fieldError("budget.error.range");
    void submit(n, false);
  });

  return { element, heading, title: tc("budget.title") };
}
