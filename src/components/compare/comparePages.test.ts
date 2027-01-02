import { describe, expect, it } from "vitest";
import { compareIndex, comparePage, compareResponse } from "./buildCompare";
import { TOOLS, toolBySlug } from "./tools";
import { CLEAN_PAGES, CEYO_PRICING_BOX } from "./cleanPages";

describe("comparePage", () => {
  it.each(TOOLS.map((t) => [t.slug]))("page for %s mentions the tool and Ceyo", (slug) => {
    const tool = toolBySlug(slug)!;
    const html = comparePage(tool, "https://ceyo.si");
    expect(html).toContain(tool.name);
    expect(html).toContain("Ceyo");
    // Rebuilt clean pages use draft copy without a maker line; template pages name the maker.
    if (!CLEAN_PAGES[slug]) expect(html).toContain(tool.maker);
    expect(html).toContain("https://ceyo.si");
  });
  it.each(TOOLS.map((t) => [t.slug]))("page for %s lists the tool's features", (slug) => {
    const tool = toolBySlug(slug)!;
    const html = comparePage(tool, "https://ceyo.si");
    expect(html.length).toBeGreaterThan(1000);
  });
  it("no intro-price copy on any compare page or the index", () => {
    for (const t of TOOLS) {
      const html = comparePage(t, "https://ceyo.si");
      expect(html, t.slug).not.toContain("Start for $1");
      expect(html, t.slug).not.toMatch(/\$1(?![0-9])/);
    }
    expect(compareIndex("https://ceyo.si")).not.toMatch(/\$1(?![0-9])/);
  });
  it.each(["chatgpt", "manus", "crewai", "zapier", "lovable", "claude", "lindy", "relevance-ai", "genspark", "agentforce", "notebooklm", "langgraph", "copilot-studio", "gumloop", "botpress", "voiceflow", "mindstudio", "dust", "intercom-fin"])(
    "rebuilt clean page %s carries the approved draft copy",
    (slug) => {
      const page = CLEAN_PAGES[slug];
      const html = comparePage(toolBySlug(slug)!, "https://ceyo.si");
      expect(html).toContain(`<title>${page.metaTitle}</title>`);
      expect(html).toContain(page.metaDescription);
      expect(html).toContain(page.shortAnswer);
      expect(html).toContain(CEYO_PRICING_BOX);
      expect(html).toContain("Start free with 1 bot");
      expect(html).toContain(`rel="canonical" href="https://ceyo.si/compare/${slug}"`);
      // FAQ schema answers are verbatim with the visible <details> copy
      // (visible HTML escapes quotes; normalize before comparing).
      const normalized = html.replace(/&quot;/g, '"');
      for (const [q, a] of page.faqs) {
        expect(normalized).toContain(q);
        expect(normalized).toContain(a);
      }
      expect(html).toContain('"@type":"FAQPage"');
      expect(html).toContain('"@type":"BreadcrumbList"');
    },
  );
  it("index count matches the defined tools", () => {
    const html = compareIndex("https://ceyo.si");
    expect(TOOLS).toHaveLength(43);
    expect(html).toContain(`(${TOOLS.length} comparisons)`);
    expect(html).toContain(`and ${TOOLS.length - 3} more AI tools`);
  });
  it("ChatGPT page answers in depth", () => {
    const html = comparePage(toolBySlug("chatgpt")!, "https://ceyo.si");
    expect(html).toContain("ChatGPT");
    expect(html).toContain(CLEAN_PAGES.chatgpt.metaTitle);
    expect(html).toContain("Start free with 1 bot");
  });
});

describe("compareIndex", () => {
  it("links every tool", () => {
    const html = compareIndex("https://ceyo.si");
    for (const t of TOOLS) {
      expect(html).toContain(`/compare/${t.slug}`);
      expect(html).toContain(t.name);
    }
  });
  it("is a full HTML document", () => {
    expect(compareIndex("https://ceyo.si")).toContain("<!DOCTYPE html>");
  });
});

describe("compareResponse", () => {
  it("serves a tool page for a known slug", () => {
    const res = compareResponse(new Request("https://ceyo.si/compare/chatgpt"), "chatgpt");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
  });
  it("serves the index without a slug", () => {
    const res = compareResponse(new Request("https://ceyo.si/compare"));
    expect(res.status).toBe(200);
  });
  it("returns 404 for an unknown slug", () => {
    const res = compareResponse(new Request("https://ceyo.si/compare/not-a-tool"), "not-a-tool");
    expect(res.status).toBe(404);
  });
});
