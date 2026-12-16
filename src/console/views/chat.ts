// Chat (console-flows §5, visual console.md §3–4). POST /api/chat {agentId, conversationId, text} streams SSE: delta*, then
// done or error. Tokens are appended to one text node; the thread is not a live region (aria-live off) and the message is
// aria-busy while it streams; one polite status says "{name} replied." when it is complete. Model text is never parsed.
// Send and Stop are the same button. A failed send puts the text back in the box. Drafts live in memory only.
import type { AgentSummary, ChatRequest } from "../../types/console.ts";
import { t } from "../../ui/copy.ts";
import { h, nextId } from "../../ui/dom.ts";
import { failureKey } from "../api.ts";
import { tc } from "../copy.ts";
import { createSseParser, toChatEvent } from "../sse.ts";
import { backButton, button, h1, isDisabled, type Ctx, type View } from "../ui.ts";
import { openJobSheet } from "./job.ts";

export interface ChatView extends View {
  hasDraft(): boolean;
}

export function chatView(ctx: Ctx, agent: AgentSummary): ChatView {
  const name = agent.persona ?? agent.name;
  const title = tc("chat.title", { name });
  const heading = h1(title);
  const fieldId = nextId("composer");
  const hintId = nextId("composer-hint");
  const errorId = nextId("composer-error");

  const propose = button(tc("job.start"), "btn", { "data-testid": "job-start" });
  const fresh = button(tc("chat.new"));
  const emptyState = h("div", { class: "card" }, h("h2", { class: "card__title" }, tc("chat.empty.title")), h("p", {}, tc("chat.empty.body", { name })));
  // The log role goes on a wrapper so the <ol> keeps its list role and its <li> messages stay valid list items (axe "listitem").
  const thread = h("ol", { class: "thread", "data-testid": "chat-thread" });
  const threadLog = h("div", { class: "thread-log", role: "log", "aria-live": "off", "aria-label": title }, thread);
  const box = h("textarea", { class: "textarea", id: fieldId, rows: 2, maxlength: 8000, "aria-describedby": hintId, "data-testid": "chat-composer" });
  const error = h("p", { class: "field__error", id: errorId, role: "alert" });
  const send = h("button", { class: "btn btn--primary", type: "submit", "data-testid": "chat-send" }, tc("chat.send"));
  const composer = h(
    "form",
    { class: "composer glass", novalidate: true },
    h("div", { class: "field" }, h("label", { class: "field__label", for: fieldId }, tc("chat.composer.label", { name })), box, h("p", { class: "field__hint", id: hintId }, tc("chat.composer.hint")), error),
    send,
  );
  const element = h(
    "div",
    { class: "stack" },
    h("div", { class: "view-head" }, backButton(ctx)),
    heading,
    h("p", {}, tc("chat.readOnly")),
    h("div", { class: "cluster" }, propose, fresh),
    emptyState,
    threadLog,
    composer,
  );

  let conversationId: string | null = null;
  let controller: AbortController | null = null;
  let stopping = false;

  const syncSend = () => {
    if (controller) return;
    if (box.value.trim() === "") send.setAttribute("aria-disabled", "true");
    else send.removeAttribute("aria-disabled");
  };
  const setStreaming = (on: boolean) => {
    if (on) {
      send.textContent = tc("chat.stop");
      send.setAttribute("aria-label", tc("chat.stop.a11y"));
      send.removeAttribute("aria-disabled");
    } else {
      send.textContent = tc("chat.send");
      send.removeAttribute("aria-label");
      syncSend();
    }
  };
  const clearError = () => {
    error.textContent = "";
    box.removeAttribute("aria-invalid");
    box.setAttribute("aria-describedby", hintId);
  };
  const showError = (key: string, field = false) => {
    error.textContent = tc(key);
    if (field) {
      box.setAttribute("aria-invalid", "true");
      box.setAttribute("aria-describedby", `${hintId} ${errorId}`);
      box.focus();
    }
  };
  const restore = (text: string) => {
    if (box.value.trim() === "") box.value = text;
    syncSend();
  };

  const message = (who: "user" | "agent"): { li: HTMLLIElement; body: HTMLDivElement } => {
    const body = h("div", { class: "msg__body" });
    const li = h(
      "li",
      { class: who === "user" ? "msg msg--user" : "msg", "data-testid": who === "user" ? "chat-message-user" : "chat-message-agent" },
      h("span", { class: "sr-only" }, who === "user" ? tc("chat.you.a11y") : tc("chat.agent.a11y", { name })),
      h("span", { class: "msg__author", "aria-hidden": "true" }, who === "user" ? tc("chat.you") : name),
      body,
    );
    return { li, body };
  };

  async function sendText(text: string): Promise<void> {
    if (controller) return;
    clearError();
    if (!navigator.onLine) {
      restore(text);
      return showError("console.error.offline");
    }
    emptyState.hidden = true;
    const mine = message("user");
    mine.body.textContent = text;
    const theirs = message("agent");
    theirs.li.classList.add("msg--streaming");
    theirs.li.setAttribute("aria-busy", "true");
    const status = h("p", { class: "msg__status" }, tc("chat.replying", { name }));
    theirs.li.append(status);
    thread.append(mine.li, theirs.li);
    box.value = "";
    controller = new AbortController();
    stopping = false;
    setStreaming(true);
    ctx.hold("chat", true);
    ctx.announce(tc("chat.replying", { name }));

    const note = (key: string, role: "alert" | "status") => {
      theirs.li.append(h("p", { class: "msg__status", role }, tc(key)));
    };
    const done = () => {
      theirs.li.classList.remove("msg--streaming");
      theirs.li.removeAttribute("aria-busy");
      status.remove();
      controller = null;
      setStreaming(false);
      ctx.hold("chat", false);
    };

    const req: ChatRequest = { agentId: agent.id, conversationId, text };
    const r = await ctx.api.send("POST", "/api/chat", { body: req, signal: controller.signal, timeoutMs: 75_000, accept: "text/event-stream" });
    if (!r.ok) {
      done();
      mine.li.remove();
      theirs.li.remove();
      if (thread.childElementCount === 0) emptyState.hidden = false;
      restore(text);
      if (r.failure.kind === "aborted") return;
      if (ctx.takeOver(r.failure)) return;
      if (r.failure.kind === "code" && r.failure.code === "invalid_request") return showError("console.error.invalid_request", true);
      return showError(failureKey(r.failure));
    }

    const textNode = document.createTextNode("");
    theirs.body.append(textNode);
    const parser = createSseParser();
    let ended: "done" | "error" | null = null;
    try {
      if (!r.res.body) throw new Error("no body");
      const reader = r.res.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { value, done: eof } = await reader.read();
        if (eof) break;
        for (const frame of parser.push(decoder.decode(value, { stream: true }))) {
          const ev = toChatEvent(frame);
          if (!ev || ended) continue;
          if (ev.event === "delta") {
            textNode.appendData(ev.data.text);
          } else if (ev.event === "done") {
            ended = "done";
            conversationId = ev.data.conversationId;
            const reason = ev.data.stopReason;
            if (reason === "end_turn") {
              ctx.announce(tc("chat.replied", { name }));
            } else {
              const key = reason === "max_tokens" ? "chat.stop.max_tokens" : reason === "refusal" ? "chat.stop.refusal" : "chat.stop.other";
              note(key, "status");
              ctx.announce(tc(key));
              if (reason === "max_tokens") {
                const more = button(tc("chat.continue"));
                more.addEventListener("click", () => void sendText(tc("chat.continue")));
                theirs.li.append(more);
              }
            }
          } else {
            ended = "error";
            theirs.li.classList.add("msg--error");
            note(`console.stream.${ev.data.error}`, "alert");
            if (ev.data.error === "agent_failed") restore(text);
          }
        }
      }
    } catch {
      // aborted by Stop, or the connection dropped: handled below
    } finally {
      r.done();
    }
    if (!ended) {
      if (stopping) {
        note("chat.stopped", "status");
        ctx.announce(tc("chat.stopped"));
      } else {
        theirs.li.classList.add("msg--error");
        note("chat.cutOff", "alert");
        const again = button(t("action.tryAgain"));
        again.addEventListener("click", () => {
          again.remove();
          void sendText(text);
        });
        theirs.li.append(again);
      }
    }
    done();
  }

  composer.addEventListener("submit", (e) => {
    e.preventDefault();
    if (controller) {
      stopping = true;
      controller.abort();
      return;
    }
    if (isDisabled(send) || box.value.trim() === "") return;
    void sendText(box.value);
    box.focus();
  });
  box.addEventListener("input", () => {
    syncSend();
    if (error.textContent) clearError();
  });
  box.addEventListener("keydown", (e) => {
    // Enter adds a new line on every device; Cmd or Ctrl + Enter sends.
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      composer.requestSubmit();
    }
  });
  propose.addEventListener("click", () => openJobSheet(ctx, agent.id, propose));
  fresh.addEventListener("click", () => {
    if (controller) return;
    conversationId = null;
    thread.replaceChildren();
    emptyState.hidden = false;
    clearError();
    box.focus();
  });
  syncSend();

  return { element, heading, title, hasDraft: () => box.value.trim() !== "" };
}
