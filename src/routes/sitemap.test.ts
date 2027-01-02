import { describe, expect, it } from "vitest";
import { buildSitemapXml } from "./sitemap[.]xml";
import guidePages from "@/components/guides/pages.json";

describe("sitemap.xml", () => {
  const xml = buildSitemapXml("https://ceyo.si");
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

  it("lists page URLs on the canonical host only", () => {
    expect(locs.length).toBeGreaterThan(100);
    expect(locs).toContain("https://ceyo.si/");
    expect(locs).toContain("https://ceyo.si/pricing");
    expect(locs).toContain("https://ceyo.si/refund");
    // English canonicals are / and /pricing; /en and /en/pricing are
    // duplicates that 301-redirect there and stay out of the sitemap.
    expect(locs).not.toContain("https://ceyo.si/en");
    expect(locs).not.toContain("https://ceyo.si/en/pricing");
    expect(locs).toContain("https://ceyo.si/countries/egypt");
    for (const loc of locs) expect(loc.startsWith("https://ceyo.si/") || loc === "https://ceyo.si/").toBe(true);
  });

  it("contains no .svg or other asset URLs and no image entries", () => {
    expect(xml).not.toContain(".svg");
    expect(xml).not.toContain("image:image");
    expect(xml).not.toContain("xmlns:image");
    for (const loc of locs) expect(loc).not.toMatch(/\.(svg|png|jpe?g|webp|gif|ico)$/i);
  });

  it("keeps thin non-market country pages out", () => {
    const countries = locs.filter((l) => l.includes("/countries/"));
    expect(countries).toHaveLength(22);
    expect(locs).not.toContain("https://ceyo.si/countries/japan");
    expect(locs).not.toContain("https://ceyo.si/countries/vatican-city");
  });

  it("lists every guide in the repo (publishing must not drop guide URLs)", () => {
    const guides = locs.filter((l) => l.includes("/guides/"));
    expect(guides).toHaveLength(guidePages.length);
    for (const g of guidePages) expect(locs).toContain(`https://ceyo.si/guides/${g.slug}`);
  });

  it("lists the 20 SEO topic pages in 10 languages (200 URLs, English unprefixed)", () => {
    const slugs = ["personal-ai-assistant","ai-research-assistant","autonomous-ai-agents-for-projects","ai-agents-for-business","telegram-ai-bot-team","ai-bot-team","ai-agents-for-freelancers","ai-agents-for-founders","ai-project-assistant","ai-automation-assistant","chatgpt-alternative-for-whole-projects","manus-alternative-for-ongoing-projects","openclaw-alternative","always-on-ai-agent","agentic-ai","ai-digital-employee","browser-ai-agent","ai-agent-with-memory","telegram-ai-assistant","ai-agents-2027"];
    let n = 0;
    for (const slug of slugs) {
      expect(locs).toContain(`https://ceyo.si/${slug}`); n++;
      for (const lang of ["ar","es","fr","de","pt","ru","tr","hi","zh"]) { expect(locs).toContain(`https://ceyo.si/${lang}/${slug}`); n++; }
      expect(locs).not.toContain(`https://ceyo.si/en/${slug}`);
    }
    expect(n).toBe(200);
  });

  it("has no duplicate URLs", () => {
    expect(new Set(locs).size).toBe(locs.length);
  });

  // Live sync (22 Dec 2026): live ceyo.si/sitemap.xml held 696 URLs —
  // Dec 24, 2026 SEO pass: -/en/pricing (duplicate of /pricing) +/refund = still 696.
  // Dec 26, 2026: -/en (301 -> /, recorded in
  // docs/seo/sitemap-drop-allowlist.txt) = 695.
  // 600 guides (100/day, 2026-12-17..22, recovered by
  // scripts/seo-sync-live-guides.py) + 95 marketing/doc URLs. Publishing
  // must reproduce that set exactly until a reviewed keep/merge/delete
  // pass records drops in docs/seo/sitemap-drop-allowlist.txt.
  // Dec 31, 2026: +200 SEO topic URLs (20 slugs x 10 languages) = 895.
  // Jan 2, 2027: +7 compare tools (30 -> 37: Lindy, Relevance AI, Genspark,
  // Salesforce Agentforce, NotebookLM, LangGraph, Microsoft Copilot Studio) = 902.
  // Jan 2, 2027 round 2: +6 compare tools (37 -> 43: Gumloop, Botpress,
  // Voiceflow, MindStudio, Dust, Intercom Fin) = 908.
  it("reproduces the synced live sitemap minus /en plus SEO topics and compare batch 2 + batch 3 (908 URLs, 600 guides)", () => {
    expect(guidePages).toHaveLength(600);
    expect(locs).toHaveLength(908);
    const perDay = new Map<string, number>();
    for (const g of guidePages) perDay.set(g.date, (perDay.get(g.date) ?? 0) + 1);
    expect([...perDay.entries()].sort()).toEqual([
      ["2026-12-17", 100],
      ["2026-12-18", 100],
      ["2026-12-19", 100],
      ["2026-12-20", 100],
      ["2026-12-21", 100],
      ["2026-12-22", 100],
    ]);
    // First/last slug of each recovered live batch, as fetched live.
    for (const slug of [
      "ai-agent-trends-for-agency-operations",
      "agentic-ai-trends-for-website-building",
      "ai-agent-trends-for-agency-operations-for-agencies",
      "ai-agent-trends-for-legal-research-for-consultants",
      "ai-agent-trends-for-agency-operations-for-creators",
      "ai-agent-trends-for-legal-research-for-founders",
      "ai-agent-trends-for-agency-operations-for-freelancers",
      "ai-agent-trends-for-legal-research-for-podcasters",
      "ai-agent-trends-for-agency-operations-for-real-estate-agents",
      "ai-agent-trends-for-legal-research-for-small-businesses",
    ])
      expect(locs).toContain(`https://ceyo.si/guides/${slug}`);
  });
});
