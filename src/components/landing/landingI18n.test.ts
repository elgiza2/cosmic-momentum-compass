import { describe, expect, it } from "vitest";
import { LANDING_I18N } from "./landingI18n";
import { LANDING_COPY } from "./landingContent";

const LOCALES = ["es", "ru", "pt", "fr", "zh", "hi", "tr", "de"];

describe("LANDING_I18N", () => {
  it("covers 8 non-English locales", () => {
    expect(Object.keys(LANDING_I18N).sort()).toEqual([...LOCALES].sort());
  });
  it.each(LOCALES.map((l) => [l]))("%s copy has the same text keys as English", (locale) => {
    expect(Object.keys(LANDING_I18N[locale].copy.text).sort()).toEqual(
      Object.keys(LANDING_COPY.en.text).sort(),
    );
  });
  it.each(LOCALES.map((l) => [l]))("%s copy has rows and faqs", (locale) => {
    const copy = LANDING_I18N[locale].copy;
    expect(copy.rows.length).toBeGreaterThan(0);
    expect(copy.faqs.length).toBeGreaterThan(0);
    for (const row of copy.rows) {
      expect(row.title.trim().length).toBeGreaterThan(0);
      expect(row.body.trim().length).toBeGreaterThan(0);
    }
    for (const f of copy.faqs) {
      expect(f.q.trim().length).toBeGreaterThan(0);
      expect(f.a.trim().length).toBeGreaterThan(0);
    }
  });
  it.each(LOCALES.map((l) => [l]))("%s extra has pricing copy", (locale) => {
    const extra = LANDING_I18N[locale].extra;
    expect(extra.plansTitle.trim().length).toBeGreaterThan(0);
    expect(extra.plansBody).not.toContain("50,000");
    expect(extra.title).toContain("Ceyo");
  });
  it.each(LOCALES.map((l) => [l]))("%s pricing copy has no token numbers or 1,000+ claim", (locale) => {
    const { copy, extra } = LANDING_I18N[locale];
    const all = JSON.stringify({ copy, extra });
    // No "1,000+" claim; EGP 21,000/year (Egypt Ultra annual) is a price.
    expect(all).not.toContain("1,000+");
    expect(extra.note).toContain("21,000");
    expect(extra.plansBody).toContain("20");
    // Per-tier ladder is stated, not only Plus prices (Pro ..18, Ultra ..36).
    expect(extra.plansBody).toContain("18");
    expect(extra.plansBody).toContain("36");
    expect(extra.featPlus).toContain("{m}");
    expect(extra.featUltra).toContain("{m}");
  });
  it("Spanish start CTA is translated", () => {
    expect(LANDING_I18N.es.copy.text.startCta).toBe("Empieza con Ceyo");
  });
  it("German hero eyebrow is translated", () => {
    expect(LANDING_I18N.de.copy.text.heroEyebrow.length).toBeGreaterThan(0);
    expect(LANDING_I18N.de.copy.text.heroEyebrow).not.toBe(LANDING_COPY.en.text.heroEyebrow);
  });
  it("every locale names countries", () => {
    for (const locale of LOCALES) {
      expect(Object.keys(LANDING_I18N[locale].countries).length).toBeGreaterThan(0);
    }
  });
});
