// Tiny DOM helpers. Strings become text nodes (textContent), never HTML. The HTML-string APIs are not used anywhere in src/ui.
import iconsUrl from "./assets/icons.svg?no-inline";

export type Child = Node | string | null | undefined | false;
export type AttrValue = string | number | boolean | null | undefined;
export type Attrs = Readonly<Record<string, AttrValue>>;

const SVG_NS = "http://www.w3.org/2000/svg";

/** Only same-site paths, fragments and https links may reach an href. Everything else throws. */
export function safeHref(value: string): string {
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  if (value.startsWith("#")) return value;
  try {
    if (new URL(value).protocol === "https:") return value;
  } catch {
    // fall through
  }
  throw new Error(`unsafe href: ${value}`);
}

/** Event handlers, inline style, srcdoc and formaction never come through `h()`. setAttribute lowercases names on HTML elements, so the check does too. */
export function isForbiddenAttribute(name: string): boolean {
  const n = name.trim().toLowerCase();
  return n.startsWith("on") || n === "style" || n === "srcdoc" || n === "formaction";
}

function apply(el: Element, attrs: Attrs): void {
  for (const [name, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (isForbiddenAttribute(name)) throw new Error(`attribute not allowed: ${name}`);
    if (name === "href") {
      el.setAttribute(name, safeHref(String(value)));
      continue;
    }
    el.setAttribute(name, value === true ? "" : String(value));
  }
}

function append(el: Element, children: readonly (Child | readonly Child[])[]): void {
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Child | readonly Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  apply(el, attrs);
  append(el, children);
  return el;
}

export function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Child | readonly Child[])[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  apply(el, attrs);
  append(el, children);
  return el;
}

/** Decorative icon from the sprite (src/ui/assets/icons.svg). Put the meaning in text next to it or in the control's aria-label. */
export function icon(name: string, extraClass = ""): SVGSVGElement {
  const svg = svgEl("svg", { class: extraClass ? `icon ${extraClass}` : "icon", "aria-hidden": "true", focusable: "false" });
  const use = svgEl("use", { href: `${iconsUrl}#i-${name}` });
  svg.append(use);
  return svg;
}

export function clear(el: Element): void {
  el.replaceChildren();
}

let uid = 0;
export const nextId = (prefix: string): string => `${prefix}-${++uid}`;

/** Wrap file names, variables and paths in <code>, as DOM nodes, never as HTML. */
const CODE_RE = /(\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b|netlify\.toml|localStorage|public\.profiles|supabase\/migrations|src\/auth|\/console\/|\/auth\/(?:callback|confirm)|\.well-known\/jwks\.json)/g;
export function withCode(text: string): Node[] {
  const out: Node[] = [];
  let last = 0;
  for (const m of text.matchAll(CODE_RE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(document.createTextNode(text.slice(last, at)));
    out.push(h("code", {}, m[0]));
    last = at + m[0].length;
  }
  if (last < text.length) out.push(document.createTextNode(text.slice(last)));
  return out;
}
