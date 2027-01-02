/** Builds the full Ceyo landing document (same design everywhere): main page, pricing and language/country pages. */
import template from "./ceyo-landing.html?raw";
import orbCss from "@/styles/agent.css?raw";
import skyPainting from "@/assets/landing/sky-painting.jpg";
import skyPainting768 from "@/assets/landing/sky-painting-768.webp";
import skyPainting1280 from "@/assets/landing/sky-painting-1280.webp";
import { LANDING_COPY } from "./landingContent";
import type { PageLang as LandingLang } from "./localePages";
import { BROWSER_MINUTE_LIMITS, EGYPT_PLAN_PRICES_EGP, PLAN_PRICES } from "@/lib/payments/plans";
import { LANG_NAMES, PAGE_LANGS, countryName, type Country } from "./localePages";
import { LANDING_I18N } from "./landingI18n";
import { COUNTRY_PROFILES } from "./countryProfiles";
import { footerPanels } from "@/components/countries/footerPanels";
import { MARKETING_I18N } from "./marketingI18n";
import { organizationSchema, websiteSchema } from "@/lib/seo/identity";
import { CLEAN_PAGES } from "@/components/compare/cleanPages";

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const orb = (color: string, size: number, state = "idle") => `<span class="o" data-c="${color}" data-s="${size}" data-st="${state}"></span>`;

export type LandingOptions = {
  lang: LandingLang;
  /** Builds a link into the web app for a path like /welcome (guest Start entry). */
  appLink: (path: string) => string;
  mode?: "home" | "pricing";
  /** Referral invite page: same landing design, inviter + offer copy. */
  invite?: { inviter?: string | null };
  country?: Country;
  /** SEO head for crawlable pages; omitted inside the app's preview frame. */
  seo?: { origin: string; path: string; alternates?: { hreflang: string; path: string }[] };
  /** SEO landing page: same main landing template, content per page+language. */
  seoPage?: { slug: string; title: string; description: string; h1: string; kicker: string;
    lede: string; sections: Array<[string, string]>; faq: Array<[string, string]>;
    links: Array<[string, string]>; pricing: string; ctaLabel: string; ctaUrl: string };
};

type Extra = Record<string, string>;
const egp=(n:number|undefined)=>n===undefined?"":n.toLocaleString("en-US");
export const LANDING_EXTRA: Record<string, Extra> = {
  en: {
    plansTitle: "Plans for your next project",
    plansBody: `Free to start with one bot, no card. Paid plans remove the one-bot limit: Plus $${PLAN_PRICES.plus.monthly}, Pro $${PLAN_PRICES.pro.monthly}, Ultra $${PLAN_PRICES.ultra.monthly} a month — only Ultra raises the daily usage allowance. Cancel anytime. In Arab countries, pay locally through Kashier (in Egypt, by Vodafone Cash or card); everywhere else, payment is processed by Dodo Payments.`,
    featPlus: "More bots and teams, no fixed bot limit · {m} browser minutes a month",
    featPro: "More bots and teams, no fixed bot limit · {m} browser minutes a month",
    featUltra: "More bots and teams, no fixed bot limit · {m} browser minutes a month · Higher daily usage allowance",
    shodiIncluded: "Shodi Plus included free",
    tblTitle: "Compare plans", tblPrice: "Price", tblBots: "Bots", tblOneBot: "1 bot", tblNoBotLimit: "No fixed bot limit",
    tblBrowser: "Browser minutes / month", tblDaily: "Daily usage allowance", tblStandard: "Standard", tblHigher: "Higher", tblShodi: "Shodi Plus included", tblFree: "Free",
    tblNote: "Start for $1. Yearly plans and gift cards are not discounted. Plus and Pro add bots and browser time; only Ultra raises the daily usage allowance.",
    note: "Prices in USD. Start for $1. In Egypt, plans are Plus EGP 350/month or EGP 3,500/year, Pro EGP 1,050/month or EGP 10,500/year and Ultra EGP 2,100/month or EGP 21,000/year, paid locally by card or Vodafone Cash. Every plan is also available yearly. Cancel anytime.",
    month: "/month", yearly: "or ${p}/year, billed annually", monthly: "Billed monthly",
    choose: "Subscribe",
    pricingEyebrow: "Plans and free plan", pricingBody: "See everything Ceyo bots can do and pick a plan. Free to start, no card. Start for $1. Plus $20, Pro $60, Ultra $120 a month. Cancel anytime.",
    inCountry: "Ceyo in {c}",
    countryBody: "Personal AI bots for people and teams in {c}. They browse the web, write code in a cloud workspace and keep working while your phone is off.",
    title: "Ceyo — Personal AI Bots That Do Whole Projects", pricingTitle: "Ceyo Pricing — Plans and free plan",
    countryTitle: "Ceyo in {c} — Personal AI bots and agents",
    desc: "Ceyo personal bots work on complete projects in a cloud workspace, with specialist teams and app connections you approve. Free to start, no card.",
    elsewhere: "Ceyo around the world", languages: "Languages", pricingMenu: "Pricing",
  },
  ar: {
    plansTitle: "باقات لمشروعك الجاي",
    plansBody: `ابدأ مجانًا بروبوت واحد من غير بطاقة. الباقات المدفوعة بتشيل حد الروبوت الواحد: Plus بـ ${PLAN_PRICES.plus.monthly} دولار، وPro بـ ${PLAN_PRICES.pro.monthly} دولار، وUltra بـ ${PLAN_PRICES.ultra.monthly} دولار في الشهر — وUltra بس هي اللي بترفع حد الاستخدام اليومي. الغِ في أي وقت. وكل باقة مدفوعة تشمل شودى Plus مجانًا — حساب واحد للتطبيقين. وفي مصر تدفع محليًا عن طريق Kashier بفودافون كاش أو بالبطاقة.`,
    featPlus: "بوتات وفرق أكتر، من غير حد ثابت لعدد البوتات · {m} دقيقة تصفح في الشهر",
    featPro: "بوتات وفرق أكتر، من غير حد ثابت لعدد البوتات · {m} دقيقة تصفح في الشهر",
    featUltra: "بوتات وفرق أكتر، من غير حد ثابت لعدد البوتات · {m} دقيقة تصفح في الشهر · حد استخدام يومي أعلى",
    shodiIncluded: "يشمل شودى Plus مجانًا",
    tblTitle: "قارن الباقات", tblPrice: "السعر", tblBots: "البوتات", tblOneBot: "بوت واحد", tblNoBotLimit: "من غير حد ثابت لعدد البوتات",
    tblBrowser: "دقائق التصفح / شهر", tblDaily: "حد الاستخدام اليومي", tblStandard: "الأساسي", tblHigher: "أعلى", tblShodi: "يشمل شودى Plus", tblFree: "مجاني",
    tblNote: "ابدأ بدولار واحد. الباقات السنوية وبطاقات الهدايا من غير خصم. Plus وPro بيضيفوا بوتات ووقت تصفح، وUltra بس هي اللي بترفع حد الاستخدام اليومي.",
    note: "الأسعار بالدولار. ابدأ بدولار واحد. وفي مصر Plus بـ350 جنيه في الشهر أو 3,500 في السنة، وPro بـ1,050 في الشهر أو 10,500 في السنة، وUltra بـ2,100 في الشهر أو 21,000 في السنة، وتدفع محليًا بالبطاقة أو فودافون كاش. كل الباقات متاحة كمان باشتراك سنوي. الغِ في أي وقت.",
    month: "/شهريًا", yearly: "أو ${p} في السنة", monthly: "بيتجدد شهريًا",
    choose: "اشترك",
    pricingEyebrow: "الباقات والباقة المجانية", pricingBody: `اتعرف على كل اللي روبوتات Ceyo تقدر تعمله واختار باقتك. ابدأ مجانًا من غير بطاقة. وفي مصر تدفع محليًا عن طريق Kashier بفودافون كاش أو بالبطاقة — Plus بـ${egp(EGYPT_PLAN_PRICES_EGP.plus.monthly)} جنيه، وPro بـ${egp(EGYPT_PLAN_PRICES_EGP.pro.monthly)} جنيه، وUltra بـ${egp(EGYPT_PLAN_PRICES_EGP.ultra.monthly)} جنيه في الشهر. الغِ في أي وقت.`,
    inCountry: "Ceyo في {c}",
    countryBody: "روبوتات ذكاء اصطناعي شخصية للأفراد والفرق في {c}. بتتصفح النت وتكتب كود في مساحة شغل سحابية وتكمل شغلها حتى وموبايلك مقفول.",
    title: "Ceyo — روبوتاتك الشخصية ومجموعاتك", pricingTitle: "أسعار Ceyo — الباقات والباقة المجانية",
    countryTitle: "Ceyo في {c} — روبوتات ووكلاء ذكاء اصطناعي شخصية",
    desc: "روبوتات Ceyo الشخصية بتخلّص مشاريع كاملة في مساحة شغل سحابية، بفرق متخصصة، وربط بتطبيقاتك بموافقتك. ابدأ مجانًا من غير بطاقة.",
    elsewhere: "Ceyo حول العالم", languages: "اللغات", pricingMenu: "الأسعار",
  },
};

const fill = (v: string, k: string, x: string | number) => v.split(`{${k}}`).join(String(x));

/** Translated copy (landingI18n.ts) carries price placeholders, never
 *  handwritten amounts: {egpPlus} is Egypt's fixed Plus price from
 *  plans.ts. Applied to every extra/copy string so no surface can drift
 *  from the catalogue. */
const priceFill = (v: string) => fill(v, "egpPlus", EGYPT_PLAN_PRICES_EGP.plus.monthly ?? "");

export function buildLandingHtml(o: LandingOptions): string {
  const { lang } = o;
  const rawT = LANDING_EXTRA[lang] ?? LANDING_I18N[lang]?.extra ?? LANDING_EXTRA.en;
  const t: Extra = Object.fromEntries(Object.entries(rawT).map(([k, v]) => [k, priceFill(v)]));
  const ar = lang === "ar";
  const rtl = ar;
  const rawCopy = LANDING_COPY[lang as "en" | "ar"] ?? LANDING_I18N[lang]?.copy ?? LANDING_COPY.en;
  const copy = { ...rawCopy, text: Object.fromEntries(Object.entries(rawCopy.text).map(([k, v]) => [k, priceFill(v)])), faqs: rawCopy.faqs.map((f) => ({ q: priceFill(f.q), a: priceFill(f.a) })) };
  const cname = o.country ? countryName(o.country, lang, LANDING_I18N[lang]?.countries) : "";
  // Approved SEO batch (1 Jan 2027): /pricing carries no intro-price copy.
  // Home/country/SEO surfaces keep their existing wording untouched.
  if (o.mode === "pricing" && (ar || lang === "en")) {
    t.tblNote = ar
      ? "\u0627\u0644\u0628\u0627\u0642\u0627\u062a \u0627\u0644\u0633\u0646\u0648\u064a\u0629 \u0648\u0628\u0637\u0627\u0642\u0627\u062a \u0627\u0644\u0647\u062f\u0627\u064a\u0627 \u0645\u0646 \u063a\u064a\u0631 \u062e\u0635\u0645. Plus \u0648Pro \u0628\u064a\u0636\u064a\u0641\u0648\u0627 \u0628\u0648\u062a\u0627\u062a \u0648\u0648\u0642\u062a \u062a\u0635\u0641\u062d\u060c \u0648Ultra \u0628\u0633 \u0647\u064a \u0627\u0644\u0644\u064a \u0628\u062a\u0631\u0641\u0639 \u062d\u062f \u0627\u0644\u0627\u0633\u062a\u062e\u062f\u0627\u0645 \u0627\u0644\u064a\u0648\u0645\u064a."
      : "Yearly plans and gift cards are not discounted. Plus and Pro add bots and browser time; only Ultra raises the daily usage allowance.";
    t.note = ar
      ? `\u0627\u0644\u0623\u0633\u0639\u0627\u0631 \u0628\u0627\u0644\u062f\u0648\u0644\u0627\u0631. \u0648\u0641\u064a \u0645\u0635\u0631 Plus \u0628${egp(EGYPT_PLAN_PRICES_EGP.plus.monthly)} \u062c\u0646\u064a\u0647 \u0641\u064a \u0627\u0644\u0634\u0647\u0631 \u0623\u0648 ${egp(EGYPT_PLAN_PRICES_EGP.plus.yearly)} \u0641\u064a \u0627\u0644\u0633\u0646\u0629\u060c \u0648Pro \u0628${egp(EGYPT_PLAN_PRICES_EGP.pro.monthly)} \u0641\u064a \u0627\u0644\u0634\u0647\u0631 \u0623\u0648 ${egp(EGYPT_PLAN_PRICES_EGP.pro.yearly)} \u0641\u064a \u0627\u0644\u0633\u0646\u0629 \u0648Ultra \u0628${egp(EGYPT_PLAN_PRICES_EGP.ultra.monthly)} \u062c\u0646\u064a\u0647 \u0641\u064a \u0627\u0644\u0634\u0647\u0631 \u0623\u0648 ${egp(EGYPT_PLAN_PRICES_EGP.ultra.yearly)} \u0641\u064a \u0627\u0644\u0633\u0646\u0629\u060c \u0648\u062a\u062f\u0641\u0639 \u0645\u062d\u0644\u064a\u064b\u0627 \u0628\u0627\u0644\u0628\u0637\u0627\u0642\u0629 \u0623\u0648 \u0641\u0648\u062f\u0627\u0641\u0648\u0646 \u0643\u0627\u0634. \u0643\u0644 \u0627\u0644\u0628\u0627\u0642\u0627\u062a \u0645\u062a\u0627\u062d\u0629 \u0643\u0645\u0627\u0646 \u0628\u0627\u0634\u062a\u0631\u0627\u0643 \u0633\u0646\u0648\u064a. \u0627\u0644\u063a\u0650 \u0641\u064a \u0623\u064a \u0648\u0642\u062a.`
      : `Prices in USD. In Egypt, plans are Plus EGP ${egp(EGYPT_PLAN_PRICES_EGP.plus.monthly)}/month or EGP ${egp(EGYPT_PLAN_PRICES_EGP.plus.yearly)}/year, Pro EGP ${egp(EGYPT_PLAN_PRICES_EGP.pro.monthly)}/month or EGP ${egp(EGYPT_PLAN_PRICES_EGP.pro.yearly)}/year and Ultra EGP ${egp(EGYPT_PLAN_PRICES_EGP.ultra.monthly)}/month or EGP ${egp(EGYPT_PLAN_PRICES_EGP.ultra.yearly)}/year, paid locally by card or Vodafone Cash. Every plan is also available yearly. Cancel anytime.`;
    t.pricingBody = ar
      ? t.pricingBody
      : `See everything Ceyo bots can do and pick a plan. Free to start, no card. Plus $${PLAN_PRICES.plus.monthly}, Pro $${PLAN_PRICES.pro.monthly}, Ultra $${PLAN_PRICES.ultra.monthly} a month. Cancel anytime.`;
  }

  if (o.mode === "pricing" && lang !== "en" && lang !== "ar") {
    const stripIntro = (v: string) => v.replace(/^[^.!?\n]*(\$1|1 \$|US\$ ?1)[^.!?\n]*[.!?]\s*/, "");
    t.tblNote = stripIntro(t.tblNote ?? "");
    t.note = stripIntro(t.note ?? "");
    t.pricingBody = stripIntro(t.pricingBody ?? "");
  }
  const values: Record<string, string> = { ...copy.text, skyPainting, skyPaintingWebp768: skyPainting768, skyPaintingWebp1280: skyPainting1280, appUrl: o.appLink("/auth?mode=signup") };
  const home = !o.seoPage && o.mode !== "pricing" && !o.country; // Owner Dec 31: no plan prices on home landing. Pricing/country/SEO carry regular prices, never the ladder.
  // Owner Jan 1, 2027: the homepage Start button reads "Start free, no card"
  // (Arabic: ابدأ مجانًا من غير بطاقة) instead of the $1 wording, and still
  // opens the signup page directly, never the payment box or the Welcome
  // tour. Checkout is only reached from an explicit Subscribe button on a
  // plan card. Invite/pricing/country/SEO surfaces keep their own copy.
  if (home && !o.invite) { values.startCta = ar ? "ابدأ مجانًا من غير بطاقة" : "Start free, no card"; }
  // Accessibility chrome (skip link, nav label, download buttons) in the page
  // language; the i18n copy tables do not carry these keys yet.
  const chrome: Record<string, Record<string, string>> = {
    en: { skipToContent: "Skip to content", sectionsLabel: "Sections", windowsApp: "Windows app", androidApp: "Android app", downloadWindows: "Download Ceyo for Windows 10/11 (EXE installer)", downloadAndroid: "Download Ceyo for Android (APK, not on Google Play yet)" },
    ar: { skipToContent: "تخطي إلى المحتوى", sectionsLabel: "الأقسام", windowsApp: "تطبيق ويندوز", androidApp: "تطبيق أندرويد", downloadWindows: "نزّل Ceyo لويندوز 10/11 (ملف تثبيت EXE)", downloadAndroid: "نزّل Ceyo لأندرويد (APK، مش على Google Play لسه)" },
    es: { skipToContent: "Saltar al contenido", sectionsLabel: "Secciones", windowsApp: "App para Windows", androidApp: "App para Android", downloadWindows: "Descargar Ceyo para Windows 10/11 (instalador EXE)", downloadAndroid: "Descargar Ceyo para Android (APK, aún no está en Google Play)" },
    fr: { skipToContent: "Aller au contenu", sectionsLabel: "Sections", windowsApp: "Application Windows", androidApp: "Application Android", downloadWindows: "Télécharger Ceyo pour Windows 10/11 (installateur EXE)", downloadAndroid: "Télécharger Ceyo pour Android (APK, pas encore sur Google Play)" },
    de: { skipToContent: "Zum Inhalt springen", sectionsLabel: "Bereiche", windowsApp: "Windows-App", androidApp: "Android-App", downloadWindows: "Ceyo für Windows 10/11 herunterladen (EXE-Installer)", downloadAndroid: "Ceyo für Android herunterladen (APK, noch nicht bei Google Play)" },
    pt: { skipToContent: "Pular para o conteúdo", sectionsLabel: "Seções", windowsApp: "App para Windows", androidApp: "App para Android", downloadWindows: "Baixar o Ceyo para Windows 10/11 (instalador EXE)", downloadAndroid: "Baixar o Ceyo para Android (APK, ainda não está no Google Play)" },
    ru: { skipToContent: "Перейти к содержимому", sectionsLabel: "Разделы", windowsApp: "Приложение для Windows", androidApp: "Приложение для Android", downloadWindows: "Скачать Ceyo для Windows 10/11 (установщик EXE)", downloadAndroid: "Скачать Ceyo для Android (APK, пока нет в Google Play)" },
    tr: { skipToContent: "İçeriğe geç", sectionsLabel: "Bölümler", windowsApp: "Windows uygulaması", androidApp: "Android uygulaması", downloadWindows: "Ceyo'yu Windows 10/11 için indir (EXE kurulumu)", downloadAndroid: "Ceyo'yu Android için indir (APK, henüz Google Play'de yok)" },
    hi: { skipToContent: "सामग्री पर जाएं", sectionsLabel: "खंड", windowsApp: "Windows ऐप", androidApp: "Android ऐप", downloadWindows: "Windows 10/11 के लिए Ceyo डाउनलोड करें (EXE इंस्टॉलर)", downloadAndroid: "Android के लिए Ceyo डाउनलोड करें (APK, अभी Google Play पर नहीं है)" },
    zh: { skipToContent: "跳到内容", sectionsLabel: "章节", windowsApp: "Windows 应用", androidApp: "Android 应用", downloadWindows: "下载适用于 Windows 10/11 的 Ceyo（EXE 安装程序）", downloadAndroid: "下载适用于 Android 的 Ceyo（APK，尚未上架 Google Play）" },
  };
  Object.assign(values, chrome[lang] ?? chrome.en);
  if (o.country) { values.heroEyebrow = fill(t.inCountry, "c", cname); values.heroBody = fill(t.countryBody, "c", cname); }
  if (o.invite) {
    // Referral Start (owner Dec 31): normal signup first, never payment
    // immediately. appLink appends ?ref=<code>, and AuthPage honours
    // ?redirect= after signup, landing the new user on Plans/pricing.
    values.appUrl = o.appLink("/auth?mode=signup&redirect=%2Fsettings%2Fplans");
    const who = o.invite.inviter?.trim();
    values.heroEyebrow = who ? (ar ? `${who} دعاك إلى Ceyo` : `${who} invited you to Ceyo`) : (ar ? "أنت مدعو إلى Ceyo" : "You're invited to Ceyo");
    values.heroBody = ar ? "ابدأ بدولار واحد." : "Start for $1.";
    values.ctaTitle = ar ? "ابدأ بدولار واحد" : "Start for $1";
    values.ctaBody = ar ? "اعمل حسابك واختر Plus، وهيتطبق عرض الدعوة على اشتراكك." : "Create your account and choose Plus, and your invite offer applies to your subscription.";
  }
  if (o.mode === "pricing") { values.heroEyebrow = ""; values.heroBody = ar ? `ابدأ مجانًا من غير بطاقة. Plus بـ${PLAN_PRICES.plus.monthly} دولار، وPro بـ${PLAN_PRICES.pro.monthly} دولار، وUltra بـ${PLAN_PRICES.ultra.monthly} دولار في الشهر. الغِ في أي وقت.` : `Free to start, no card. Plus $${PLAN_PRICES.plus.monthly}, Pro $${PLAN_PRICES.pro.monthly}, Ultra $${PLAN_PRICES.ultra.monthly} a month. Cancel anytime.`; }
  if (o.seoPage) {
    values.heroEyebrow = o.seoPage.kicker; values.heroBody = o.seoPage.lede;
    values.startCta = o.seoPage.ctaLabel; values.appUrl = o.seoPage.ctaUrl;
    values.storyTitle = o.seoPage.h1; values.storyIntro = o.seoPage.lede;
    values.ctaTitle = o.seoPage.h1; values.ctaBody = o.seoPage.pricing;
  }
  values.heroEyebrowTag = values.heroEyebrow ? `<p class="eyebrow">${esc(values.heroEyebrow)}</p>` : "";

  const egypt = o.country?.code === "eg";
  const pricing = (["plus", "pro", "ultra"] as const).map((tier) => {
    const p = PLAN_PRICES[tier];
    const eg = EGYPT_PLAN_PRICES_EGP[tier];
    const name = tier[0].toUpperCase() + tier.slice(1);
    const href = o.appLink(`/checkout?tier=${tier}&interval=monthly`); // Subscribe opens the separate checkout page directly (owner Dec 30), never /welcome or a sheet
    const shodi = (t as Extra).shodiIncluded ?? (ar ? "يشمل شودى Plus مجانًا" : "Shodi Plus included free");
    const feat = fill((t as Extra)[`feat${name}`] ?? LANDING_EXTRA.en[`feat${name}`], "m", BROWSER_MINUTE_LIMITS[tier]);
    const price = (cls: string, txt: string) => `<p class="price ${cls}">${esc(txt)}<span>${cls.includes("yearly") ? (ar ? "/سنة" : "/year") : t.month}</span></p>`;
    return `<article class="price-plan" data-tier="${tier}"><h3>${name}</h3>`
      + price("pv pv-global-monthly", `$${p.monthly}`) + price("pv pv-global-yearly", `$${p.yearly}`)
      + price("pv pv-eg-monthly", ar ? `${egp(eg.monthly)} جنيه` : `EGP ${egp(eg.monthly)}`) + price("pv pv-eg-yearly", ar ? `${egp(eg.yearly)} جنيه` : `EGP ${egp(eg.yearly)}`)
      + `<p class="annual">${esc(feat)}</p><a class="btn subscribe-btn" data-tier="${tier}" href="${esc(href)}" aria-label="${esc(t.choose)} — ${name}">${esc(t.choose)}</a></article>`;
  }).join("");
  // Honest difference table from the same catalogue constants as the cards:
  // free is one bot + 30 browser minutes; paid plans remove the bot cap and
  // add browser minutes (120/300/600); only Ultra raises the daily usage
  // allowance. No token numbers, no claim Plus/Pro raise the daily limit.
  const L = (k: string) => (t as Extra)[k] ?? LANDING_EXTRA.en[k];
  const priceCell = (tier: "free" | "plus" | "pro" | "ultra") => {
    if (tier === "free") return esc(L("tblFree"));
    const p = PLAN_PRICES[tier]; const e = EGYPT_PLAN_PRICES_EGP[tier];
    const yr = ar ? "/سنة" : "/year";
    const span = (cls: string, txt: string) => `<span class="pv ${cls}">${esc(txt)}</span>`;
    return span("pv-global-monthly", `$${p.monthly}${t.month}`) + span("pv-global-yearly", `$${p.yearly}${yr}`)
      + span("pv-eg-monthly", ar ? `${egp(e.monthly)} جنيه${t.month}` : `EGP ${egp(e.monthly)}${t.month}`)
      + span("pv-eg-yearly", ar ? `${egp(e.yearly)} جنيه${yr}` : `EGP ${egp(e.yearly)}${yr}`)
      + `<noscript>${esc(egypt ? `EGP ${egp(e.monthly)}${t.month}` : `$${p.monthly}${t.month}`)}</noscript>`;
  };
  const tiers = ["free", "plus", "pro", "ultra"] as const;
  const tierName = (tier: (typeof tiers)[number]) => tier === "free" ? esc(L("tblFree")) : tier[0].toUpperCase() + tier.slice(1);
  const tableRow = (label: string, cells: string[]) =>
    `<tr><th scope="row">${esc(label)}</th>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
  const pricingTable = `<div class="pricing-table-wrap"><table class="pricing-table"><caption>${esc(L("tblTitle"))}</caption><thead><tr><th scope="col"></th>${tiers.map((tier) => `<th scope="col">${tierName(tier)}</th>`).join("")}</tr></thead><tbody>`
    + tableRow(L("tblPrice"), tiers.map(priceCell))
    + tableRow(L("tblBots"), tiers.map((tier) => esc(tier === "free" ? L("tblOneBot") : L("tblNoBotLimit"))))
    + tableRow(L("tblBrowser"), tiers.map((tier) => String(BROWSER_MINUTE_LIMITS[tier])))
    + tableRow(L("tblDaily"), tiers.map((tier) => esc(tier === "ultra" ? L("tblHigher") : L("tblStandard"))))
    
    + `</tbody></table><p class="pricing-table-note">${esc(L("tblNote"))}</p></div>`;
  const rows = (o.seoPage ? o.seoPage.sections.map(([title, body], i) => ({ title, body, color: ["ocean","aurora","mint","ember"][i % 4] })) : copy.rows).map((r) => `<article class="story-row reveal"><h3>${orb(r.color, 34, "hello")}${esc(r.title)}</h3><div><p>${esc(r.body)}</p></div></article>`).join("");
  const colors = ["aurora", "ocean", "mint", "ember", "sun", "rose"];
  // Egypt's page states the fixed local prices everywhere — cards, intro and
  // FAQ (visible + JSON-LD) — never the USD catalogue prices.
  const egyptPlansBody = ar
    ? `ابدأ مجانًا بروبوت واحد من غير بطاقة. في مصر الباقات المدفوعة: Plus بـ${egp(EGYPT_PLAN_PRICES_EGP.plus.monthly)} جنيه، وPro بـ${egp(EGYPT_PLAN_PRICES_EGP.pro.monthly)} جنيه، وUltra بـ${egp(EGYPT_PLAN_PRICES_EGP.ultra.monthly)} جنيه في الشهر — وUltra بس هي اللي بترفع حد الاستخدام اليومي. الغِ في أي وقت. وكل باقة مدفوعة تشمل شودى Plus مجانًا — حساب واحد للتطبيقين.`
    : `Free to start with one bot, no card. In Egypt, paid plans are Plus EGP ${egp(EGYPT_PLAN_PRICES_EGP.plus.monthly)}, Pro EGP ${egp(EGYPT_PLAN_PRICES_EGP.pro.monthly)} and Ultra EGP ${egp(EGYPT_PLAN_PRICES_EGP.ultra.monthly)} a month — only Ultra raises the daily usage allowance. Cancel anytime.`;
  const faqList = (o.seoPage ? o.seoPage.faq.map(([q, a]) => ({ q, a })) : copy.faqs.filter((f) => !/shodi|شودى/i.test(f.q + f.a))).map((f) => egypt && /\$20|20 دولار/.test(f.a) ? { ...f, a: ar ? `أيوه — ابدأ مجانًا بروبوت واحد من غير بطاقة. ابدأ بدولار واحد. في مصر الباقات المدفوعة: Plus بـ${egp(EGYPT_PLAN_PRICES_EGP.plus.monthly)} جنيه، وPro بـ${egp(EGYPT_PLAN_PRICES_EGP.pro.monthly)} جنيه، وUltra بـ${egp(EGYPT_PLAN_PRICES_EGP.ultra.monthly)} جنيه في الشهر. الغِ في أي وقت، وكل باقة مدفوعة تشمل شودى Plus مجانًا كمان.` : `Yes — free to start with one bot, no card needed. Start for $1. In Egypt, paid plans are Plus EGP ${egp(EGYPT_PLAN_PRICES_EGP.plus.monthly)}, Pro EGP ${egp(EGYPT_PLAN_PRICES_EGP.pro.monthly)} and Ultra EGP ${egp(EGYPT_PLAN_PRICES_EGP.ultra.monthly)} a month. Cancel anytime; every paid plan also includes Shodi Plus free.` } : f);
  faqList.push(ar ? { q: "إيه سياسة الاسترداد؟", a: "الاسترداد بيتراجع يدويًا حالة بحالة. ابعت لنا على hello@ceyo.si وهنراجع طلبك، ولو اتوافق عليه بيرجع عن طريق Kashier لنفس وسيلة الدفع (بطاقة أو فودافون كاش)." } : { q: "What is the refund policy?", a: "Refunds are reviewed manually, case by case. Email hello@ceyo.si and we will review your request; approved refunds go back through the original payment provider — Kashier in Arab countries, Dodo Payments everywhere else — to the original payment method (Vodafone Cash or card)." });
  const visibleFaqs = o.seoPage ? faqList : home ? faqList.filter((f) => !/\$\d|EGP|جنيه|download|Android app|Windows|APK|تحميل|أندرويد|ويندوز/i.test(f.q + f.a)) : faqList;
  const faqs = visibleFaqs.map((f, i) => `<details name="faq"><summary>${orb(colors[i % colors.length], 26)}<span class="q">${esc(f.q)}</span></summary><p>${esc(f.a)}</p></details>`).join("");

  values.signInLink = `<a class="btn ghost small" href="${esc(o.appLink("/auth?mode=signin"))}">${ar ? "تسجيل الدخول" : "Sign in"}</a>`;
  values.defaultRegion = egypt ? "eg" : "global";
  values.kashierNote = ar ? "الدفع عن طريق Kashier: في مصر بفودافون كاش أو بالبطاقة بالجنيه، وبره مصر بالدولار وبيظهر المبلغ بالجنيه بالظبط قبل الدفع." : "Payments via Kashier in Arab countries (in Egypt by Vodafone Cash or card in EGP) and via Dodo Payments everywhere else in USD, with the exact EGP amount shown before you pay.";
  values.pricingControls = `<div class="pricing-controls" role="group" aria-label="${ar ? "فترة الاشتراك" : "Billing period"}"><div class="seg" role="group" aria-label="${ar ? "شهري أو سنوي" : "Monthly or yearly"}"><button type="button" data-set-interval="monthly" aria-pressed="true">${ar ? "شهري" : "Monthly"}</button><button type="button" data-set-interval="yearly" aria-pressed="false">${ar ? "سنوي" : "Yearly"}</button></div></div>`;

  let html = template
    .replace("<h1>Ceyo</h1>", o.seoPage ? `<h1 class="hero-title">${esc(o.seoPage.h1)}</h1>` : lang === "en" ? '<h1 class="hero-title">Fire your chatbot.<br>Hire a crew.</h1>' : "<h1>Ceyo</h1>")
    .replace("Plans for your next project", esc(t.plansTitle))
    .replace("Free to start, no card. Paid plans let you add more bots.", esc(o.seoPage ? o.seoPage.pricing : egypt ? egyptPlansBody : t.plansBody))
    .replace(/Prices in USD\. Available checkout methods[^<]*/, esc(t.note))
    .replace(/<a([^>]*)>Pricing<\/a>/g, `<a$1>${esc(t.pricingMenu)}</a>`);

  // Pricing page: plans come right after the hero.
  if (o.mode === "pricing") {
    const m = html.match(/<section class="section band" id="pricing">[\s\S]*?<\/section>\n?/);
    if (m) html = html.replace(m[0], "").replace('<section class="triptych"', `${m[0]}<section class="triptych"`);
  }

  // Country page: landmark photo + local audience and use cases.
  const prof = o.country ? COUNTRY_PROFILES[o.country.code] : undefined;
  if (prof) {
    const L = ar ? prof.ar : prof.en;
    const h = ar ? `Ceyo لـ${L.who} في ${cname}` : `Ceyo for ${L.who.toLowerCase()} in ${cname}`;
    const uses = L.uses.map((u, i) => `<li>${orb(colors[i % colors.length], 26)}<span>${esc(u)}</span></li>`).join("");
    const sec = `<section class="section" id="local"><div class="wrap local-grid reveal"><figure class="local-photo"><img src="${esc(prof.img)}" alt="${esc(cname)}" width="1200" height="630" loading="eager"><figcaption>${esc(L.city)}</figcaption></figure><div><h2>${esc(h)}</h2><ul class="local-uses">${uses}</ul><a class="btn" href="${esc(o.appLink("/auth?mode=signup"))}">${esc(values.startCta ?? "Start")}</a></div></div></section>`;
    html = html.replace('<section class="triptych"', `${sec}<section class="triptych"`);
  }

  // Crawlable links between every language and country page.
  if (o.seo) {
    const block = `<div class="f-links">${footerPanels({ labels: { world: (MARKETING_I18N[lang] ?? MARKETING_I18N.en).footer.world, compare: (MARKETING_I18N[lang] ?? MARKETING_I18N.en).footer.compare, languages: t.languages }, langs: PAGE_LANGS.map((l) => ({ path: l === "en" ? (o.mode === "pricing" ? "/pricing" : "/") : `/${l}${o.mode === "pricing" ? "/pricing" : ""}`, label: LANG_NAMES[l] })) })}</div>`;
    html = html.replace("</div>\n</footer>", `</div>\n${block}</footer>`).replace("</style>", ".f-links{position:relative;z-index:2;display:grid;gap:22px;padding:0 clamp(20px,5vw,64px) 40px}.f-links h3{font-size:13px;font-weight:500;opacity:.7;margin:0 0 10px;text-transform:uppercase;letter-spacing:.05em}.f-links div{display:flex;flex-wrap:wrap;gap:6px 18px}.f-links a{font-size:13px;opacity:.85;display:inline-flex;align-items:center;min-height:44px;padding:6px 0}.f-links a:hover{opacity:1;text-decoration:underline}.local-grid{display:grid;gap:32px;align-items:center}@media(min-width:860px){.local-grid{grid-template-columns:1.1fr 1fr}}.local-photo{margin:0;border-radius:24px;overflow:hidden;background:var(--soft)}.local-photo img{width:100%;height:auto;display:block}.local-photo figcaption{padding:10px 14px;font-size:13px;color:var(--muted)}.local-uses{list-style:none;padding:0;margin:20px 0 24px;display:grid;gap:12px}.local-uses li{display:flex;gap:12px;align-items:center;font-size:17px}</style>");
  }


  // Marketing sections inside the site (Hamza, Dec 23): the $1/$2/$6 ladder
  // as the headline offer, before/after vs a plain chatbot, a real-execution
  // walkthrough, and the Comment CEYO / start-for-$1 call. Large, complete
  // sections in the existing design language; en/ar copy, English fallback
  // for other page languages. Illustrative example, no invented customers.
  const mkt = MARKETING_I18N[lang] ?? MARKETING_I18N.en;
  const baCol = (title: string, items: string[], cls: string) =>
    `<article class="mkt-ba ${cls}"><h3>${esc(title)}</h3><ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul></article>`;
  const marketing = `  <section class="section band mkt" id="before-after"><div class="wrap">
    <div class="story-heading reveal"><h2>${esc(mkt.baTitle)}</h2><p>${esc(mkt.baBody)}</p></div>
    <div class="mkt-grid reveal">${baCol(mkt.before, mkt.beforeItems, "is-before")}${baCol(mkt.after, mkt.afterItems, "is-after")}</div>
  </div></section>
  <section class="section mkt" id="execution"><div class="wrap">
    <div class="story-heading reveal"><h2>${esc(mkt.execTitle)}</h2><p>${esc(mkt.execBody)}</p></div>
    <div class="mkt-steps reveal">${mkt.execSteps.map(([t2, b], i) => `<article class="mkt-exec"><span>${i + 1}</span><h3>${esc(t2)}</h3><p>${esc(b)}</p></article>`).join("")}</div>
  </div></section>
  <section class="section band mkt" id="comment-ceyo"><div class="wrap"><div class="center reveal">
    <h2>${esc(mkt.commentTitle)}</h2><p>${esc(mkt.commentBody)}</p>
    <div class="actions"><a class="btn" href="${esc(o.appLink("/auth?mode=signup"))}">${esc(mkt.commentCta)}</a></div>
  </div></div></section>`;
  const mktCss = ".mkt-ladder{display:flex;align-items:stretch;gap:14px;flex-wrap:wrap;margin-top:8px}.mkt-step{flex:1;min-width:150px;border:1px solid var(--line);border-radius:20px;padding:28px;background:var(--paper)}.mkt-step small{display:block;font-size:14px;color:var(--muted);margin-bottom:10px}.mkt-step strong{font-size:44px;font-weight:500}.mkt-arrow{align-self:center;font-size:24px;color:var(--muted)}[dir=rtl] .mkt-arrow{transform:scaleX(-1)}.mkt-actions{justify-content:flex-start}.mkt-grid{display:grid;grid-template-columns:1fr 1fr;gap:24px}.mkt-ba{border:1px solid var(--line);border-radius:24px;padding:34px;background:var(--paper)}.mkt-ba h3{font-size:25px;font-weight:500;margin-bottom:20px}.mkt-ba ul{list-style:none;padding:0;margin:0;display:grid;gap:14px}.mkt-ba li{font-size:17px;line-height:1.6;color:var(--muted);padding-inline-start:26px;position:relative}.mkt-ba li:before{content:'—';position:absolute;inset-inline-start:0}.mkt-ba.is-after{background:var(--ink);color:var(--on-ink);border-color:var(--ink)}.mkt-ba.is-after li{color:inherit;opacity:.85}.mkt-steps{display:grid;grid-template-columns:repeat(4,1fr);gap:24px}.mkt-exec{border-top:1px solid var(--ink);padding-top:24px}.mkt-exec span{font-size:14px;color:var(--muted)}.mkt-exec h3{font-size:22px;font-weight:500;margin:18px 0 12px}.mkt-exec p{font-size:16px;line-height:1.65;color:var(--muted)}@media(max-width:900px){.mkt-grid,.mkt-steps{grid-template-columns:1fr}.mkt-step strong{font-size:34px}}";
  html = html.replace("</style>", `${mktCss}</style>`)
    .replace('<section class="section" id="faq">', `${marketing}<section class="section" id="faq">`);
  html = html
    .replace(">Research</a>", `>${esc(mkt.footer.research)}</a>`)
    .replace(">Advisors</a>", `>${esc(mkt.footer.advisors)}</a>`)
    .replace(">News</a>", `>${esc(mkt.footer.news)}</a>`)
    .replace(">Subscription &amp; refunds</a>", `>${esc(mkt.footer.subscription)}</a>`)
    .replace(">Cookies</a>", `>${esc(mkt.footer.cookies)}</a>`);
  // /pricing is its own page, not the full homepage: own H1, plan
  // cards/table, FAQ and CTA; drop hero headline, intro-offer and story sections.
  if (o.mode === "pricing") {
    // Bots/groups/work sections are stripped on /pricing: point those
    // nav, hero and footer links at the home page anchors instead of
    // dead in-page #bots/#groups/#work.
    const home = lang === "en" ? "/" : `/${lang}/`;
    html = html.replace(/href="#(bots|groups|work)"/g, `href="${home}#$1"`);
    html = html.replace(/<h1[^>]*>[\s\S]*?<\/h1>/, `<h1 class="hero-title">${esc(t.plansTitle)}</h1>`).replace(`<h2>${esc(t.plansTitle)}</h2>`, `<h2>${esc(t.tblTitle)}</h2>`);
    for (const id of ["offer", "abilities", "before-after", "execution", "comment-ceyo"])
      html = html.replace(new RegExp(`<section[^>]*id="${id}"[\\s\\S]*?</section>\\n?`), "");
    // Approved SEO batch: /pricing links into the six rebuilt comparisons.
    const compareLinks = `<section class="section" id="compare-six"><div class="wrap"><div class="story-heading reveal"><h2>Compare Ceyo with other AI tools</h2><p>Side-by-side comparisons with honest pricing and when each tool is better.</p></div><ul class="local-uses">${Object.values(CLEAN_PAGES).map((cp) => `<li><a href="/compare/${cp.slug}">Ceyo vs ${esc(cp.name)}</a></li>`).join("")}</ul></div></section>`;
    html = html.replace('<section class="section" id="faq">', `${compareLinks}<section class="section" id="faq">`);
    html = html.replace(/<section class="triptych"[\s\S]*?<\/section>\n?/, "");
  }

  if (o.seoPage) {
    // SEO pages: pricing note only, no plan cards/table (ladder stays secret).
    html = html.replace(/<section class="section band" id="pricing">[\s\S]*?<\/section>\n?/, "");
    const linkBlock = `<section class="section"><div class="wrap"><div class="story-heading reveal"><h2>Ceyo</h2></div><ul class="local-uses">${o.seoPage.links.map(([href, label]) => `<li><a href="${esc(href)}">${esc(label)}</a></li>`).join("")}</ul></div></section>`;
    html = html.replace('<section class="cta reveal">', `${linkBlock}<section class="cta reveal">`);
  }
  // Downloads hidden everywhere on the landing (owner, Dec 31).
  html = html.replace(/<a[^>]*href="https:\/\/github\.com\/elgiza2\/ceyo-downloads[^"]*"[^>]*>[\s\S]*?<\/a>/g, "");
  if (home) {
    // Approved first landing: no prices on home. Pricing lives on /pricing.
    html = html.replace(/<section class="section band" id="pricing">[\s\S]*?<\/section>\n?/, "")
      .replace(/<section[^>]*id="offer"[\s\S]*?<\/section>\n?/, "")
      .replace(/<section[^>]*id="comment-ceyo"[\s\S]*?<\/section>\n?/, "")
      .replace('href="#pricing"', `href="${lang === "en" ? "/pricing" : `/${lang}/pricing`}"`);
  }
  html = html
    .replace("{{orbCss}}", `<style>${orbCss}</style>`)
    .replace("{{heroEyebrowTag}}", values.heroEyebrowTag)
    .replace("{{signInLink}}", values.signInLink).replace("{{pricingControls}}", values.pricingControls).replace("{{kashierNote}}", esc(values.kashierNote)).replace("{{defaultRegion}}", values.defaultRegion).replace("{{storyRows}}", rows).replace("{{pricingRows}}", pricing).replace("{{pricingTable}}", pricingTable).replace("{{faqRows}}", faqs)
    .replace(/\{\{(\w+)\}\}/g, (_, k: string) => esc(values[k] ?? ""))
    .replace('<html lang="en">', `<html lang="${lang}" dir="${rtl ? "rtl" : "ltr"}">`);

  const title = o.seoPage ? o.seoPage.title : o.country ? fill(t.countryTitle, "c", cname) : o.mode === "pricing" ? t.pricingTitle : t.title;
  const desc = o.seoPage ? o.seoPage.description : o.mode === "pricing" ? (ar ? `أسعار Ceyo: مجاني (بوت واحد، من غير بطاقة)، Plus بـ${PLAN_PRICES.plus.monthly} دولار في الشهر، Pro بـ${PLAN_PRICES.pro.monthly} دولار، Ultra بـ${PLAN_PRICES.ultra.monthly} دولار. الغِ في أي وقت.` : `Ceyo pricing: Free (1 bot, no card), Plus $${PLAN_PRICES.plus.monthly}/month, Pro $${PLAN_PRICES.pro.monthly}/month, Ultra $${PLAN_PRICES.ultra.monthly}/month. Cancel anytime.`) : t.desc;
  let head = `<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:type" content="website"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}">`;
  if (o.seo) {
    const abs = (p: string) => `${o.seo!.origin}${p}`;
    // Social image: the country landmark photo when there is one, otherwise the 1200x630 social image.
    const ogImage = prof ? abs(prof.img) : `${o.seo.origin}/og-image.jpg`;
    const ogAlt = prof ? `${prof.place}, ${cname}` : "Ceyo — your personal AI bots";
    head += `<meta property="og:site_name" content="Ceyo"><meta property="og:locale" content="${lang === "ar" ? "ar_EG" : "en_US"}"><meta property="og:image" content="${esc(ogImage)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${esc(ogAlt)}"><meta name="twitter:image" content="${esc(ogImage)}"><meta name="twitter:image:alt" content="${esc(ogAlt)}">`;
    head += `<link rel="canonical" href="${esc(abs(o.seo.path))}"><meta property="og:url" content="${esc(abs(o.seo.path))}">`;
    head += (o.seo.alternates || []).map((a) => `<link rel="alternate" hreflang="${a.hreflang}" href="${esc(abs(a.path))}">`).join("");
    // Structured offers mirror visible prices only: "Start for $1" and regular prices. Intro steps are secret.
    const regularOffers = o.country?.code === "eg"
      ? (["plus", "pro", "ultra"] as const).map((tier) => ({ "@type": "Offer", name: `Ceyo ${tier} monthly (Egypt)`, price: EGYPT_PLAN_PRICES_EGP[tier].monthly, priceCurrency: "EGP", availability: "https://schema.org/InStock" }))
      : (["plus", "pro", "ultra"] as const).map((tier) => ({ "@type": "Offer", name: `Ceyo ${tier} monthly`, price: PLAN_PRICES[tier].monthly, priceCurrency: "USD", availability: "https://schema.org/InStock" }));
    const ld = o.seoPage ? [
      organizationSchema(o.seo.origin),
      websiteSchema(o.seo.origin),
      { "@context": "https://schema.org", "@type": "WebPage", name: title, description: desc, url: abs(o.seo.path), inLanguage: lang, isPartOf: { "@id": `${o.seo.origin}/#website` }, publisher: { "@id": `${o.seo.origin}/#organization` } },
      { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqList.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Ceyo", item: abs("/") }, { "@type": "ListItem", position: 2, name: o.seoPage.h1, item: abs(o.seo.path) }] },
    ] : [
      organizationSchema(o.seo.origin),
      websiteSchema(o.seo.origin),
      { "@context": "https://schema.org", "@type": "SoftwareApplication", name: "Ceyo", applicationCategory: "BusinessApplication", operatingSystem: "Web, Android, Windows", inLanguage: lang, description: desc, areaServed: o.country?.en, offers: home ? undefined : { "@type": "AggregateOffer", priceCurrency: o.country?.code === "eg" ? "EGP" : "USD", lowPrice: o.country?.code === "eg" ? EGYPT_PLAN_PRICES_EGP.plus.monthly : PLAN_PRICES.plus.monthly, highPrice: o.country?.code === "eg" ? EGYPT_PLAN_PRICES_EGP.ultra.monthly : PLAN_PRICES.ultra.monthly, offerCount: regularOffers.length, offers: regularOffers } },
      // The FAQ is already visible on the page (details elements above); mirror it as structured data.
      { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: visibleFaqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Ceyo", item: abs("/") }, { "@type": "ListItem", position: 2, name: title, item: abs(o.seo.path) }] },
    ];
    head += ld.map((x) => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, "\\u003c")}</script>`).join("");
  }
  const p12Css = ".pricing-controls{display:flex;gap:12px;flex-wrap:wrap;justify-content:center;margin:0 0 28px}.seg{display:inline-flex;border:1px solid var(--line);border-radius:999px;padding:4px;background:var(--paper)}.seg button{border:0;background:transparent;padding:10px 18px;border-radius:999px;font-size:14px;min-height:44px;color:var(--muted)}.seg button[aria-pressed=true]{background:var(--ink);color:var(--on-ink)}.pv{display:none}#pricing-grid[data-region=global][data-interval=monthly] .pv-global-monthly,#pricing-grid[data-region=global][data-interval=yearly] .pv-global-yearly,#pricing-grid[data-region=eg][data-interval=monthly] .pv-eg-monthly,#pricing-grid[data-region=eg][data-interval=yearly] .pv-eg-yearly{display:block}";
  const p12Js = `<script>(function(){var g=document.getElementById("pricing-grid");if(!g)return;function sync(){document.querySelectorAll(".pricing-table .pv").forEach(function(s){s.style.display=s.classList.contains("pv-"+g.dataset.region+"-"+g.dataset.interval)?"block":"none";});document.querySelectorAll("[data-set-interval]").forEach(function(b){b.setAttribute("aria-pressed",String(b.dataset.setInterval===g.dataset.interval))});document.querySelectorAll(".subscribe-btn").forEach(function(a){try{var u=new URL(a.href);u.searchParams.set("interval",g.dataset.interval);u.searchParams.delete("region");u.pathname="/checkout";if(u.searchParams.get("plan"))u.searchParams.set("tier",u.searchParams.get("plan"));u.searchParams.delete("plan");u.searchParams.delete("start");a.href=u.toString()}catch(e){}})}document.querySelectorAll("[data-set-interval]").forEach(function(b){b.addEventListener("click",function(){g.dataset.interval=b.dataset.setInterval;sync()})});sync()})();</` + `script>`;
  html = html.replace("</style>", p12Css + "</style>").replace("</body>", p12Js + "</body>");
  // Owner Dec 31: header carries no buttons or links on any landing page
  // (home, pricing, country, referral) — brand only.
  html = html.replace(/<nav class="links"[\s\S]*?<\/nav>/, "").replace(/<div class="tools">[\s\S]*?<\/div>(?=<\/div><\/header>)/, "");
  return html.replace("<title>Ceyo</title>", head);
}
