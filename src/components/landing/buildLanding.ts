/** Builds the full Ceyo landing document (same design everywhere): main page, pricing and language/country pages. */
import template from "./ceyo-landing.html?raw";
import orbCss from "@/styles/agent.css?raw";
import skyPainting from "@/assets/landing/sky-painting.jpg";
import { LANDING_COPY } from "./landingContent";
import type { PageLang as LandingLang } from "./localePages";
import { BROWSER_MINUTE_LIMITS, EGYPT_PLAN_PRICES_EGP, INTRO_LADDER_USD, PLAN_PRICES } from "@/lib/payments/plans";
import { LANG_NAMES, PAGE_LANGS, countryName, type Country } from "./localePages";
import { LANDING_I18N } from "./landingI18n";
import { COUNTRY_PROFILES } from "./countryProfiles";
import { footerPanels } from "@/components/countries/footerPanels";

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const orb = (color: string, size: number, state = "idle") => `<span class="o" data-c="${color}" data-s="${size}" data-st="${state}"></span>`;

export type LandingOptions = {
  lang: LandingLang;
  /** Builds a link into the web app for a path like /welcome (guest Start entry). */
  appLink: (path: string) => string;
  mode?: "home" | "pricing";
  country?: Country;
  /** SEO head for crawlable pages; omitted inside the app's preview frame. */
  seo?: { origin: string; path: string; alternates?: { hreflang: string; path: string }[] };
};

type Extra = Record<string, string>;
export const LANDING_EXTRA: Record<string, Extra> = {
  en: {
    plansTitle: "Plans for your next project",
    plansBody: `Free to start with one bot, no card. Paid plans remove the one-bot limit: Plus $${PLAN_PRICES.plus.monthly}, Pro $${PLAN_PRICES.pro.monthly}, Ultra $${PLAN_PRICES.ultra.monthly} a month — only Ultra raises the daily usage allowance. Monthly plans are $${INTRO_LADDER_USD[0]} for month one, $${INTRO_LADDER_USD[1]} for month two and $${INTRO_LADDER_USD[2]} for month three, then the regular price from month four. Cancel anytime. Every paid plan includes Shodi Plus free — one account, both apps. In Egypt, pay locally by card or Vodafone Cash.`,
    featPlus: "More bots and teams, no fixed bot limit · {m} browser minutes a month",
    featPro: "More bots and teams, no fixed bot limit · {m} browser minutes a month",
    featUltra: "More bots and teams, no fixed bot limit · {m} browser minutes a month · Higher daily usage allowance",
    shodiIncluded: "Shodi Plus included free",
    tblTitle: "Compare plans", tblPrice: "Price", tblBots: "Bots", tblOneBot: "1 bot", tblNoBotLimit: "No fixed bot limit",
    tblBrowser: "Browser minutes / month", tblDaily: "Daily usage allowance", tblStandard: "Standard", tblHigher: "Higher",
    tblIntro: "Intro pricing", tblIntroPlus: `$${INTRO_LADDER_USD[0]} → $${INTRO_LADDER_USD[1]} → $${INTRO_LADDER_USD[2]}*`, tblShodi: "Shodi Plus included", tblFree: "Free",
    tblNote: `*Monthly intro pricing on any monthly plan: $${INTRO_LADDER_USD[0]} for month one, $${INTRO_LADDER_USD[1]} for month two and $${INTRO_LADDER_USD[2]} for month three, then the regular price from month four; web checkout charges the EGP equivalent of the current step, shown before you pay. Yearly plans and gift cards are not discounted. Plus and Pro add bots and browser time; only Ultra raises the daily usage allowance.`,
    note: `Prices in USD. In Egypt, Plus is EGP ${EGYPT_PLAN_PRICES_EGP.plus.monthly}/month, Pro EGP ${EGYPT_PLAN_PRICES_EGP.pro.monthly}/month and Ultra EGP ${EGYPT_PLAN_PRICES_EGP.ultra.monthly}/month from month four, paid locally by card or Vodafone Cash; monthly intro pricing is $${INTRO_LADDER_USD[0]} for month one, $${INTRO_LADDER_USD[1]} for month two and $${INTRO_LADDER_USD[2]} for month three, then the regular price from month four, charged as the EGP equivalent of the current step and shown before you pay. Every plan is also available yearly, without the intro discount. Cancel anytime.`,
    month: "/month", yearly: "or ${p}/year, billed annually", monthly: "Billed monthly",
    choose: "Start free",
    pricingEyebrow: "Plans and free plan", pricingBody: `See everything Ceyo bots can do and pick a plan. Free to start, no card. Monthly plans are $${INTRO_LADDER_USD[0]} for month one, $${INTRO_LADDER_USD[1]} for month two and $${INTRO_LADDER_USD[2]} for month three, then the regular price from month four. In Egypt, pay locally by card or Vodafone Cash — Plus EGP ${EGYPT_PLAN_PRICES_EGP.plus.monthly}, Pro EGP ${EGYPT_PLAN_PRICES_EGP.pro.monthly} and Ultra EGP ${EGYPT_PLAN_PRICES_EGP.ultra.monthly} a month from month four. Cancel anytime.`,
    inCountry: "Ceyo in {c}",
    countryBody: "Personal AI bots for people and teams in {c}. They browse the web, write code in a cloud workspace and keep working while your phone is off.",
    title: "Ceyo — Personal AI Agents That Do Whole Projects", pricingTitle: "Ceyo Pricing — Plans and free plan",
    countryTitle: "Ceyo in {c} — Personal AI bots and agents",
    desc: "Ceyo personal bots work on complete projects in a cloud workspace, with specialist teams and app connections you approve. Free to start, no card.",
    elsewhere: "Ceyo around the world", languages: "Languages", pricingMenu: "Pricing",
  },
  ar: {
    plansTitle: "باقات لمشروعك الجاي",
    plansBody: `ابدأ مجانًا بروبوت واحد من غير بطاقة. الباقات المدفوعة بتشيل حد الروبوت الواحد: Plus بـ ${PLAN_PRICES.plus.monthly} دولار، وPro بـ ${PLAN_PRICES.pro.monthly} دولار، وUltra بـ ${PLAN_PRICES.ultra.monthly} دولار في الشهر — وUltra بس هي اللي بترفع حد الاستخدام اليومي. الباقات الشهرية بـ${INTRO_LADDER_USD[0]} دولار في الشهر الأول، و${INTRO_LADDER_USD[1]} دولار في الشهر الثاني، و${INTRO_LADDER_USD[2]} دولار في الشهر الثالث، وبعدها السعر المعتاد من الشهر الرابع. الغِ في أي وقت. وكل باقة مدفوعة تشمل شودى Plus مجانًا — حساب واحد للتطبيقين. وفي مصر تدفع محليًا بالبطاقة أو فودافون كاش.`,
    featPlus: "بوتات وفرق أكتر، من غير حد ثابت لعدد البوتات · {m} دقيقة تصفح في الشهر",
    featPro: "بوتات وفرق أكتر، من غير حد ثابت لعدد البوتات · {m} دقيقة تصفح في الشهر",
    featUltra: "بوتات وفرق أكتر، من غير حد ثابت لعدد البوتات · {m} دقيقة تصفح في الشهر · حد استخدام يومي أعلى",
    shodiIncluded: "يشمل شودى Plus مجانًا",
    tblTitle: "قارن الباقات", tblPrice: "السعر", tblBots: "البوتات", tblOneBot: "بوت واحد", tblNoBotLimit: "من غير حد ثابت لعدد البوتات",
    tblBrowser: "دقائق التصفح / شهر", tblDaily: "حد الاستخدام اليومي", tblStandard: "الأساسي", tblHigher: "أعلى",
    tblIntro: "أسعار البداية", tblIntroPlus: `${INTRO_LADDER_USD[0]} ← ${INTRO_LADDER_USD[1]} ← ${INTRO_LADDER_USD[2]} دولار*`, tblShodi: "يشمل شودى Plus", tblFree: "مجاني",
    tblNote: `*أسعار البداية على أي باقة شهرية: ${INTRO_LADDER_USD[0]} دولار في الشهر الأول، و${INTRO_LADDER_USD[1]} دولار في الشهر الثاني، و${INTRO_LADDER_USD[2]} دولار في الشهر الثالث، وبعدها السعر المعتاد من الشهر الرابع؛ الدفع على الويب بما يعادل خطوة الشهر الحالي بالجنيه المصري وبيظهر قبل الدفع. الباقات السنوية وبطاقات الهدايا من غير خصم. Plus وPro بيضيفوا بوتات ووقت تصفح، وUltra بس هي اللي بترفع حد الاستخدام اليومي.`,
    note: `الأسعار بالدولار، وفي مصر Plus بـ${EGYPT_PLAN_PRICES_EGP.plus.monthly} جنيه، وPro بـ${EGYPT_PLAN_PRICES_EGP.pro.monthly} جنيه، وUltra بـ${EGYPT_PLAN_PRICES_EGP.ultra.monthly} جنيه في الشهر من الشهر الرابع، وتدفع محليًا بالبطاقة أو فودافون كاش؛ وأسعار البداية الشهرية ${INTRO_LADDER_USD[0]} دولار في الشهر الأول، و${INTRO_LADDER_USD[1]} دولار في الثاني، و${INTRO_LADDER_USD[2]} دولار في الثالث، وبعدها السعر المعتاد من الشهر الرابع، وبتتدفع بما يعادل خطوة الشهر الحالي بالجنيه وبيظهر قبل الدفع. كل الباقات متاحة كمان باشتراك سنوي من غير خصم البداية. الغِ في أي وقت.`,
    month: "/شهريًا", yearly: "أو ${p} في السنة", monthly: "بيتجدد شهريًا",
    choose: "ابدأ مجانًا",
    pricingEyebrow: "الباقات والباقة المجانية", pricingBody: `اتعرف على كل اللي روبوتات Ceyo تقدر تعمله واختار باقتك. ابدأ مجانًا من غير بطاقة. الباقات الشهرية بـ${INTRO_LADDER_USD[0]} دولار في الشهر الأول، و${INTRO_LADDER_USD[1]} دولار في الثاني، و${INTRO_LADDER_USD[2]} دولار في الثالث، وبعدها السعر المعتاد من الشهر الرابع. وفي مصر تدفع محليًا بالبطاقة أو فودافون كاش — Plus بـ${EGYPT_PLAN_PRICES_EGP.plus.monthly} جنيه، وPro بـ${EGYPT_PLAN_PRICES_EGP.pro.monthly} جنيه، وUltra بـ${EGYPT_PLAN_PRICES_EGP.ultra.monthly} جنيه في الشهر من الشهر الرابع. الغِ في أي وقت.`,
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
  const values: Record<string, string> = { ...copy.text, skyPainting, appUrl: o.appLink("/welcome") };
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
  if (o.mode === "pricing") { values.heroEyebrow = ""; values.heroBody = t.pricingBody; }
  values.heroEyebrowTag = values.heroEyebrow ? `<p class="eyebrow">${esc(values.heroEyebrow)}</p>` : "";

  const egypt = o.country?.code === "eg";
  const pricing = (["plus", "pro", "ultra"] as const).map((tier) => {
    const p = PLAN_PRICES[tier];
    const eg = EGYPT_PLAN_PRICES_EGP[tier];
    const name = tier[0].toUpperCase() + tier.slice(1);
    const href = o.appLink(`/welcome?plan=${tier}&interval=monthly`);
    const shodi = (t as Extra).shodiIncluded ?? (ar ? "يشمل شودى Plus مجانًا" : "Shodi Plus included free");
    // Honest per-tier line: paid plans have no fixed bot cap in code (only the
    // free plan is capped at one bot); tiers differ in monthly browser
    // minutes, and only Ultra raises the daily usage allowance.
    const feat = fill((t as Extra)[`feat${name}`] ?? LANDING_EXTRA.en[`feat${name}`], "m", BROWSER_MINUTE_LIMITS[tier]);
    if (egypt) return `<article class="price-plan"><h3>${name}</h3><p class="price">${ar ? `${eg.monthly} جنيه` : `EGP ${eg.monthly}`}<span>${t.month}</span></p><p class="annual">${esc(ar ? `أو ${eg.yearly} جنيه في السنة` : `or EGP ${eg.yearly}/year, billed annually`)}</p><p class="annual">${esc(feat)}</p><p class="annual">${esc(shodi)}</p><a class="btn" href="${esc(href)}" aria-label="${esc(t.choose)} — ${name}">${esc(t.choose)}</a></article>`;
    return `<article class="price-plan"><h3>${name}</h3><p class="price">$${p.monthly}<span>${t.month}</span></p><p class="annual">${esc(p.yearly ? fill(t.yearly, "p", p.yearly) : t.monthly)}</p><p class="annual">${esc(feat)}</p><p class="annual">${esc(shodi)}</p><a class="btn" href="${esc(href)}" aria-label="${esc(t.choose)} — ${name}">${esc(t.choose)}</a></article>`;
  }).join("");
  // Honest difference table from the same catalogue constants as the cards:
  // free is one bot + 30 browser minutes; paid plans remove the bot cap and
  // add browser minutes (120/300/600); only Ultra raises the daily usage
  // allowance. No token numbers, no claim Plus/Pro raise the daily limit.
  const L = (k: string) => (t as Extra)[k] ?? LANDING_EXTRA.en[k];
  const priceCell = (tier: "free" | "plus" | "pro" | "ultra") =>
    tier === "free" ? esc(L("tblFree"))
    : egypt ? esc(ar ? `${EGYPT_PLAN_PRICES_EGP[tier].monthly} جنيه${t.month}` : `EGP ${EGYPT_PLAN_PRICES_EGP[tier].monthly}${t.month}`)
    : `$${PLAN_PRICES[tier].monthly}${esc(t.month)}`;
  const tiers = ["free", "plus", "pro", "ultra"] as const;
  const tierName = (tier: (typeof tiers)[number]) => tier === "free" ? esc(L("tblFree")) : tier[0].toUpperCase() + tier.slice(1);
  const tableRow = (label: string, cells: string[]) =>
    `<tr><th scope="row">${esc(label)}</th>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
  const pricingTable = `<div class="pricing-table-wrap"><table class="pricing-table"><caption>${esc(L("tblTitle"))}</caption><thead><tr><th scope="col"></th>${tiers.map((tier) => `<th scope="col">${tierName(tier)}</th>`).join("")}</tr></thead><tbody>`
    + tableRow(L("tblPrice"), tiers.map(priceCell))
    + tableRow(L("tblBots"), tiers.map((tier) => esc(tier === "free" ? L("tblOneBot") : L("tblNoBotLimit"))))
    + tableRow(L("tblBrowser"), tiers.map((tier) => String(BROWSER_MINUTE_LIMITS[tier])))
    + tableRow(L("tblDaily"), tiers.map((tier) => esc(tier === "ultra" ? L("tblHigher") : L("tblStandard"))))
    + tableRow(L("tblIntro"), tiers.map((tier) => tier === "free" ? "—" : esc(L("tblIntroPlus"))))
    + tableRow(L("tblShodi"), tiers.map((tier) => tier === "free" ? "—" : "✓"))
    + `</tbody></table><p class="pricing-table-note">${esc(L("tblNote"))}</p></div>`;
  const rows = copy.rows.map((r) => `<article class="story-row reveal"><h3>${orb(r.color, 34, "hello")}${esc(r.title)}</h3><div><p>${esc(r.body)}</p></div></article>`).join("");
  const colors = ["aurora", "ocean", "mint", "ember", "sun", "rose"];
  // Egypt's page states the fixed local prices everywhere — cards, intro and
  // FAQ (visible + JSON-LD) — never the USD catalogue prices.
  const egyptPlansBody = ar
    ? `ابدأ مجانًا بروبوت واحد من غير بطاقة. في مصر الباقات المدفوعة: Plus بـ${EGYPT_PLAN_PRICES_EGP.plus.monthly} جنيه، وPro بـ${EGYPT_PLAN_PRICES_EGP.pro.monthly} جنيه، وUltra بـ${EGYPT_PLAN_PRICES_EGP.ultra.monthly} جنيه في الشهر من الشهر الرابع — وUltra بس هي اللي بترفع حد الاستخدام اليومي. أسعار البداية الشهرية: ${INTRO_LADDER_USD[0]} دولار في الشهر الأول، و${INTRO_LADDER_USD[1]} دولار في الثاني، و${INTRO_LADDER_USD[2]} دولار في الثالث، وبتتدفع بما يعادلها بالجنيه وبيظهر قبل الدفع. الغِ في أي وقت. وكل باقة مدفوعة تشمل شودى Plus مجانًا — حساب واحد للتطبيقين.`
    : `Free to start with one bot, no card. In Egypt, paid plans are Plus EGP ${EGYPT_PLAN_PRICES_EGP.plus.monthly}, Pro EGP ${EGYPT_PLAN_PRICES_EGP.pro.monthly} and Ultra EGP ${EGYPT_PLAN_PRICES_EGP.ultra.monthly} a month from month four — only Ultra raises the daily usage allowance. Monthly intro pricing is $${INTRO_LADDER_USD[0]} for month one, $${INTRO_LADDER_USD[1]} for month two and $${INTRO_LADDER_USD[2]} for month three, charged as its EGP equivalent and shown before you pay. Cancel anytime. Every paid plan includes Shodi Plus free — one account, both apps.`;
  const faqList = copy.faqs.map((f) => egypt && /\$20|20 دولار/.test(f.a) ? { ...f, a: ar ? `أيوه — ابدأ مجانًا بروبوت واحد من غير بطاقة. في مصر الباقات المدفوعة: Plus بـ${EGYPT_PLAN_PRICES_EGP.plus.monthly} جنيه، وPro بـ${EGYPT_PLAN_PRICES_EGP.pro.monthly} جنيه، وUltra بـ${EGYPT_PLAN_PRICES_EGP.ultra.monthly} جنيه في الشهر من الشهر الرابع. أسعار البداية الشهرية: ${INTRO_LADDER_USD[0]} دولار في الشهر الأول، و${INTRO_LADDER_USD[1]} دولار في الثاني، و${INTRO_LADDER_USD[2]} دولار في الثالث، وبتتدفع بما يعادلها بالجنيه وبيظهر قبل الدفع. الغِ في أي وقت، وكل باقة مدفوعة تشمل شودى Plus مجانًا كمان.` : `Yes — free to start with one bot, no card needed. In Egypt, paid plans are Plus EGP ${EGYPT_PLAN_PRICES_EGP.plus.monthly}, Pro EGP ${EGYPT_PLAN_PRICES_EGP.pro.monthly} and Ultra EGP ${EGYPT_PLAN_PRICES_EGP.ultra.monthly} a month from month four. Monthly intro pricing is $${INTRO_LADDER_USD[0]} for month one, $${INTRO_LADDER_USD[1]} for month two and $${INTRO_LADDER_USD[2]} for month three, charged as its EGP equivalent and shown before you pay. Cancel anytime; every paid plan also includes Shodi Plus free.` } : f);
  const faqs = faqList.map((f, i) => `<details name="faq"><summary>${orb(colors[i % colors.length], 26)}<span class="q">${esc(f.q)}</span></summary><p>${esc(f.a)}</p></details>`).join("");

  let html = template
    .replace("<h1>Ceyo</h1>", lang === "en" ? '<h1 class="hero-title">Fire your chatbot.<br>Hire a crew.</h1>' : "<h1>Ceyo</h1>")
    .replace("Plans for your next project", esc(t.plansTitle))
    .replace("Free to start, no card. Paid plans let you add more bots.", esc(egypt ? egyptPlansBody : t.plansBody))
    .replace(/Prices in USD\. Available checkout methods[^<]*/, esc(t.note))
    .replace('<a href="#pricing">Pricing</a>', `<a href="#pricing">${esc(t.pricingMenu)}</a>`);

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
    const sec = `<section class="section" id="local"><div class="wrap local-grid reveal"><figure class="local-photo"><img src="${esc(prof.img)}" alt="${esc(prof.place)}, ${esc(cname)}" width="1200" height="630" loading="eager"><figcaption>${esc(prof.place)} · ${esc(L.city)}</figcaption></figure><div><h2>${esc(h)}</h2><ul class="local-uses">${uses}</ul><a class="btn" href="${esc(o.appLink("/welcome"))}">${esc(values.startCta ?? "Start")}</a></div></div></section>`;
    html = html.replace('<section class="triptych"', `${sec}<section class="triptych"`);
  }

  // Crawlable links between every language and country page.
  if (o.seo) {
    const block = `<div class="f-links">${footerPanels({ labels: { world: ar ? "سيو حول العالم" : "Ceyo around the world", compare: ar ? "المقارنات" : "Comparisons", languages: t.languages }, langs: PAGE_LANGS.map((l) => ({ path: `/${l}${o.mode === "pricing" ? "/pricing" : ""}`, label: LANG_NAMES[l] })) })}</div>`;
    html = html.replace("</div>\n</footer>", `</div>\n${block}</footer>`).replace("</style>", ".f-links{position:relative;z-index:2;display:grid;gap:22px;padding:0 clamp(20px,5vw,64px) 40px}.f-links h3{font-size:13px;font-weight:500;opacity:.7;margin:0 0 10px;text-transform:uppercase;letter-spacing:.05em}.f-links div{display:flex;flex-wrap:wrap;gap:6px 18px}.f-links a{font-size:13px;opacity:.85;display:inline-flex;align-items:center;min-height:44px;padding:6px 0}.f-links a:hover{opacity:1;text-decoration:underline}.local-grid{display:grid;gap:32px;align-items:center}@media(min-width:860px){.local-grid{grid-template-columns:1.1fr 1fr}}.local-photo{margin:0;border-radius:24px;overflow:hidden;background:var(--soft)}.local-photo img{width:100%;height:auto;display:block}.local-photo figcaption{padding:10px 14px;font-size:13px;color:var(--muted)}.local-uses{list-style:none;padding:0;margin:20px 0 24px;display:grid;gap:12px}.local-uses li{display:flex;gap:12px;align-items:center;font-size:17px}</style>");
  }


  // Marketing sections inside the site (Hamza, Dec 23): the $1/$2/$6 ladder
  // as the headline offer, before/after vs a plain chatbot, a real-execution
  // walkthrough, and the Comment CEYO / start-for-$1 call. Large, complete
  // sections in the existing design language; en/ar copy, English fallback
  // for other page languages. Illustrative example, no invented customers.
  const mkt = ar ? {
    ladderEyebrow: "عرض البداية", ladderTitle: "أول شهر بدولار. التاني باتنين. التالت بستة.",
    ladderBody: `كل الباقات الشهرية تبدأ بسلم أسعار واضح: ${INTRO_LADDER_USD[0]} دولار في الشهر الأول، و${INTRO_LADDER_USD[1]} دولار في الشهر الثاني، و${INTRO_LADDER_USD[2]} دولار في الشهر الثالث، وبعدها السعر المعتاد من الشهر الرابع. في مصر بتدفع بما يعادلها بالجنيه، وبيظهر قبل الدفع. الغِ في أي وقت.`,
    m1: "الشهر الأول", m2: "الشهر الثاني", m3: "الشهر الثالث", m4: "من الشهر الرابع", regular: "السعر المعتاد",
    startDollar: "ابدأ بدولار", freeStart: "أو ابدأ مجانًا من غير بطاقة",
    baTitle: "قبل وبعد: شات بيرد كلام، وفريق بيخلّص الشغل",
    baBody: "الشات بوت العادي بيرد عليك وانت بتكلمه وبعدين يقف. روبوتات Ceyo بتاخد المشروع كامل: بتخطط، وبتقسم الشغل، وبتشتغل في مساحة سحابية، وبترجعلك بالنتيجة.",
    before: "شات بوت عادي", after: "فريق Ceyo",
    beforeItems: ["بيرد بنص وانت واقف تستنى", "بيقف أول ما تقفل المحادثة", "انت اللي بتنفذ كل خطوة بنفسك", "مش بيفتكر مشروعك من مرة للتانية"],
    afterItems: ["بيقسم المشروع على متخصصين بيشتغلوا بالتوازي", "بيكمل شغله وانت نايم وموبايلك مقفول", "بيتصفح وبيشغّل كود وبيعمل ملفات حقيقية", "بيرجعلك بالنتيجة في الشات، وبيسألك بس عند القرار"],
    execTitle: "تنفيذ حقيقي، مش وعود",
    execBody: "مثال للي بيحصل لما تدي فريقك مشروع إطلاق منتج: النتيجة الأول، وبعدين الخطوات اللي وصلت لها.",
    execSteps: [
      ["النتيجة", "بوست إطلاق جاهز بنسختين، وصور مصاحبة، وجدول نشر — في شاتك."],
      ["البحث", "روبوت باحث بيبص على إطلاقات شبيهة وبيطلع اللي نجح فعلًا."],
      ["الكتابة والتصميم", "روبوت كاتب بيكتب، وروبوت تاني بيعمل الصور ويعدّلها."],
      ["المراجعة والتسليم", "الفريق بيراجع شغله وبيبعتلك النتيجة، وانت بتختار وتوافق."],
    ],
    commentTitle: "اكتب CEYO وابدأ",
    commentBody: "شفتنا على السوشيال؟ اكتب CEYO في التعليقات وهنبعتلك رابط البداية. أو ابدأ هنا دلوقتي: أول شهر بدولار واحد، وقبلها تقدر تبدأ مجانًا من غير بطاقة.",
    commentCta: "ابدأ بدولار واحد",
  } : {
    ladderEyebrow: "Intro pricing", ladderTitle: "Month one: $1. Month two: $2. Month three: $6.",
    ladderBody: `Every monthly plan starts on a clear price ladder: $${INTRO_LADDER_USD[0]} for month one, $${INTRO_LADDER_USD[1]} for month two and $${INTRO_LADDER_USD[2]} for month three, then the regular price from month four. In Egypt you pay the EGP equivalent, shown before you pay. Cancel anytime.`,
    m1: "Month one", m2: "Month two", m3: "Month three", m4: "From month four", regular: "Regular price",
    startDollar: `Start for $${INTRO_LADDER_USD[0]}`, freeStart: "or start free, no card",
    baTitle: "Before and after: a chatbot that talks, a crew that finishes",
    baBody: "A plain chatbot answers while you talk to it, then stops. Ceyo bots take the whole project: they plan it, split the work, run it in a cloud workspace and bring you the result.",
    before: "A plain chatbot", after: "Your Ceyo crew",
    beforeItems: ["Replies with text while you wait", "Stops the moment you close the chat", "You execute every step yourself", "Forgets your project between chats"],
    afterItems: ["Splits the project across specialists working in parallel", "Keeps working while you sleep and your phone is off", "Browses, runs code and produces real files", "Reports back with the result, asking only at decision points"],
    execTitle: "Real execution, not promises",
    execBody: "What happens when you hand your crew a product-launch project: the result first, then the steps that got there.",
    execSteps: [
      ["The result", "A launch post in two versions, matching images and a posting schedule — in your chat."],
      ["Research", "A researcher bot studies similar launches and pulls out what actually worked."],
      ["Writing and design", "A writer bot drafts the copy while another bot makes and edits the images."],
      ["Review and delivery", "The crew checks its own work and sends you the result to pick and approve."],
    ],
    commentTitle: "Comment CEYO and start",
    commentBody: "Saw us on social? Comment CEYO and we will send you the start link. Or start right here: your first month is one dollar, and before that you can start free with no card.",
    commentCta: "Start for one dollar",
  };
  const ladderSteps = [[mkt.m1, `$${INTRO_LADDER_USD[0]}`], [mkt.m2, `$${INTRO_LADDER_USD[1]}`], [mkt.m3, `$${INTRO_LADDER_USD[2]}`], [mkt.m4, mkt.regular]]
    .map(([label, price]) => `<div class="mkt-step"><small>${esc(label)}</small><strong>${esc(price)}</strong></div>`).join('<span class="mkt-arrow" aria-hidden="true">→</span>');
  const baCol = (title: string, items: string[], cls: string) =>
    `<article class="mkt-ba ${cls}"><h3>${esc(title)}</h3><ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul></article>`;
  const marketing = `<section class="section mkt" id="offer"><div class="wrap">
    <div class="story-heading reveal"><p class="label">${esc(mkt.ladderEyebrow)}</p><h2>${esc(mkt.ladderTitle)}</h2><p>${esc(mkt.ladderBody)}</p></div>
    <div class="mkt-ladder reveal">${ladderSteps}</div>
    <div class="actions mkt-actions"><a class="btn" href="${esc(o.appLink("/welcome?plan=plus&interval=monthly"))}">${esc(mkt.startDollar)}</a><a class="btn ghost" href="${esc(o.appLink("/welcome"))}">${esc(mkt.freeStart)}</a></div>
  </div></section>
  <section class="section band mkt" id="before-after"><div class="wrap">
    <div class="story-heading reveal"><h2>${esc(mkt.baTitle)}</h2><p>${esc(mkt.baBody)}</p></div>
    <div class="mkt-grid reveal">${baCol(mkt.before, mkt.beforeItems, "is-before")}${baCol(mkt.after, mkt.afterItems, "is-after")}</div>
  </div></section>
  <section class="section mkt" id="execution"><div class="wrap">
    <div class="story-heading reveal"><h2>${esc(mkt.execTitle)}</h2><p>${esc(mkt.execBody)}</p></div>
    <div class="mkt-steps reveal">${mkt.execSteps.map(([t2, b], i) => `<article class="mkt-exec"><span>${i + 1}</span><h3>${esc(t2)}</h3><p>${esc(b)}</p></article>`).join("")}</div>
  </div></section>
  <section class="section band mkt" id="comment-ceyo"><div class="wrap"><div class="center reveal">
    <h2>${esc(mkt.commentTitle)}</h2><p>${esc(mkt.commentBody)}</p>
    <div class="actions"><a class="btn" href="${esc(o.appLink("/welcome?plan=plus&interval=monthly"))}">${esc(mkt.commentCta)}</a></div>
  </div></div></section>`;
  const mktCss = ".mkt-ladder{display:flex;align-items:stretch;gap:14px;flex-wrap:wrap;margin-top:8px}.mkt-step{flex:1;min-width:150px;border:1px solid var(--line);border-radius:20px;padding:28px;background:var(--paper)}.mkt-step small{display:block;font-size:14px;color:var(--muted);margin-bottom:10px}.mkt-step strong{font-size:44px;font-weight:500}.mkt-arrow{align-self:center;font-size:24px;color:var(--muted)}[dir=rtl] .mkt-arrow{transform:scaleX(-1)}.mkt-actions{justify-content:flex-start}.mkt-grid{display:grid;grid-template-columns:1fr 1fr;gap:24px}.mkt-ba{border:1px solid var(--line);border-radius:24px;padding:34px;background:var(--paper)}.mkt-ba h3{font-size:25px;font-weight:500;margin-bottom:20px}.mkt-ba ul{list-style:none;padding:0;margin:0;display:grid;gap:14px}.mkt-ba li{font-size:17px;line-height:1.6;color:var(--muted);padding-inline-start:26px;position:relative}.mkt-ba li:before{content:'—';position:absolute;inset-inline-start:0}.mkt-ba.is-after{background:var(--ink);color:var(--on-ink);border-color:var(--ink)}.mkt-ba.is-after li{color:inherit;opacity:.85}.mkt-steps{display:grid;grid-template-columns:repeat(4,1fr);gap:24px}.mkt-exec{border-top:1px solid var(--ink);padding-top:24px}.mkt-exec span{font-size:14px;color:var(--muted)}.mkt-exec h3{font-size:22px;font-weight:500;margin:18px 0 12px}.mkt-exec p{font-size:16px;line-height:1.65;color:var(--muted)}@media(max-width:900px){.mkt-grid,.mkt-steps{grid-template-columns:1fr}.mkt-step strong{font-size:34px}}@media(max-width:430px){.mkt-arrow{display:none}.mkt-step{min-width:calc(50% - 7px);padding:20px}.mkt-step strong{font-size:30px}}";
  html = html.replace("</style>", `${mktCss}</style>`)
    .replace('<section class="section" id="faq">', `${marketing}<section class="section" id="faq">`);

  html = html
    .replace("{{orbCss}}", `<style>${orbCss}</style>`)
    .replace("{{heroEyebrowTag}}", values.heroEyebrowTag)
    .replace("{{storyRows}}", rows).replace("{{pricingRows}}", pricing).replace("{{pricingTable}}", pricingTable).replace("{{faqRows}}", faqs)
    .replace(/\{\{(\w+)\}\}/g, (_, k: string) => esc(values[k] ?? ""))
    .replace('<html lang="en">', `<html lang="${lang}" dir="${rtl ? "rtl" : "ltr"}">`)
    .replace("</head>", ar ? '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600&amp;display=swap"></head>' : "</head>");

  const title = o.country ? fill(t.countryTitle, "c", cname) : o.mode === "pricing" ? t.pricingTitle : t.title;
  const desc = o.country ? fill(t.countryBody, "c", cname) : o.mode === "pricing" ? t.pricingBody : t.desc;
  let head = `<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:type" content="website"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}">`;
  if (o.seo) {
    const abs = (p: string) => `${o.seo!.origin}${p}`;
    // Social image: the country landmark photo when there is one, otherwise the 1200x630 social image.
    const ogImage = prof ? abs(prof.img) : `${o.seo.origin}/og-image.jpg`;
    const ogAlt = prof ? `${prof.place}, ${cname}` : "Ceyo — your personal AI bots";
    head += `<meta property="og:site_name" content="Ceyo"><meta property="og:locale" content="${lang === "ar" ? "ar_EG" : "en_US"}"><meta property="og:image" content="${esc(ogImage)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${esc(ogAlt)}"><meta name="twitter:image" content="${esc(ogImage)}"><meta name="twitter:image:alt" content="${esc(ogAlt)}">`;
    head += `<link rel="canonical" href="${esc(abs(o.seo.path))}"><meta property="og:url" content="${esc(abs(o.seo.path))}">`;
    head += (o.seo.alternates || []).map((a) => `<link rel="alternate" hreflang="${a.hreflang}" href="${esc(abs(a.path))}">`).join("");
    // Structured offers mirror the visible ladder: $1/$2/$6 months 1-3,
    // then regular $20/$60/$120 (Egypt EGP 350/1050/2100 from month four;
    // intro months are the EGP equivalent of $1/$2/$6, shown at checkout).
    const introOffers = INTRO_LADDER_USD.map((price, i) => ({ "@type": "Offer", name: `Intro month ${i + 1}`, price, priceCurrency: "USD", availability: "https://schema.org/InStock" }));
    const regularOffers = o.country?.code === "eg"
      ? (["plus", "pro", "ultra"] as const).map((tier) => ({ "@type": "Offer", name: `Ceyo ${tier} monthly (Egypt, from month four)`, price: EGYPT_PLAN_PRICES_EGP[tier].monthly, priceCurrency: "EGP", availability: "https://schema.org/InStock" }))
      : (["plus", "pro", "ultra"] as const).map((tier) => ({ "@type": "Offer", name: `Ceyo ${tier} monthly (from month four)`, price: PLAN_PRICES[tier].monthly, priceCurrency: "USD", availability: "https://schema.org/InStock" }));
    const ld = [
      { "@context": "https://schema.org", "@type": "SoftwareApplication", name: "Ceyo", applicationCategory: "BusinessApplication", operatingSystem: "Web, Android", inLanguage: lang, description: desc, areaServed: o.country?.en, offers: { "@type": "AggregateOffer", priceCurrency: o.country?.code === "eg" ? "EGP" : "USD", lowPrice: o.country?.code === "eg" ? EGYPT_PLAN_PRICES_EGP.plus.monthly : INTRO_LADDER_USD[0], highPrice: o.country?.code === "eg" ? EGYPT_PLAN_PRICES_EGP.ultra.monthly : PLAN_PRICES.ultra.monthly, offerCount: introOffers.length + regularOffers.length, offers: [...introOffers, ...regularOffers] } },
      // The FAQ is already visible on the page (details elements above); mirror it as structured data.
      { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqList.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Ceyo", item: abs("/") }, { "@type": "ListItem", position: 2, name: title, item: abs(o.seo.path) }] },
    ];
    head += ld.map((x) => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, "\\u003c")}</script>`).join("");
  }
  return html.replace("<title>Ceyo</title>", head);
}
