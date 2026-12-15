// The install offer (forecast-flows.md section 8): one inline, dismissible card at the end of Today, from the second visit, once a forecast
// has loaded. iPhone Safari gets the Share steps in words; Chromium gets our own Install button (Pip's API). Never in standalone mode,
// never on /auth/* or /console/ (Pip's getInstallState already says so).
import { dismissIosHint, getInstallState, onInstallStateChange, promptInstall } from "../../pwa/register.ts";
import { t } from "../copy.ts";
import { h } from "../dom.ts";
import { KEYS, readStore, writeStore } from "./store.ts";

let counted = false;
export function countVisit(): number {
  if (counted) return Number(readStore(KEYS.visits) ?? "1");
  counted = true;
  const n = Number(readStore(KEYS.visits) ?? "0") + 1;
  writeStore(KEYS.visits, String(n));
  return n;
}

/** Fills `slot` now and whenever the install state changes. `ready()` says whether a forecast has loaded. */
export function mountInstallCard(slot: HTMLElement, ready: () => boolean): { refresh(): void } {
  const visits = countVisit();
  let shown = "";
  const render = () => {
    const s0 = getInstallState();
    const key = `${ready()}|${s0.standalone}|${s0.showIosHint}|${s0.canPromptInstall}|${readStore(KEYS.installDismissed)}`;
    if (key === shown) return; // nothing changed: keep the card (and the focus inside it) as it is
    shown = key;
    slot.replaceChildren();
    if (visits < 2 || !ready()) return;
    const s = getInstallState();
    if (s.standalone) return;
    if (s.showIosHint) {
      const dismiss = h("button", { class: "btn", type: "button" }, t("install.dismiss"));
      dismiss.addEventListener("click", () => dismissIosHint());
      slot.append(h("section", { class: "card stack stack--tight", "aria-labelledby": "install-title" },
        h("h2", { class: "card__title", id: "install-title" }, t("install.ios.title")),
        h("p", { class: "mb-0" }, t("install.ios.body")),
        h("div", { class: "banner__actions" }, dismiss)));
      return;
    }
    if (s.canPromptInstall && readStore(KEYS.installDismissed) === null) {
      const install = h("button", { class: "btn btn--primary", type: "button" }, t("install.action"));
      const dismiss = h("button", { class: "btn", type: "button" }, t("install.dismiss"));
      install.addEventListener("click", () => void promptInstall());
      dismiss.addEventListener("click", () => {
        writeStore(KEYS.installDismissed, "1");
        render();
      });
      slot.append(h("section", { class: "card stack stack--tight", "aria-labelledby": "install-title" },
        h("h2", { class: "card__title", id: "install-title" }, t("install.android.title")),
        h("p", { class: "mb-0" }, t("install.android.body")),
        h("div", { class: "banner__actions" }, install, dismiss)));
    }
  };
  onInstallStateChange(render);
  render();
  return { refresh: render };
}
