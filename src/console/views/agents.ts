// Agent list (console-flows §4, visual console.md §2). One card per AgentSummary, in the API's order, all text from the server
// rendered as text. "Find an agent" filters as the person types; the count is a polite status.
import type { AgentSummary } from "../../types/console.ts";
import { h, nextId } from "../../ui/dom.ts";
import { plural, tc } from "../copy.ts";
import { h1, type Ctx, type View } from "../ui.ts";

function card(ctx: Ctx, a: AgentSummary): HTMLLIElement {
  const id = nextId("agent");
  const name = a.persona ? `${a.persona} · ${a.name}` : a.name;
  const chat = h("button", { class: "btn btn--primary btn--block", type: "button", "data-testid": "agent-chat", "aria-label": tc("agent.chat.a11y", { name: a.persona ?? a.name }) }, tc("agent.chat"));
  chat.addEventListener("click", () => ctx.go(`#/agents/${a.id}`));
  const skills = a.skills.length
    ? h("ul", { class: "agent-card__files" }, ...a.skills.map((s) => h("li", {}, s)))
    : h("p", {}, tc("agent.skills.none"));
  const knowledge = a.knowledge.length
    ? h("ul", { class: "agent-card__files" }, ...a.knowledge.map((k) => h("li", {}, h("span", {}, k.title), " · ", h("span", { class: "text-mono" }, k.path))))
    : h("p", {}, tc("agent.knowledge.none"));
  return h(
    "li",
    {},
    h(
      "article",
      { class: "card agent-card", "aria-labelledby": id, "data-testid": "agent-card", "data-agent-id": a.id },
      h("header", { class: "agent-card__head" }, h("h2", { id, class: "agent-card__name" }, name)),
      h(
        "div",
        { class: "agent-card__badges" },
        h("span", { class: "chip chip--mono" }, `${tc("agent.model.label")} ${a.modelId}`),
        a.effort ? h("span", { class: "chip" }, `${tc("agent.effort.label")} ${a.effort}`) : null,
      ),
      h("p", { class: "agent-card__personality" }, a.personality),
      h(
        "details",
        { class: "agent-card__knowledge" },
        h("summary", {}, tc("agent.details")),
        h(
          "div",
          { class: "stack stack--tight" },
          h("p", {}, a.description),
          h("h3", { class: "console-label" }, tc("agent.skills.label")),
          skills,
          h("h3", { class: "console-label" }, tc("agent.knowledge.label")),
          knowledge,
        ),
      ),
      h("div", { class: "agent-card__actions" }, chat),
    ),
  );
}

export function agentsView(ctx: Ctx): View {
  const heading = h1(tc("console.title"));
  const agents = ctx.agents();
  const element = h("div", { class: "stack" }, heading, h("p", { class: "lead" }, tc("console.subtitle")), h("p", {}, h("a", { href: "#/credits" }, tc("budget.link"))));

  if (agents.length === 0) {
    element.append(h("div", { class: "card" }, h("h2", { class: "card__title" }, tc("agents.empty.title")), h("p", {}, tc("agents.empty.body"))));
    return { element, heading, title: tc("console.title") };
  }

  const searchId = nextId("agent-search");
  const search = h("input", { class: "input", id: searchId, type: "search", autocomplete: "off", spellcheck: "false" });
  const count = h("p", { role: "status", class: "console-count", "data-testid": "agents-count" });
  const none = h("p", { hidden: true }, tc("agents.search.empty"));
  const items = agents.map((a) => ({ a, li: card(ctx, a), text: `${a.persona ?? ""} ${a.name} ${a.description}`.toLowerCase() }));
  const list = h("ul", { class: "agent-grid" }, ...items.map((i) => i.li));

  const filter = () => {
    const q = search.value.trim().toLowerCase();
    let shown = 0;
    for (const i of items) {
      const match = q === "" || i.text.includes(q);
      i.li.hidden = !match;
      if (match) shown++;
    }
    count.textContent = plural("agents.count", shown);
    none.hidden = shown !== 0;
  };
  search.addEventListener("input", filter);
  filter();

  element.append(
    h("div", { class: "field" }, h("label", { class: "field__label", for: searchId }, tc("agents.search.label")), search),
    count,
    none,
    list,
  );
  return { element, heading, title: tc("console.title") };
}
