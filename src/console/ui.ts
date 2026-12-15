// Small view helpers shared by the console screens. Text only (textContent through h()); no HTML strings anywhere.
import type { AgentSummary } from "../types/console.ts";
import type { Api, Failure } from "./api.ts";
import { h, icon, type Child } from "../ui/dom.ts";
import { tc } from "./copy.ts";
import type { AuthModule, Shell } from "./ports.ts";

export interface View {
  readonly element: HTMLElement;
  /** Focused on arrival (WCAG 2.4.3): the screen's h1. */
  readonly heading: HTMLElement;
  /** Screen title without " · Agents · Beach Day". */
  readonly title: string;
  /** Stop timers and polls when the screen is left. Chat views are kept and never disposed. */
  dispose?(): void;
}

export interface Ctx {
  readonly api: Api;
  readonly auth: AuthModule;
  readonly shell: Shell;
  agents(): readonly AgentSummary[];
  agent(id: string): AgentSummary | undefined;
  go(hash: string): void;
  /** 401 and 403 not_super_admin end the screen (expired, denied). Returns true when it took over. */
  takeOver(f: Failure): boolean;
  /** Polite status line (WCAG 4.1.3). */
  announce(text: string): void;
  /** Keep Pip's "new version" prompt back while something is in flight (console-flows §9). */
  hold(reason: string, on: boolean): void;
  /** "Confirm it's you": resolves true after a fresh sign-in, false when cancelled. */
  reauth(opener: HTMLElement | null): Promise<boolean>;
}

export const displayName = (a: AgentSummary | undefined, fallback: string): string => a?.persona ?? a?.name ?? fallback;

export function h1(text: string): HTMLHeadingElement {
  return h("h1", { tabindex: "-1" }, text);
}

export function backButton(ctx: Ctx): HTMLButtonElement {
  const b = h("button", { class: "btn btn--quiet", type: "button" }, icon("chevron-left"), h("span", {}, tc("console.back.agents")));
  b.addEventListener("click", () => ctx.go("#/"));
  return b;
}

export type BannerKind = "info" | "warn" | "danger";
const ICON: Record<BannerKind, string> = { info: "info", warn: "alert", danger: "alert-octagon" };

export function banner(kind: BannerKind, title: string | null, lines: readonly Child[], opts: { role?: "alert" | "status"; icon?: string; actions?: readonly HTMLElement[] } = {}): HTMLElement {
  const body = h("div", { class: "banner__body" }, title ? h("p", { class: "banner__title" }, title) : null, ...lines.map((l) => (typeof l === "string" ? h("p", { class: "banner__text" }, l) : l)));
  if (opts.actions?.length) body.append(h("div", { class: "banner__actions" }, ...opts.actions));
  return h("div", { class: `banner banner--${kind}`, role: opts.role }, icon(opts.icon ?? ICON[kind], "banner__icon"), body);
}

export function button(text: string, cls = "btn", attrs: Record<string, string> = {}): HTMLButtonElement {
  return h("button", { class: cls, type: "button", ...attrs }, text);
}

/** aria-disabled (not disabled): the control stays focusable and its reason stays readable. */
export function setBusy(b: HTMLButtonElement, busy: boolean, text?: string): void {
  if (busy) b.setAttribute("aria-disabled", "true");
  else b.removeAttribute("aria-disabled");
  if (text !== undefined) b.textContent = text;
}
export const isDisabled = (b: HTMLElement): boolean => b.getAttribute("aria-disabled") === "true";
