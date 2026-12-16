// F-15 (docs/security/reviews/2026-12-15-build-review.md): the attribute guard in src/ui/dom.ts is case-insensitive and refuses formaction.
import { describe, expect, it } from "vitest";
import { isForbiddenAttribute } from "../../../src/ui/dom.ts";

describe("isForbiddenAttribute", () => {
  it.each(["onclick", "onClick", "ONERROR", "onload", " onfocus", "style", "Style", "srcdoc", "SRCDOC", "formaction", "formAction", "FORMACTION"])("refuses %s", (name) => {
    expect(isForbiddenAttribute(name)).toBe(true);
  });
  it.each(["class", "href", "aria-label", "aria-describedby", "type", "for", "role", "tabindex", "hidden", "viewBox", "pathLength", "stroke-dasharray"])("allows %s", (name) => {
    expect(isForbiddenAttribute(name)).toBe(false);
  });
});
