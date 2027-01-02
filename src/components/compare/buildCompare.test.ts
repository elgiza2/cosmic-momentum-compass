/** Depth guard for the /compare pages (Dec 2026 core-update readiness):
 * the update rewards pages that answer longer, more complex questions, so
 * every comparison must carry a real "what changes" section and 8 FAQs. */
import { describe, it, expect } from "vitest";
import { comparePage, compareIndex } from "./buildCompare";
import { TOOLS } from "./tools";
import { CLEAN_PAGES } from "./cleanPages";

const CLEAN_SLUGS = new Set(Object.keys(CLEAN_PAGES));

const strip = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/<style[\s\S]*?<\/style>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

describe("compare pages", () => {
  it("every tool page answers complex questions in depth", () => {
    // The rebuilt clean pages carry approved draft copy (short answer,
    // table, illustrative workflow, pricing, FAQ) instead of the template.
    for (const t of TOOLS.filter((x) => !CLEAN_SLUGS.has(x.slug))) {
      const html = comparePage(t, "https://ceyo.si");
      const words = strip(html).split(" ").filter(Boolean).length;
      expect(words).toBeGreaterThanOrEqual(700);
      expect((html.match(/<details>/g) || []).length).toBeGreaterThanOrEqual(8);
      expect(html).toContain("What actually changes if you switch");
      expect(html).toContain("FAQPage");
    }
  });

  it("the rebuilt clean pages carry complete draft sections", () => {
    for (const slug of CLEAN_SLUGS) {
      const t = TOOLS.find((x) => x.slug === slug)!;
      const html = comparePage(t, "https://ceyo.si");
      const words = strip(html).split(" ").filter(Boolean).length;
      expect(words, slug).toBeGreaterThanOrEqual(350);
      expect(html, slug).toContain("Same job, twice (illustrative workflow)");
      expect(html, slug).toContain("When " + t.name + " is better");
      expect((html.match(/<details>/g) || []).length).toBeGreaterThanOrEqual(4);
      expect(html, slug).toContain("FAQPage");
    }
  });

  it("titles and descriptions are unique", () => {
    const titles = new Set<string>();
    const descs = new Set<string>();
    for (const t of TOOLS) {
      const html = comparePage(t, "https://ceyo.si");
      const title = html.match(/<title>(.*?)<\/title>/)![1];
      const desc = html.match(/<meta name="description" content="(.*?)">/)![1];
      expect(titles.has(title)).toBe(false);
      titles.add(title);
      expect(descs.has(desc)).toBe(false);
      descs.add(desc);
    }
  });

  it("index guides the choice", () => {
    expect(compareIndex("https://ceyo.si")).toContain("How to choose");
  });

  it("no stale trial or token copy, canonical + OG alt on ceyo.si", () => {
    for (const t of TOOLS) {
      const html = comparePage(t, "https://ceyo.si");
      expect(html).not.toMatch(/3-day|three-day|7-day|free trial|\btokens?\b|1,000,000/i);
      expect(html).toContain(`rel="canonical" href="https://ceyo.si/compare/${t.slug}"`);
      expect(html).toContain('property="og:image" content="https://ceyo.si/og-image.jpg"');
      expect(html).toContain('property="og:image:alt"');
      expect(html).toContain('name="twitter:image:alt"');
    }
    expect(compareIndex("https://ceyo.si")).not.toMatch(/3-day|three-day|7-day|free trial|\btokens?\b/i);
  });
});
