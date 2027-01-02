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
    expect(html).toContain("Ceyo — Personal AI Bots That Do Whole Projects");
    expect(html).toContain(">Start free, no card</a>");
  });
  it("renders Arabic with rtl direction", () => {
    const html = buildLandingHtml({ lang: "ar", appLink });
    expect(html).toContain("<html lang=\"ar\" dir=\"rtl\">");
    expect(html).toContain(">ابدأ مجانًا من غير بطاقة</a>");
    expect(html).toContain("family=IBM+Plex+Sans+Arabic");
  });
  it("home shows no plan prices and no downloads", () => {
    const html = buildLandingHtml({ lang: "en", appLink });
    expect(html).not.toContain("$20");
    expect(html).not.toContain("$60");
    expect(html).not.toContain("$120");
    expect(html).not.toContain("ceyo-downloads");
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
  it("country mode adds the local section with a real bundled photo", () => {
    const html = buildLandingHtml({ lang: "en", appLink, country: country("eg")! });
    expect(html).toContain("Ceyo in Egypt");
    expect(html).toContain("sky-hero.webp");
    expect(html).toContain("/brand/sky-hero.webp");
    expect(html).toContain("Cairo");
  });
  it("country mode in Arabic uses the Arabic profile", () => {
    const html = buildLandingHtml({ lang: "ar", appLink, country: country("eg")! });
    expect(html).toContain("القاهرة");
    expect(html).toContain("/brand/sky-hero.webp");
  });
  it("unknown country code falls back to the generic page", () => {
    const html = buildLandingHtml({ lang: "en", appLink, country: country("zz") as never });
    expect(html).toContain("Fire your chatbot.");
    expect(html).toContain('content="Ceyo personal bots work on complete projects in a cloud workspace, with specialist teams and app connections you approve. Free to start, no card."');
  });
  it("seo mode adds canonical, og:image and JSON-LD", () => {
    const html = buildLandingHtml({
      lang: "en", appLink,
      seo: { origin: "https://ceyo.si", path: "/countries/egypt", alternates: [{ hreflang: "ar", path: "/ar" }] },
      country: country("eg")!,
    });
    expect(html).toContain('rel="canonical" href="https://ceyo.si/countries/egypt"');
    expect(html).toContain("https://ceyo.si/brand/sky-hero.webp");
    expect(html).toContain("application/ld+json");
    expect(html).toContain('hreflang="ar"');
  });
  it("Start free, no card opens signup directly, never payment or Welcome", () => {
    const html = buildLandingHtml({ lang: "en", appLink });
    expect(html).toContain('href="https://app.ceyo.si/auth?mode=signup">Start free, no card</a>');
    expect(html).not.toContain('>Start for $1</a>');
    expect(html).not.toContain('href="https://app.ceyo.si/checkout');
    const ar = buildLandingHtml({ lang: "ar", appLink });
    expect(ar).toContain('href="https://app.ceyo.si/auth?mode=signup">ابدأ مجانًا من غير بطاقة</a>');
    expect(ar).not.toContain('>ابدأ بدولار</a>');
    expect(ar).not.toContain('href="https://app.ceyo.si/checkout');
  });
  it("falls back to English copy for an unknown language", () => {
    const html = buildLandingHtml({ lang: "xx" as never, appLink });
    expect(html).toContain("Free to start, no card");
    expect(html).toContain(">Start free, no card</a>");
  });
  it("renders the Spanish locale from LANDING_I18N", () => {
    const html = buildLandingHtml({ lang: "es" as never, appLink });
    expect(html).toContain(">Start free, no card</a>");
  });
});

describe("Egypt landing pricing (EGP 350)", () => {
  it("Egypt country page states 350/1050/2100 EGP in cards, intro and FAQ", () => {
    const html = buildLandingHtml({ lang: "ar", appLink, country: country("eg")!, seo: { origin: "https://ceyo.si", path: "/ar/egypt" } });
    expect(html).toContain("350 جنيه");
    expect(html).toContain("1,050 جنيه");
    expect(html).toContain("2,100 جنيه");
    expect(html).not.toContain("20 دولار");
    expect(html).toContain('"lowPrice":350');
    expect(html).toContain('"priceCurrency":"EGP"');
  });
  it("pricing page does not rewrite the region from /api/public/geo", () => {
    const html = buildLandingHtml({ lang: "en", appLink, mode: "pricing" });
    expect(html).not.toContain("/api/public/geo");
  });
  it("styled landing nav and footer include Docs", () => {
    const html = buildLandingHtml({ lang: "en", appLink, mode: "pricing" });
    expect(html).toContain('href="/docs"');
    expect(html).toMatch(/Docs/);
  });
  it("main pricing page still shows USD with the Egypt 350 note", () => {
    const html = buildLandingHtml({ lang: "en", appLink, mode: "pricing", seo: { origin: "https://ceyo.si", path: "/pricing" } });
    expect(html).toContain("$20");
    expect(html).toContain("Plus EGP 350/month");
    expect(html).not.toContain("from month four");
    expect(html).not.toMatch(/\d+k tokens|tokens\/day|messages\/day/i);
    // Approved SEO batch: /pricing schema mirrors the visible regular prices.
    expect(html).toContain('"lowPrice":20');
    expect(html).toContain('"highPrice":120');
    expect(html).not.toContain('"lowPrice":1,');
  });
  it("pricing carries no intro-price copy, no ladder explanation, cancel anytime and honest tier limits", () => {
    const html = buildLandingHtml({ lang: "en", appLink, mode: "pricing" });
    expect(html).not.toContain("Start for $1");
    expect(html).not.toMatch(/\$1(?![0-9])/);
    expect(html).toContain("Free to start, no card");
    expect(html).toContain("Plus $20");
    for (const slug of ["chatgpt", "manus", "crewai", "zapier", "lovable", "claude"])
      expect(html).toContain(`href="/compare/${slug}"`);
    expect(html).not.toMatch(/\$1\/\$2\/\$6|months one to three|from month four|first month[^<]{0,40}one dollar/);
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
    const html = buildLandingHtml({ lang: "en", appLink });
    expect(html).toContain("Fire your chatbot.<br>Hire a crew.");
    expect(html).not.toContain("1,000+");
    expect(html).not.toMatch(/phone calls|video call|crypto wallet|built-in wallet/i);
    // Arabic copy says voice in the app, never phone calls (مكالمات).
    const ar = buildLandingHtml({ lang: "ar", appLink });
    expect(ar).not.toContain("مكالمات");
    expect(ar).toContain("كلام بالصوت");
    expect(ar).not.toContain("الشهر الرابع");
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
    expect(html).not.toContain("$1 → $2 → $6");
    expect(html).toContain("only Ultra raises the daily usage allowance");
    // No token numbers, no unproven claims on the pricing surface.
    expect(html).not.toMatch(/\d{2,3},000 tokens|1,000\+|crypto wallet|phone calls/i);
  });

  it("Egypt country page prices the table in EGP", () => {
    const html = buildLandingHtml({ lang: "en", appLink, mode: "pricing", country: country("eg") });
    expect(html).toContain("EGP 350");
    expect(html).toContain("EGP 1,050");
    expect(html).toContain("EGP 2,100");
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
    expect(html).not.toContain("Plus $1/$2/$6");
    expect(html).toContain("Before and after");
    expect(html).toContain("Real execution, not promises");
    expect(html).not.toContain("Comment CEYO and start");
    expect(html).toContain(">Start free, no card</a>");
  });
  it("shows them in Arabic", () => {
    const html = buildLandingHtml({ lang: "ar", appLink });
    expect(html).not.toContain("Plus بـ1/2/6");
    expect(html).toContain("قبل وبعد");
    expect(html).not.toContain("اكتب CEYO وابدأ");
  });
});

describe("mobile header (external QA Dec 27)", () => {
  it("header carries no buttons or links (owner Dec 31)", () => {
    const html = buildLandingHtml({ lang: "en", appLink });
    expect(html).not.toContain('class="nav-pricing"');
    expect(html).toContain(">Start free, no card</a>");
  });
});

describe("pricing page independence (Dec 28)", () => {
  it("is not the full homepage and shows Egypt annual EGP", () => {
    const html = buildLandingHtml({ lang: "en", appLink, mode: "pricing" });
    expect(html).not.toContain('id="abilities"');
    expect(html).not.toContain('id="before-after"');
    expect(html).not.toContain('class="triptych"');
    expect(html).toContain('id="pricing"');
    expect(html).toContain("EGP 3,500/year");
    expect(html).toContain("EGP 10,500/year");
    expect(html).toContain("EGP 21,000/year");
    // Own page: pricing H1, no homepage hero headline, no intro-offer
    // section repeating the ladder paragraph.
    expect(html).toContain('<h1 class="hero-title">Plans for your next project</h1>');
    expect(html).not.toContain("Fire your chatbot.");
    expect(html).not.toContain('id="offer"');
    const visible = html.replace(/<head>[\s\S]*?<\/head>/, "").replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, "");
    // Visible: plans paragraph + FAQ answer only (meta/JSON-LD excluded).
    expect(visible).not.toContain("Monthly intro pricing");
  });
  it("home keeps the story sections and one headline", () => {
    const html = buildLandingHtml({ lang: "en", appLink });
    expect(html).toContain('id="abilities"');
    expect(html).toContain("Fire your chatbot.<br>Hire a crew.");
  });
});

describe("pricing unification guards (Dec 28)", () => {
  it("no .99/Max pricing, Egypt annual shown, one H1", () => {
    const html = buildLandingHtml({ lang: "en", appLink });
    expect(html).not.toMatch(/19\.99|59\.99|99\.99/);
    expect(html).not.toContain("EGP 3,500/10,500/21,000");
    expect(html).toContain("Fire your chatbot.<br>Hire a crew.");
    expect(html).not.toContain("Your own bots. Your own groups.");
  });
});

describe("referral invite landing (Dec 31)", () => {
  it("same landing design with inviter and $1 offer", () => {
    const html = buildLandingHtml({ lang: "en", appLink: (p) => `${p}${p.includes("?") ? "&" : "?"}ref=gello`, invite: { inviter: "Hamza" } });
    expect(html).toContain("Hamza invited you to Ceyo");
    expect(html).toContain("Start for $1");
    expect(html).toContain("ref=gello");
    expect(html).toContain('id="abilities"');
    expect(html).not.toContain("ceyo-downloads");
  });
  it("Start goes to normal signup with the code, then Plans — not payment", () => {
    const html = buildLandingHtml({ lang: "en", appLink: (p) => `${p}${p.includes("?") ? "&" : "?"}ref=gello`, invite: { inviter: "Hamza" } });
    expect(html).toContain("/auth?mode=signup&amp;redirect=%2Fsettings%2Fplans&amp;ref=gello");
    expect(html).not.toContain('href="/checkout');
    // Header stays brand-only and the ladder explanation stays removed.
    expect(html).not.toContain('class="links"');
    expect(html).not.toMatch(/\$1\/\$2\/\$6|Month two|Month three/);
  });
});
