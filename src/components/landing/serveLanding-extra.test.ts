import { describe, expect, it } from "vitest";
import { landingResponse, langFromRequest, localePageResponse } from "./serveLanding.server";

const req = (url: string) => new Request(url);

describe("landingResponse", () => {
  it("serves the English home page", async () => {
    const res = landingResponse(req("https://ceyo.si/"), { lang: "en", root: true });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    const html = await res.text();
    expect(html).toContain("Ceyo");
    expect(html).toContain('rel="canonical" href="https://ceyo.si/"');
    // hreflang en points at the canonical "/", never the /en duplicate.
    expect(html).toContain('hreflang="en" href="https://ceyo.si/"');
    expect(html).not.toContain('hreflang="en" href="https://ceyo.si/en"');
  });
  it("serves the Arabic page with rtl", async () => {
    const res = landingResponse(req("https://ceyo.si/ar"), { lang: "ar" });
    const html = await res.text();
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('href="https://ceyo.si/ar"');
  });
  it("serves the pricing page", async () => {
    const res = landingResponse(req("https://ceyo.si/pricing"), { lang: "en", mode: "pricing", canonicalPath: "/pricing" });
    const html = await res.text();
    expect(html).toContain("Ceyo Pricing");
    expect(html).toContain("$20");
    // /pricing canonicalises to itself, not to the /en/pricing duplicate.
    expect(html).toContain('rel="canonical" href="https://ceyo.si/pricing"');
    expect(html).toContain('hreflang="en" href="https://ceyo.si/pricing"');
    expect(html).toContain('hreflang="x-default" href="https://ceyo.si/pricing"');
    expect(html).not.toContain('rel="canonical" href="https://ceyo.si/en/pricing"');
  });
  it("serves a country page", async () => {
    const res = landingResponse(req("https://ceyo.si/en/eg"), { lang: "en", countryCode: "eg" });
    const html = await res.text();
    expect(html).toContain("Ceyo in Egypt");
    expect(html).toContain("country-eg.jpg");
  });
  it("appends a valid ref code to signup links", async () => {
    const res = landingResponse(req("https://ceyo.si/?ref=hamza123"), { lang: "en", root: true });
    const html = await res.text();
    expect(html).toContain("ref=hamza123");
    expect(html).toContain("ceyo_ref_visit");
  });
  it("ignores an invalid ref code", async () => {
    const res = landingResponse(req("https://ceyo.si/?ref=%3Cscript%3E"), { lang: "en", root: true });
    const html = await res.text();
    expect(html).not.toContain("ref=%3Cscript%3E");
  });
  it("is publicly cacheable without a ref", () => {
    const res = landingResponse(req("https://ceyo.si/"), { lang: "en", root: true });
    expect(res.headers.get("Cache-Control")).toContain("public");
  });
});

describe("localePageResponse", () => {
  it("serves pricing for the pricing segment", async () => {
    const res = localePageResponse(req("https://ceyo.si/es/pricing"), "es", "pricing");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Ceyo");
  });
  it("redirects /en/pricing to the /pricing canonical, keeping the query", () => {
    const res = localePageResponse(req("https://ceyo.si/en/pricing?ref=hamza123"), "en", "pricing");
    expect(res.status).toBe(301);
    expect(res.headers.get("Location")).toBe("https://ceyo.si/pricing?ref=hamza123");
  });
  it("redirects an old country link to the country page", () => {
    const res = localePageResponse(req("https://ceyo.si/en/eg"), "en", "eg");
    expect(res.status).toBe(301);
    expect(res.headers.get("Location")).toBe("https://ceyo.si/countries/egypt");
  });
  it("returns 404 for an unknown country code", () => {
    const res = localePageResponse(req("https://ceyo.si/en/zz"), "en", "zz");
    expect(res.status).toBe(404);
  });
  it("country lookup is case-insensitive", () => {
    const res = localePageResponse(req("https://ceyo.si/en/EG"), "en", "EG");
    expect(res.status).toBe(301);
  });
});

describe("langFromRequest", () => {
  // Documented behaviour (Dec 7, 2026): Accept-Language no longer switches the
  // landing language; the site always defaults to English.
  it.each([
    "https://ceyo.si/", "https://ceyo.si/ar",
  ])("returns en for %s", (url) => {
    expect(langFromRequest(req(url))).toBe("en");
  });
  it("ignores an Arabic Accept-Language header", () => {
    expect(langFromRequest(new Request("https://ceyo.si/", { headers: { "Accept-Language": "ar-EG,ar;q=0.9" } }))).toBe("en");
  });
});
