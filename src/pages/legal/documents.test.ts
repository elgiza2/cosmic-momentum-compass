import { describe, expect, it } from "vitest";
import { LEGAL_DOCS, documentHead, type LegalSlug } from "./documents";

const S = (slug: LegalSlug) => LEGAL_DOCS[slug];

describe("LEGAL_DOCS", () => {
  it("has exactly the eight company/legal documents", () => {
    expect(Object.keys(LEGAL_DOCS).sort()).toEqual([
      "about", "contact", "cookies", "privacy", "refund", "security", "subscription-terms", "terms",
    ]);
  });

  it.each([
    ["about", "About Ceyo"],
    ["contact", "Contact"],
    ["terms", "Terms of Service"],
    ["privacy", "Privacy Policy"],
    ["subscription-terms", "Subscription Terms"],
    ["cookies", "Cookies & Local Storage"],
    ["security", "Security"],
    ["refund", "Refund Policy"],
  ])("%s is titled %s", (slug, title) => {
    expect(S(slug as LegalSlug).title).toBe(title);
  });

  it("every document has a non-empty description and markdown source", () => {
    for (const [slug, doc] of Object.entries(LEGAL_DOCS)) {
      expect(doc.description.trim().length, slug).toBeGreaterThan(20);
      expect(doc.source.trim().length, slug).toBeGreaterThan(100);
    }
    // Most descriptions name the operator; cookies and subscription-terms do not.
    for (const slug of ["about", "contact", "terms", "privacy", "security"]) {
      expect(LEGAL_DOCS[slug as LegalSlug].description).toContain("Megsy LLC");
    }
    expect(LEGAL_DOCS.cookies.description).not.toContain("Megsy LLC");
    expect(LEGAL_DOCS["subscription-terms"].description).not.toContain("Megsy LLC");
  });

  it("every source mentions Ceyo or Megsy", () => {
    for (const [slug, doc] of Object.entries(LEGAL_DOCS)) {
      expect(/Ceyo|Megsy/.test(doc.source), slug).toBe(true);
    }
  });

  it("terms cover AI output and account responsibilities", () => {
    expect(S("terms").description).toContain("AI output");
    expect(S("terms").source).toContain("Ceyo");
  });

  it("privacy covers conversations and recordings", () => {
    expect(S("privacy").description).toContain("conversations");
    expect(S("privacy").description).toContain("recordings");
  });

  it("subscription terms cover renewals and cancellations", () => {
    expect(S("subscription-terms").description).toContain("renewals");
    expect(S("subscription-terms").description).toContain("cancellations");
  });

  it("every document uses the one support email, hello@ceyo.si", () => {
    for (const [slug, doc] of Object.entries(LEGAL_DOCS)) {
      const emails = doc.source.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [];
      expect(emails.length, slug).toBeGreaterThan(0);
      expect([...new Set(emails.map((e) => e.toLowerCase()))], slug).toEqual(["hello@ceyo.si"]);
    }
  });

  it("every document carries its last-updated date", () => {
    for (const [slug, doc] of Object.entries(LEGAL_DOCS)) {
      // Subscription terms changed Dec 26, 2026 (per-tier intro ladder);
      // refund policy page added Dec 24, 2026 (same refund text, own page).
      const date = slug === "subscription-terms" ? "December 26, 2026" : slug === "refund" ? "December 24, 2026" : "December 22, 2026";
      expect(doc.source, slug).toContain(`_Last updated: ${date}_`);
    }
  });

  it("privacy Android permissions match the current manifest", () => {
    const privacy = S("privacy").source;
    for (const permission of ["microphone", "camera", "notifications", "photo/file picker"]) {
      expect(privacy.toLowerCase()).toContain(permission);
    }
    expect(privacy).toContain("Not requested:** contacts, calendar, location");
    expect(privacy).toContain("cannot record your screen");
  });

  it("subscription terms explain cancelling and refunds in plain words", () => {
    const terms = S("subscription-terms").source;
    expect(terms).toContain("Cancelling — in plain words");
    expect(terms).toContain("Refunds — in plain words");
    // Honest manual path: no automatic refund is claimed, requests go
    // by email to hello@ceyo.si with receipt details.
    expect(terms).toContain("no automatic refund and no in-app refund button");
    expect(terms).toContain("reviewed manually by email");
    expect(terms).toContain("does not guarantee a refund");
    expect(terms).toContain("receipt or transaction reference");
    expect(terms).toContain("does **not** cancel a renewing subscription");
    expect(terms).toContain("not on Google Play");
    // Monthly intro ladder, no free trial, yearly/gift not discounted.
    expect(terms).toContain("Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36");
    expect(terms).toContain("EGP 3,500, EGP 10,500 and EGP 21,000 a year");
    expect(terms).toContain("regular monthly price from month four");
    expect(terms).toContain("Yearly plans and gift cards are not discounted");
    expect(terms).not.toMatch(/7-day|free trial/i);
  });

  it("terms set honest Android APK / iOS expectations", () => {
    const terms = S("terms").source;
    expect(terms).toContain("direct APK download");
    expect(terms).toContain("not currently on Google Play");
    expect(terms).toContain("no iOS app today");
  });

  it("cookies notice requires consent before optional tracking", () => {
    const cookies = S("cookies").source;
    expect(cookies).toContain("do **not** load until you press **Accept**");
    expect(cookies).toContain("never treated as consent");
  });
});

describe("documentHead", () => {
  it.each(Object.keys(LEGAL_DOCS) as LegalSlug[])("builds full SEO head for %s", (slug) => {
    const head = documentHead(slug);
    const doc = S(slug);
    const title = `${doc.title} — Ceyo · Megsy LLC`;
    const byName = (name: string) => head.meta.find((m: any) => m.name === name);
    const byProp = (prop: string) => head.meta.find((m: any) => m.property === prop);
    expect(head.meta.find((m: any) => m.title)).toEqual({ title });
    expect(byName("description")).toEqual({ name: "description", content: doc.description });
    expect(byProp("og:title")).toEqual({ property: "og:title", content: title });
    expect(byProp("og:description")).toEqual({ property: "og:description", content: doc.description });
    expect(byProp("og:type")).toEqual({ property: "og:type", content: "website" });
    expect(byProp("og:image")).toEqual({ property: "og:image", content: "https://ceyo.si/og-image.jpg" });
    expect(byProp("og:image:width")).toEqual({ property: "og:image:width", content: "1200" });
    expect(byProp("og:image:height")).toEqual({ property: "og:image:height", content: "630" });
    expect(byName("twitter:card")).toEqual({ name: "twitter:card", content: "summary_large_image" });
    expect(byName("twitter:title")).toEqual({ name: "twitter:title", content: title });
    expect(byName("twitter:description")).toEqual({ name: "twitter:description", content: doc.description });
    expect(byName("twitter:image")).toEqual({ name: "twitter:image", content: "https://ceyo.si/og-image.jpg" });
    expect(byProp("og:url")).toEqual({ property: "og:url", content: `https://ceyo.si/${slug}` });
    expect(head.links).toEqual([{ rel: "canonical", href: `https://ceyo.si/${slug}` }]);
    expect(head.meta).toHaveLength(13);
  });
});
