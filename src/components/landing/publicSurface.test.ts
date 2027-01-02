import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildLandingHtml } from "./buildLanding";
import { compareIndex } from "@/components/compare/buildCompare";
import { GUIDE_PAGES, guidePage } from "@/components/guides/buildGuide";
import { cleanCountryData, pricingText, INTRO_LADDER_TEXT, type CountryData } from "@/components/countries/shared";
import { footerPanels } from "@/components/countries/footerPanels";

const appLink = (p: string) => `https://web.ceyo.si${p}`;
const read = (p: string) => readFileSync(p, "utf8");

describe("llms.txt / llms-full.txt (AI-facing public copy)", () => {
  it.each(["public/llms.txt", "public/llms-full.txt"])("%s keeps prices, intro ladder and honest claims", (f) => {
    const t = read(f);
    expect(t.startsWith("# Ceyo")).toBe(true);
    expect(t).toContain("ceyo.si");
    for (const price of ["$20", "$60", "$120", "EGP 350"]) expect(t).toContain(price);
    expect(t).toContain("Monthly intro pricing: Plus $1/$2/$6, Pro $5/$10/$18 and Ultra $10/$20/$36 for months one to three, then the regular price from month four");
    expect(t).not.toMatch(/7-day|free trial|try Plus free/i);
    expect(t).toContain("https://ceyo.si/guides");
    expect(t).toContain("https://ceyo.si/pricing");
    // Country numbers must match the code: 195 country pages
    // (COUNTRY_PAGES), only 22 curated markets indexable
    // (INDEXABLE_COUNTRY_CODES); the rest are noindex / out of sitemap.
    expect(t).toContain("195 country pages");
    expect(t).toContain("22 curated markets are indexable");
    expect(t).toContain("noindex");
    expect(t).not.toContain("pages for 22 markets");
    expect(t).not.toMatch(/3-day|three-day|1,000\+|own (cloud )?computer|separate computer|phone calls?|video calls?|crypto wallet|App Store/i);
    expect(t).not.toMatch(/\d[\d,]*\s*tokens/i);
    // No duplicated platform sentence back to back (intro + FAQ may each mention it once).
    expect(t).not.toContain("on iPhone, open web.ceyo.si in your browser. A Windows app");
    expect(t).not.toContain("writes and runs code");
    // Refund frozen Dec 28, 2026: manual case-by-case by email, no
    // automatic/14-day guarantee; Kashier only, no Stripe/Dodo offer.
    expect(t).toContain("Refunds are reviewed manually, case by case, by email at hello@ceyo.si; there is no automatic refund.");
    expect(t).not.toMatch(/14-day|14 day|money-back|Stripe|Dodo/i);
    expect(t).toContain("not on Google Play yet");
  });
  it("refund policy + subscription terms: one manual version, hello@ceyo.si", () => {
    for (const f of ["src/content/refund-policy.md", "src/content/subscription-terms.md"]) {
      const t = read(f);
      expect(t, f).toContain("reviewed manually by email");
      expect(t, f).toContain("hello@ceyo.si");
      expect(t, f).not.toMatch(/14-day|14 day|money-back|support@ceyo\.si/i);
    }
    expect(read("src/content/refund-policy.md")).toContain("Last updated: December 24, 2026");
  });
});

describe("landing accessibility chrome", () => {
  it("English: skip link element, labelled nav, 44px header CTA", () => {
    const html = buildLandingHtml({ lang: "en", appLink, seo: { origin: "https://ceyo.si", path: "/" } });
    expect(html).toContain('<a class="skip-link" href="#top">Skip to content</a>');
    expect(html).toContain('aria-label="Sections"');
    expect(html).toContain(".btn.small{height:44px");
    expect(html).toContain("width:max(.95em,44px)");
    expect(html).not.toContain("--tri-muted:#777");
    expect(html).not.toContain("{{skipToContent}}");
  });
  it("Arabic: RTL with Arabic skip/nav/download labels, no English chrome", () => {
    const html = buildLandingHtml({ lang: "ar", appLink, seo: { origin: "https://ceyo.si", path: "/ar" } });
    expect(html).toContain('<html lang="ar" dir="rtl">');
    expect(html).toContain("تخطي إلى المحتوى");
    expect(html).toContain('aria-label="الأقسام"');
    expect(html).toContain("تطبيق أندرويد");
    expect(html).not.toContain('aria-label="Sections"');
    expect(html).not.toContain("Download Ceyo for Android");
  });
});

describe("compare and guides heads / touch targets", () => {
  it("compare ships the official icon set and 44px nav/footer links", () => {
    const html = compareIndex("https://ceyo.si");
    expect(html).toContain("/favicon.ico?v=ceyo-official-2");
    expect(html).toContain("/app-icon-192.png?v=ceyo-official-2");
    expect(html).toContain("footer .grid a{display:flex;align-items:center;min-height:44px");
    expect(html).toContain(".nav nav a{display:inline-flex;align-items:center;min-height:44px}");
  });
  it("guides ship the official icon set, 44px links and AA accent colours", () => {
    const html = guidePage(GUIDE_PAGES[0], "https://ceyo.si");
    expect(html).toContain("/favicon.ico?v=ceyo-official-2");
    expect(html).toContain("min-height:44px");
    const src = read("src/components/guides/buildGuide.ts");
    expect(src).not.toContain("#e63e12"); // paper accent was 3.91:1 on paper
    expect(src).not.toContain("#b35c00"); // sand accent was 4.46:1 on paper
  });
});

describe("country pages: no dead brand links, no intro ladder at pricing", () => {
  it.each(["evolve", "halden", "nectarline", "orvante", "petalyx", "tidewell", "velia"])(
    "%s design has no href=\"#\" placeholder link",
    (name) => {
      expect(read(`src/components/countries/designs/${name}.ts`)).not.toContain('href="#"');
    },
  );
  it("footer country links are 44px tall", () => {
    expect(footerPanels({})).toContain(".fp-c{display:flex;align-items:center;gap:10px;min-height:44px");
  });
  it("pricingText carries no intro ladder in any translated language", () => {
    for (const lang of Object.keys(INTRO_LADDER_TEXT)) expect(pricingText(lang)).not.toMatch(/\$1(?![0-9])|(?<![0-9])1 \$|US\$ 1(?![0-9])/);
  });
  it("cleanCountryData leaves the local pricing body ladder-free and idempotent", () => {
    const base = JSON.parse(read("src/components/countries/data/fr.json")) as CountryData;
    const cleaned = cleanCountryData(base);
    expect(cleaned.ui.pricingBody).not.toMatch(/Start for \$1|Commencez pour/);
    // Idempotent: cleaning twice changes nothing.
    expect(cleanCountryData(cleaned).ui.pricingBody).toBe(cleaned.ui.pricingBody);
  });
});
