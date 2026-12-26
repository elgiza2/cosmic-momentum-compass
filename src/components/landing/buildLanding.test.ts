import { describe, expect, it } from "vitest";
import { LANDING_EXTRA, buildLandingHtml } from "./buildLanding";
import { country } from "./localePages";

const appLink = (p: string) => `https://app.ceyo.si${p}`;

describe("LANDING_EXTRA", () => {
  it("has English and Arabic extras", () => {
    expect(Object.keys(LANDING_EXTRA).sort()).toEqual(["ar", "en"]);
  });
  it("English extra has pricing copy and plan prices", () => {
    expect(LANDING_EXTRA.en.plansTitle).toBe("Plans for your next project");
    expect(LANDING_EXTRA.en.plansBody).not.toContain("50,000");
    expect(LANDING_EXTRA.en.note).toContain("Prices in USD");
  });
  it("Arabic extra is translated", () => {
    expect(LANDING_EXTRA.ar.plansTitle).toBe("باقات لمشروعك الجاي");
    expect(LANDING_EXTRA.ar.month).toBe("/شهريًا");
  });
  it.each(["plansTitle", "plansBody", "note", "month", "yearly", "monthly", "choose", "pricingEyebrow", "pricingBody", "inCountry", "countryBody", "title", "pricingTitle", "countryTitle", "desc", "elsewhere", "languages", "pricingMenu"])(
    "extra key %s exists in both languages",
    (k) => {
      expect(LANDING_EXTRA.en[k as keyof typeof LANDING_EXTRA.en].length).toBeGreaterThan(0);
      expect(LANDING_EXTRA.ar[k as keyof typeof LANDING_EXTRA.ar].length).toBeGreaterThan(0);
    },
  );
});

describe("buildLandingHtml", () => {
  it("renders a full HTML page in English", () => {
    const html = buildLandingHtml({ lang: "en", appLink });
    expect(html).toContain("<html lang=\"en\" dir=\"ltr\">");
    expect(html).toContain("Ceyo — Personal AI Agents That Do Whole Projects");
    expect(html).toContain("Start with Ceyo");
  });
  it("renders Arabic with rtl direction", () => {
    const html = buildLandingHtml({ lang: "ar", appLink });
    expect(html).toContain("<html lang=\"ar\" dir=\"rtl\">");
    expect(html).toContain("ابدأ مع Ceyo");
    expect(html).toContain("fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic");
  });
  it("fixed header never covers anchored sections on mobile", () => {
    const html = buildLandingHtml({ lang: "en", appLink });
    expect(html).toContain("html{scroll-padding-top:76px}");
    expect(html).toContain("section[id]{scroll-margin-top:76px}");
    for (const price of ["$22", "$72", "$144"]) expect(html).not.toContain(price);
  });
  it("includes all three plan prices", () => {
    const html = buildLandingHtml({ lang: "en", appLink });
    expect(html).toContain("$20");
    expect(html).toContain("$60");
    expect(html).toContain("$120");
    expect(html).toContain("Plus");
    expect(html).toContain("Pro");
    expect(html).toContain("Ultra");
  });
  it("includes the English story rows and FAQs", () => {
    const html = buildLandingHtml({ lang: "en", appLink });
    expect(html).toContain("A cloud workspace for real work");
    expect(html).not.toContain("own computer");
    expect(html).toContain("What is Ceyo?");
  });
  it("pricing mode clears the hero eyebrow and moves pricing first", () => {
    const html = buildLandingHtml({ lang: "en", appLink, mode: "pricing" });
    expect(html).toContain("Ceyo Pricing — Plans and free plan");
    expect(html).not.toContain("Much more than an AI agent");
  });
  it("country mode adds the local section with the landmark photo", () => {
    const html = buildLandingHtml({ lang: "en", appLink, country: country("eg")! });
    expect(html).toContain("Ceyo in Egypt");
    expect(html).toContain("country-eg.jpg");
    expect(html).toContain("Giza pyramid complex");
    expect(html).toContain("Cairo");
  });
  it("country mode in Arabic uses the Arabic profile", () => {
    const html = buildLandingHtml({ lang: "ar", appLink, country: country("eg")! });
    expect(html).toContain("القاهرة");
    expect(html).toContain("Giza pyramid complex");
  });
  it("unknown country code falls back to the generic page", () => {
    const html = buildLandingHtml({ lang: "en", appLink, country: country("zz") as never });
    expect(html).toContain("Start with Ceyo");
  });
  it("seo mode adds canonical, og:image and JSON-LD", () => {
    const html = buildLandingHtml({
      lang: "en", appLink,
      seo: { origin: "https://ceyo.si", path: "/countries/egypt", alternates: [{ hreflang: "ar", path: "/ar" }] },
      country: country("eg")!,
    });
    expect(html).toContain('rel="canonical" href="https://ceyo.si/countries/egypt"');
    expect(html).toContain("https://ceyo.si/__l5e/assets-v1/");
    expect(html).toContain("application/ld+json");
    expect(html).toContain('hreflang="ar"');
  });
  it("links the Start CTA to Welcome before signup, keeping the plan", () => {
    const html = buildLandingHtml({ lang: "en", appLink });
    expect(html).toContain("https://app.ceyo.si/welcome");
    expect(html).toContain("https://app.ceyo.si/welcome?plan=plus&amp;interval=monthly");
    expect(html).not.toContain("/auth?mode=signup");
  });
  it("falls back to English copy for an unknown language", () => {
    const html = buildLandingHtml({ lang: "xx" as never, appLink });
    expect(html).toContain("Free to start, no card");
    expect(html).toContain("Start with Ceyo");
  });
  it("renders the Spanish locale from LANDING_I18N", () => {
    const html = buildLandingHtml({ lang: "es" as never, appLink });
    expect(html).toContain("Empieza con Ceyo");
  });
});

describe("Egypt landing pricing (EGP 350)", () => {
  it("Egypt country page states 350/1050/2100 EGP in cards, intro and FAQ", () => {
    const html = buildLandingHtml({ lang: "ar", appLink, country: country("eg")!, seo: { origin: "https://ceyo.si", path: "/ar/egypt" } });
    expect(html).toContain("350 جنيه");
    expect(html).toContain("1050 جنيه");
    expect(html).toContain("2100 جنيه");
    expect(html).not.toContain("20 دولار");
    expect(html).toContain('"lowPrice":350');
    expect(html).toContain('"priceCurrency":"EGP"');
  });
  it("main pricing page still shows USD with the Egypt monthly+annual note", () => {
    const html = buildLandingHtml({ lang: "en", appLink, mode: "pricing", seo: { origin: "https://ceyo.si", path: "/pricing" } });
    expect(html).toContain("$20");
    expect(html).toContain("EGP 350/month or EGP 3,500/year");
    expect(html).toContain("EGP 1,050/month or EGP 10,500/year");
    expect(html).toContain("EGP 2,100/month or EGP 21,000/year");
    // JSON-LD lowPrice matches the visible Plus $1 intro month one, not regular $20.
    expect(html).toContain('"lowPrice":1');
    expect(html).toContain('"highPrice":120');
    expect(html).not.toContain('"lowPrice":20');
  });
  it("pricing shows the per-tier intro ladder, cancel anytime and honest tier limits", () => {
    const html = buildLandingHtml({ lang: "en", appLink, mode: "pricing" });
    expect(html).toContain("Monthly intro pricing by plan for months one to three — Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36 — then the regular price from month four");
    expect(html).not.toMatch(/7-day|free trial|try Plus free/i);
    expect(html).toContain("Cancel anytime");
    expect(html).toContain("no fixed bot limit");
    expect(html).toContain("120 browser minutes a month");
    expect(html).toContain("300 browser minutes a month");
    expect(html).toContain("600 browser minutes a month");
    expect(html).toContain("only Ultra raises the daily usage allowance");
    expect(html).not.toMatch(/\d[.,]\d{3}\s*(?:tokens|token)/i);
  });
  it("hero headline and no unproven phone/video/1000+/wallet claims", () => {
    const html = buildLandingHtml({ lang: "en", appLink, mode: "pricing" });
    expect(html).toContain("Fire your chatbot.<br>Hire a crew.");
    expect(html).not.toContain("1,000+");
    expect(html).not.toMatch(/phone calls|video call|crypto wallet|built-in wallet/i);
    // Arabic copy says voice in the app, never phone calls (مكالمات).
    const ar = buildLandingHtml({ lang: "ar", appLink });
    expect(ar).not.toContain("مكالمات");
    expect(ar).toContain("كلام بالصوت");
    expect(ar).toContain("الشهر الرابع");
    expect(ar).not.toContain("7 أيام");
  });
});

describe("pricing difference table", () => {
  it("compares Free/Plus/Pro/Ultra from the catalogue constants", () => {
    const html = buildLandingHtml({ lang: "en", appLink, mode: "pricing" });
    expect(html).toContain("Compare plans");
    expect(html).toContain("1 bot");
    expect(html).toContain("No fixed bot limit");
    // Browser minutes free/plus/pro/ultra from BROWSER_MINUTE_LIMITS.
    for (const m of ["30", "120", "300", "600"]) expect(html).toContain(`<td>${m}</td>`);
    expect(html).toContain("$1 → $2 → $6");
    expect(html).toContain("$5 → $10 → $18");
    expect(html).toContain("$10 → $20 → $36");
    expect(html).toContain("only Ultra raises the daily usage allowance");
    // No token numbers, no unproven claims on the pricing surface.
    expect(html).not.toMatch(/\d{2,3},000 tokens|1,000\+|crypto wallet|phone calls/i);
  });

  it("Egypt country page prices the table in EGP", () => {
    const html = buildLandingHtml({ lang: "en", appLink, mode: "pricing", country: country("eg") });
    expect(html).toContain("EGP 350");
    expect(html).toContain("EGP 1050");
    expect(html).toContain("EGP 2100");
  });

  it("renders the table in Arabic and in an i18n language", () => {
    expect(buildLandingHtml({ lang: "ar", appLink, mode: "pricing" })).toContain("قارن الباقات");
    expect(buildLandingHtml({ lang: "es", appLink, mode: "pricing" })).toContain("Compara los planes");
    expect(buildLandingHtml({ lang: "de", appLink, mode: "pricing" })).toContain("Pläne vergleichen");
  });
});

describe("marketing sections inside the site", () => {
  it("shows the ladder, before/after, execution and Comment CEYO in English", () => {
    const html = buildLandingHtml({ lang: "en", appLink });
    expect(html).toContain("Plus starts at $1. Pro at $5. Ultra at $10.");
    expect(html).toContain("Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36");
    expect(html).toContain("Before and after");
    expect(html).toContain("Real execution, not promises");
    expect(html).toContain("Comment CEYO and start");
    expect(html).toContain("Start Plus for $1");
  });
  it("shows them in Arabic", () => {
    const html = buildLandingHtml({ lang: "ar", appLink });
    expect(html).toContain("Plus يبدأ بدولار");
    expect(html).toContain("قبل وبعد");
    expect(html).toContain("اكتب CEYO وابدأ");
  });
});
