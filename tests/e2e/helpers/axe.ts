// axe-core in the e2e run (doc 05 section 2, skill accessibility-testing). Tags: WCAG 2.0 A/AA, 2.1 A/AA, 2.2 AA.
// Gate: zero serious or critical violations. Moderate and minor ones are listed as test annotations so they stay visible; set
// BD_AXE_STRICT=1 to fail on any violation (what example 04 does). axe passing is necessary, not sufficient: the manual passes
// (keyboard, VoiceOver, TalkBack, zoom) are in device-release-testing.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

export const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] as const;

const describe = (v: { id: string; impact?: string | null; nodes: unknown[] }) => `${v.id} (${v.impact ?? "n/a"}): ${v.nodes.length} node(s)`;

export async function expectNoAxeViolations(page: Page, label: string, scope?: string): Promise<void> {
  // @axe-core/playwright resolves its own copy of playwright-core, whose Page type differs only in version: same object at runtime.
  let builder = new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]["page"] }).withTags([...AXE_TAGS]);
  if (scope) builder = builder.include(scope);
  const { violations } = await builder.analyze();
  const strict = process.env.BD_AXE_STRICT === "1";
  const blocking = violations.filter((v) => strict || v.impact === "serious" || v.impact === "critical");
  for (const v of violations.filter((x) => !blocking.includes(x))) {
    test.info().annotations.push({ type: "axe-minor", description: `${label}: ${describe(v)}` });
  }
  expect(blocking.map(describe), `axe on "${label}"`).toEqual([]);
}
