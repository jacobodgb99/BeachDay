// A modal sheet on <dialog>: showModal() (inert page, Esc closes, focus trapped), a glass top bar with the title and a visible Close,
// focus to the heading on open and back to the opener on close. Visual spec: docs/design/visual/shell.md section 5.
import { t } from "./copy.ts";
import { h, nextId } from "./dom.ts";

export interface Sheet {
  readonly dialog: HTMLDialogElement;
  readonly body: HTMLElement;
  readonly title: HTMLElement;
  open(opener?: HTMLElement | null): void;
  close(): void;
  onClose(listener: () => void): void;
}

export function createSheet(titleText: string): Sheet {
  const titleId = nextId("sheet-title");
  const title = h("h2", { class: "sheet__title", id: titleId, tabindex: "-1" }, titleText);
  const closeButton = h("button", { class: "btn btn--quiet", type: "button" }, t("action.close"));
  const body = h("div", { class: "sheet__body stack" });
  const dialog = h("dialog", { class: "sheet", "aria-labelledby": titleId }, h("div", { class: "sheet__bar glass" }, title, closeButton), body);
  let opener: HTMLElement | null = null;
  const listeners: (() => void)[] = [];

  const close = () => {
    if (dialog.open) dialog.close();
  };
  closeButton.addEventListener("click", close);
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) close(); // a tap on the backdrop
  });
  dialog.addEventListener("close", () => {
    dialog.remove();
    opener?.focus();
    for (const l of listeners) l();
  });
  return {
    dialog, body, title,
    open(from) {
      opener = from ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      if (!dialog.isConnected) document.body.append(dialog);
      if (!dialog.open) dialog.showModal();
      title.focus();
    },
    close,
    onClose(listener) {
      listeners.push(listener);
    },
  };
}
