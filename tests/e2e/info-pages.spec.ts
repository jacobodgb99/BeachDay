// Info pages (/how-it-works/, /resources/, /guide/) and the links between every page. Each page is fixme only while its entry HTML
// is still the wave-0 stub; it switches on by itself when the owner (Remy) replaces it.
// Rules: header or footer links to the three pages on every page (build plan section 1.3); Resources lists the project's own links
// (https://mcp-api.netlify.app/, /guide/, the GitHub repo); "Back to the forecast" on every landing page (auth-flows rule 6);
// every external link is https with rel noopener noreferrer; D-002 wording holds everywhere.
import { execFileSync } from "node:child_process";
import { expect, test } from "./helpers/fixtures.ts";
import { c } from "./helpers/copy.ts";
import { claimsSafeToSwim } from "./helpers/safety.ts";
import { fixmeWhileStub, type Entry } from "./helpers/ui-state.ts";

const PAGES: { path: string; entry: Entry; name: string }[] = [
  { path: "/", entry: "index.html", name: "forecast" },
  { path: "/how-it-works/", entry: "how-it-works/index.html", name: "how it works" },
  { path: "/resources/", entry: "resources/index.html", name: "resources" },
  { path: "/guide/", entry: "guide/index.html", name: "guide" },
  { path: "/console/", entry: "console/index.html", name: "console" },
];
const INFO = PAGES.filter((p) => ["how-it-works", "resources", "guide"].some((s) => p.path.includes(s)));

/** The project's own repo, from this checkout's git remote (so the test follows the repo, not a hard-coded owner). */
function repoUrl(): RegExp {
  try {
    const raw = execFileSync("git", ["remote", "get-url", "origin"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const m = /github\.com[:/]([^/]+)\/([^/.\s]+?)(?:\.git)?$/.exec(raw);
    if (m) return new RegExp(`^https://github\\.com/${m[1]}/${m[2]}/?$`, "i");
  } catch { /* no git here: fall back to any repo link */ }
  return /^https:\/\/github\.com\/[^/]+\/[^/]+\/?$/i;
}

for (const p of PAGES) {
  test.describe(`${p.name} page (${p.path})`, () => {
    test.beforeEach(() => fixmeWhileStub(p.entry, "Remy"));

    test("it is a real page: lang, a title, one h1, a main landmark", async ({ page }) => {
      await page.goto(p.path);
      expect(await page.locator("html").getAttribute("lang")).toBe("en");
      expect((await page.title()).length).toBeGreaterThan(3);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(page.getByRole("main")).toHaveCount(1);
    });

    test("header or footer links to How it works, Resources and the Setup guide, in the same place on every page (SC 3.2.6)", async ({ page }) => {
      await page.goto(p.path);
      const nav = page.locator("header, footer, nav");
      for (const key of ["footer.howItWorks", "footer.resources", "footer.guide"]) {
        const link = nav.getByRole("link", { name: c(key), exact: true }).first();
        await expect(link, `${p.path} -> ${c(key)}`).toBeVisible();
      }
      await expect(nav.getByRole("link", { name: "How it works", exact: true }).first()).toHaveAttribute("href", /\/how-it-works\/?$/);
      await expect(nav.getByRole("link", { name: c("footer.resources"), exact: true }).first()).toHaveAttribute("href", /\/resources\/?$/);
      await expect(nav.getByRole("link", { name: c("footer.guide"), exact: true }).first()).toHaveAttribute("href", /\/guide\/?$/);
    });

    test("every external link is https and opens safely; no page claims it is safe to swim (D-002)", async ({ page }) => {
      await page.goto(p.path);
      const links = await page.locator("a[href]").evaluateAll((as) => as.map((a) => ({ href: (a as HTMLAnchorElement).href, target: a.getAttribute("target"), rel: a.getAttribute("rel") ?? "", text: a.textContent ?? "" })));
      const origin = new URL(page.url()).origin;
      for (const l of links.filter((x) => new URL(x.href).origin !== origin && /^https?:/.test(x.href))) {
        expect(new URL(l.href).protocol, l.href).toBe("https:");
        if (l.target === "_blank") expect(l.rel, l.href).toMatch(/noopener/);
        expect(l.rel, l.href).toMatch(/noreferrer/);
      }
      expect(claimsSafeToSwim(await page.locator("body").innerText())).toBe(false);
    });
  });
}

for (const p of INFO) {
  test.describe(`${p.name}: landing page rules`, () => {
    test.beforeEach(() => fixmeWhileStub(p.entry, "Remy"));
    test(`has Back to the forecast (the installed app has no browser Back button)`, async ({ page }) => {
      await page.goto(p.path);
      const back = page.getByRole("link", { name: c("nav.backToForecast"), exact: true }).first();
      await expect(back).toBeVisible();
      await expect(back).toHaveAttribute("href", "/");
    });
  });
}

test.describe("resources page contents", () => {
  test.beforeEach(() => fixmeWhileStub("resources/index.html", "Remy"));

  test("lists the MCP API site, the setup guide and the GitHub repository", async ({ page }) => {
    await page.goto("/resources/");
    const hrefs = await page.locator("a[href]").evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
    expect(hrefs).toContain("https://mcp-api.netlify.app/");
    expect(hrefs.some((h) => new URL(h).pathname === "/guide/" || new URL(h).pathname === "/guide")).toBe(true);
    expect(hrefs.some((h) => repoUrl().test(h)), "a link to this project's GitHub repo").toBe(true);
  });

  test("lists the official sources the project relies on, each as a link with a name", async ({ page }) => {
    await page.goto("/resources/");
    // Wren adds Playwright, Vitest and Vite links to Resources; they are asserted below only once they exist, so the list can grow.
    for (const host of ["open-meteo.com", "weather.gov", "netlify.com", "supabase.com"]) {
      await expect(page.locator(`a[href*="${host}"]`).first(), host).toBeVisible();
    }
    for (const host of ["playwright.dev", "vitest.dev", "vite.dev"]) {
      const n = await page.locator(`a[href*="${host}"]`).count();
      if (n > 0) await expect(page.locator(`a[href*="${host}"]`).first(), host).toBeVisible(); // present: it must be visible
    }
    // A link needs a name a person can read: not a bare URL, not "click here".
    const names = await page.getByRole("main").getByRole("link").allInnerTexts();
    for (const n of names) expect(n.trim(), "link text").not.toMatch(/^(https?:\/\/|click here$|here$)/i);
  });
});

test.describe("how it works and the guide say the right things", () => {
  test("how it works explains the score, credits Open-Meteo and never promises safety", async ({ page }) => {
    fixmeWhileStub("how-it-works/index.html", "Remy");
    await page.goto("/how-it-works/");
    const text = await page.getByRole("main").innerText();
    expect(text).toMatch(/Open-Meteo/);
    expect(text).toMatch(/rip current/i);
    expect(claimsSafeToSwim(text)).toBe(false);
    await expect(page.getByRole("link", { name: "Official rip current forecast (National Weather Service)" }).first()).toBeVisible();
  });

  test("the guide has steps: at least three headings or an ordered list", async ({ page }) => {
    fixmeWhileStub("guide/index.html", "Remy");
    await page.goto("/guide/");
    const steps = (await page.getByRole("main").getByRole("heading", { level: 2 }).count()) + (await page.getByRole("main").locator("ol > li").count());
    expect(steps).toBeGreaterThanOrEqual(3);
  });
});
