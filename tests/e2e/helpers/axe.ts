// axe-core in the e2e run (doc 05 section 2, skill accessibility-testing). Tags: WCAG 2.0 A/AA, 2.1 A/AA, 2.2 AA.
// Gate: zero serious or critical violations. Moderate and minor ones are listed as test annotations so they stay visible; set
// BD_AXE_STRICT=1 to fail on any violation (what example 04 does). axe passing is necessary, not sufficient: the manual passes
// (keyboard, VoiceOver, TalkBack, zoom) are in device-release-testing.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

export const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] as const;

/** "rule (impact): n node(s): <first three targets>" so a failure says which elements, not only how many. */
const describe = (v: { id: string; impact?: string | null; nodes: { target: unknown; failureSummary?: string }[] }) =>
  `${v.id} (${v.impact ?? "n/a"}): ${v.nodes.length} node(s): ${v.nodes.slice(0, 3).map((n) => JSON.stringify(n.target)).join(", ")}${v.nodes[0]?.failureSummary ? ` | ${v.nodes[0].failureSummary.replace(/\s+/g, " ").slice(0, 200)}` : ""}`;

export async function expectNoAxeViolations(page: Page, label: string, scope?: string): Promise<void> {
  // @axe-core/playwright resolves its own copy of playwright-core, whose Page type differs only in version: same object at runtime.
  let builder = new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]["page"] }).withTags([...AXE_TAGS]);
  if (scope) builder = builder.include(scope);
  // A fade-in or slide (sheet, banner) in progress blends colours and gives false contrast failures: scan the settled screen.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)))).catch(() => undefined);
  const { violations } = await builder.analyze();
  const strict = process.env.BD_AXE_STRICT === "1";
  const blocking = violations.filter((v) => strict || v.impact === "serious" || v.impact === "critical");
  for (const v of violations.filter((x) => !blocking.includes(x))) {
    test.info().annotations.push({ type: "axe-minor", description: `${label}: ${describe(v)}` });
  }
  expect(blocking.map(describe), `axe on "${label}"`).toEqual([]);
}
