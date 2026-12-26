/** Shared pieces for the per-country landing pages: types, escaping, SEO head, fonts, pricing data and footer. */
import { BROWSER_MINUTE_LIMITS, EGYPT_PLAN_PRICES_EGP, PLAN_PRICES } from "@/lib/payments/plans";
import { isIndexableCountry } from "./indexable";

export type CountryData = {
  code: string; lang: string; name: string; nameEn: string; nameAr: string; city: string; dir: "ltr" | "rtl";
  flag: string[]; title: string; description: string; eyebrow: string; h1: string; accent: string; sub: string;
  audience: string; manifesto: string;
  uses: { t: string; d: string }[]; steps: { t: string; d: string }[];
  chapters: { k: string; t: string; d: string }[]; highlights: string[];
  faq: { q: string; a: string }[]; landmarks: { name: string; wiki: string }[];
  images: { src: string; alt: string }[];
  ui: Record<string, string>;
};

export type Ctx = {
  d: CountryData;
  /** Signup link into the web app (keeps the marketer ?ref). */
  signup: (plan?: string) => string;
  /** Full <head> extras: title, description, canonical, og, JSON-LD and fonts. */
  head: string;
  /** Font stack for the page's script, appended after the design's own font. */
  script: string;
  /** Footer link block: every country and every comparison. */
  links: string;
};

export const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
export const img = (d: CountryData, i: number) => d.images[i % Math.max(1, d.images.length)] ?? { src: "", alt: d.name };
export const ui = (d: CountryData, k: string, fallback: string) => d.ui?.[k] || fallback;

/** Wraps the accent words of the headline in <em>. */
export function headline(d: CountryData, tag = "em") {
  const h = esc(d.h1), a = esc(d.accent || "");
  return a && h.includes(a) ? h.replace(a, `<${tag}>${a}</${tag}>`) : h;
}

/** Monthly plans for a country page. Egypt pays the fixed local price
 * (Plus EGP 350/month via Kashier, from plans.ts — never FX-converted);
 * every other country sees the USD catalogue price. */
export function plansFor(code: string, lang = "en") {
  const egypt = code.toLowerCase() === "eg";
  return (["plus", "pro", "ultra"] as const).map((tier) => {
    const price = (egypt ? EGYPT_PLAN_PRICES_EGP[tier].monthly : PLAN_PRICES[tier].monthly) ?? 0;
    return {
      tier, name: tier[0].toUpperCase() + tier.slice(1), price,
      currency: egypt ? "EGP" : "USD",
      display: egypt ? (lang === "ar" ? `${price} جنيه` : `EGP ${price}`) : `$${price}`,
      // No "most popular" claim: there is no published sales data behind it.
      popular: false,
      feature: lang === "ar"
        ? `بوتات وفرق أكتر من غير حد ثابت لعدد البوتات · ${BROWSER_MINUTE_LIMITS[tier]} دقيقة تصفح في الشهر${tier === "ultra" ? " · حد استخدام يومي أعلى" : ""}`
        : `More bots and teams, no fixed bot cap · ${BROWSER_MINUTE_LIMITS[tier]} browser minutes a month${tier === "ultra" ? " · Higher daily usage allowance" : ""}`,
    };
  });
}
export const PLANS = plansFor("us");

/** Token numbers are never shown publicly, so plan cards show no usage line. */
export function dailyTokensText(lang: string, tokens: number): string {
  void lang; void tokens; return ""; // Token numbers are never shown publicly.
}

/** "Start free" in the page's own language (English when untranslated). */
const START_FREE: Record<string, string> = {
  en: "Start free", ar: "ابدأ مجانًا", fr: "Commencer gratuitement", es: "Empezar gratis", pt: "Começar grátis",
  ru: "Начать бесплатно", de: "Kostenlos starten", it: "Inizia gratis", nl: "Gratis starten", tr: "Ücretsiz başla",
  uk: "Почати безкоштовно", pl: "Zacznij za darmo", ro: "Începe gratuit", cs: "Začít zdarma", el: "Ξεκινήστε δωρεάν",
  hi: "निःशुल्क शुरू करें", zh: "免费开始", ja: "無料で始める", ko: "무료로 시작하기", fa: "شروع رایگان",
  he: "התחל בחינם", sv: "Börja gratis", da: "Start gratis", fi: "Aloita ilmaiseksi", no: "Start gratis",
  id: "Mulai gratis", ms: "Mula percuma", bg: "Започнете безплатно", hr: "Započni besplatno", sr: "Почни бесплатно",
  hu: "Kezdés ingyen", sk: "Začať zadarmo", sl: "Začni brezplačno", et: "Alusta tasuta", lv: "Sākt bez maksas",
  lt: "Pradėti nemokamai", vi: "Bắt đầu miễn phí", th: "เริ่มใช้ฟรี", bn: "বিনামূল্যে শুরু করুন", ur: "مفت شروع کریں",
  sw: "Anza bure", af: "Begin gratis", ca: "Comença gratis", eu: "Hasi doan", gl: "Comezar gratis",
  cy: "Dechrau am ddim", ga: "Tosaigh saor in aisce", mt: "Ibda b'xejn", is: "Byrja ókeypis",
  sq: "Fillo falas", mk: "Започни бесплатно", hy: "Սկսել անվճար", ka: "დაიწყე უფასოდ",
  az: "Pulsuz başla", bs: "Započni besplatno",
};

/** Correct public pricing copy (no token numbers, no free trial). */
const PRICING_TEXT: Record<string, string> = {
  en: "Free to start, no card. Paid plans let you add more bots: Plus $20, Pro $60 and Ultra $120 a month; only Ultra raises the daily usage allowance.",
  ar: "ابدأ مجانًا من غير بطاقة. الباقات المدفوعة بتخليك تضيف بوتات أكتر: Plus بـ20 دولار، وPro بـ60 دولار، وUltra بـ120 دولار في الشهر؛ وUltra بس هي اللي بترفع حد الاستخدام اليومي.",
  fr: "Commencez gratuitement, sans carte. Les formules payantes permettent d'ajouter plus de bots : Plus 20 $, Pro 60 $ et Ultra 120 $ par mois.",
  es: "Empieza gratis, sin tarjeta. Los planes de pago permiten añadir más bots: Plus 20 $, Pro 60 $ y Ultra 120 $ al mes.",
  pt: "Comece grátis, sem cartão. Os planos pagos permitem adicionar mais robôs: Plus US$ 20, Pro US$ 60 e Ultra US$ 120 por mês.",
  ru: "Начните бесплатно, без карты. Платные тарифы позволяют добавлять больше ботов: Plus — 20 $, Pro — 60 $, Ultra — 120 $ в месяц.",
  de: "Kostenlos starten, ohne Karte. Bezahlte Pläne erlauben mehr Bots: Plus 20 $, Pro 60 $ und Ultra 120 $ pro Monat.",
  nl: "Start gratis, zonder kaart. Betaalde plannen laten je meer bots toevoegen: Plus $20, Pro $60 en Ultra $120 per maand.",
  it: "Inizia gratis, senza carta. I piani a pagamento permettono di aggiungere più bot: Plus 20 $, Pro 60 $ e Ultra 120 $ al mese.",
  fa: "رایگان و بدون کارت شروع کنید. طرح‌های پولی امکان افزودن ربات‌های بیشتری می‌دهند: Plus ماهانه ۲۰ دلار، Pro ماهانه ۶۰ دلار و Ultra ماهانه ۱۲۰ دلار.",
  zh: "免费开始，无需银行卡。付费计划可以添加更多机器人：Plus 每月 20 美元，Pro 每月 60 美元，Ultra 每月 120 美元。",
  hi: "मुफ़्त शुरू करें, कार्ड की ज़रूरत नहीं। पेड प्लान में ज़्यादा बॉट जोड़ सकते हैं: Plus $20, Pro $60 और Ultra $120 प्रति माह।",
  tr: "Ücretsiz başlayın, kart gerekmez. Ücretli planlar daha fazla bot eklemenizi sağlar: Plus ayda 20 $, Pro 60 $, Ultra 120 $.",
  sw: "Anza bure, bila kadi. Mipango ya kulipia hukuruhusu kuongeza boti zaidi: Plus $20, Pro $60 na Ultra $120 kwa mwezi.",
  so: "Ku bilow bilaash, kaar la'aan. Qorshayaasha lacagta leh waxay kuu oggolaanayaan inaad ku darto botyo badan: Plus $20, Pro $60 iyo Ultra $120 bishii.",
};
/** Egypt's fixed local prices in words (Plus 350 / Pro 1,050 / Ultra 2,100 EGP). */
const EGYPT_PRICING_TEXT: Record<string, string> = {
  en: `Free to start, no card. In Egypt, paid plans are Plus EGP ${EGYPT_PLAN_PRICES_EGP.plus.monthly}, Pro EGP ${EGYPT_PLAN_PRICES_EGP.pro.monthly} and Ultra EGP ${EGYPT_PLAN_PRICES_EGP.ultra.monthly} a month, paid locally by card or Vodafone Cash.`,
  ar: `ابدأ مجانًا من غير بطاقة. في مصر الباقات المدفوعة: Plus بـ${EGYPT_PLAN_PRICES_EGP.plus.monthly} جنيه، وPro بـ${EGYPT_PLAN_PRICES_EGP.pro.monthly} جنيه، وUltra بـ${EGYPT_PLAN_PRICES_EGP.ultra.monthly} جنيه في الشهر، وتدفع محليًا بالبطاقة أو فودافون كاش.`,
};
/** Per-tier monthly intro ladder (Plus $1/$2/$6, Pro $5/$10/$18,
 *  Ultra $10/$20/$36 for months one to three, then the regular price
 *  from month four) wherever pricing is shown. Web
 *  checkout charges the EGP equivalent of the current step, shown before
 *  you pay; yearly plans and gift cards are not discounted. Languages
 *  without an entry keep their local pricing body as-is rather than mixing
 *  in an English sentence. */
export const INTRO_LADDER_TEXT: Record<string, string> = {
  en: "Monthly intro pricing by plan for months one to three — Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36 — then the regular price from month four; web checkout charges the EGP equivalent of the current step, shown before you pay. Yearly plans and gift cards are not discounted.",
  ar: "أسعار البداية الشهرية حسب الباقة في أول 3 شهور — Plus بـ1، 2، 6 دولار؛ وPro بـ5، 10، 18 دولار؛ وUltra بـ10، 20، 36 دولار — وبعدها السعر المعتاد من الشهر الرابع؛ والدفع على الويب بما يعادل خطوة الشهر الحالي بالجنيه المصري وبيظهر قبل الدفع. الباقات السنوية وبطاقات الهدايا من غير خصم.",
  fr: "Prix de lancement mensuel par forfait pour les trois premiers mois — Plus 1 $, 2 $, 6 $ ; Pro 5 $, 10 $, 18 $ ; Ultra 10 $, 20 $, 36 $ — puis le prix régulier dès le quatrième mois ; le paiement web facture l'équivalent en EGP de l'étape en cours, affiché avant de payer. Les forfaits annuels et les cartes cadeaux ne sont pas remisés.",
  es: "Precio introductorio mensual por plan durante los tres primeros meses: Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36; luego el precio regular desde el cuarto mes; el pago web cobra el equivalente en EGP del paso actual, mostrado antes de pagar. Los planes anuales y las tarjetas de regalo no tienen descuento.",
  pt: "Preço introdutório mensal por plano nos três primeiros meses — Plus US$ 1, US$ 2, US$ 6; Pro US$ 5, US$ 10, US$ 18; Ultra US$ 10, US$ 20, US$ 36 — depois o preço regular a partir do quarto mês; o pagamento web cobra o equivalente em EGP da etapa atual, mostrado antes de pagar. Planos anuais e cartões-presente não têm desconto.",
  ru: "Вводная месячная цена по тарифам за первые три месяца — Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36 — далее обычная цена с четвёртого месяца; веб-оплата списывает эквивалент текущего шага в EGP, сумма показана до оплаты. Годовые тарифы и подарочные карты без скидки.",
  de: "Monatlicher Einführungspreis je Tarif für die ersten drei Monate — Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36 — danach ab dem vierten Monat der reguläre Preis; der Web-Checkout berechnet das EGP-Äquivalent der aktuellen Stufe, angezeigt vor der Zahlung. Jahrestarife und Geschenkkarten sind nicht rabattiert.",
  nl: "Maandelijkse introductieprijs per plan voor de eerste drie maanden — Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36 — daarna de reguliere prijs vanaf maand vier; webcheckout rekent het EGP-equivalent van de huidige stap, getoond vóór je betaalt. Jaarplannen en cadeaukaarten krijgen geen korting.",
  it: "Prezzo introduttivo mensile per piano per i primi tre mesi — Plus 1 $, 2 $, 6 $; Pro 5 $, 10 $, 18 $; Ultra 10 $, 20 $, 36 $ — poi il prezzo regolare dal quarto mese; il checkout web addebita l'equivalente in EGP della fase attuale, mostrato prima di pagare. Piani annuali e carte regalo non sono scontati.",
  fa: "قیمت مقدماتی ماهانه بر اساس طرح در سه ماه اول — Plus ۱، ۲، ۶ دلار؛ Pro ۵، ۱۰، ۱۸ دلار؛ Ultra ۱۰، ۲۰، ۳۶ دلار — و از ماه چهارم قیمت معمول اعمال می‌شود؛ پرداخت وب معادل مرحله فعلی به EGP را دریافت می‌کند که پیش از پرداخت نشان داده می‌شود. طرح‌های سالانه و کارت‌های هدیه تخفیف ندارند.",
  zh: "月度入门价格按套餐计，前三个月 — Plus 1、2、6 美元；Pro 5、10、18 美元；Ultra 10、20、36 美元 — 之后从第四个月起按常规价格收费；网页结账按当前阶段的 EGP 等值金额收费，付款前会显示。年付套餐和礼品卡不打折。",
  hi: "मासिक शुरुआती कीमत प्लान के अनुसार पहले तीन महीनों के लिए — Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36 — फिर चौथे महीने से नियमित कीमत; वेब चेकआउट वर्तमान चरण के EGP समकक्ष को चार्ज करता है, जो भुगतान से पहले दिखाया जाता है। वार्षिक प्लान और गिफ्ट कार्ड पर छूट नहीं है।",
  tr: "Aylık tanıtım fiyatı plana göre ilk üç ay — Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36 — ardından dördüncü aydan itibaren normal fiyat; web ödemesi mevcut adımın EGP karşılığını alır ve ödeme öncesi gösterilir. Yıllık planlar ve hediye kartları indirimli değildir.",
  sw: "Bei ya utangulizi ya kila mwezi kwa mpango kwa miezi mitatu ya kwanza — Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36 — kisha bei ya kawaida kuanzia mwezi wa nne; malipo ya wavuti hutoza sawa na EGP ya hatua ya sasa, inayoonyeshwa kabla ya kulipa. Mipango ya mwaka na kadi za zawadi hazina punguzo.",
  so: "Qiimaha hordhaca bille ee qorshe kasta saddexda bilood ee ugu horreeya — Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36 — ka dibna qiimaha caadiga ah laga bilaabo bisha afraad; lacag-bixinta webku waxay qaadaa u dhigma EGP ee tallaabada hadda, oo la muujiyo ka hor intaadan bixin. Qorshayaasha sannadlaha ah iyo kaararka hadiyadda ma laha qiimo-dhimis.",
};
export const pricingText = (lang: string, code = "") => {
  const base = code.toLowerCase() === "eg" ? (EGYPT_PRICING_TEXT[lang] ?? EGYPT_PRICING_TEXT.en) : (PRICING_TEXT[lang] ?? PRICING_TEXT.en);
  const ladder = INTRO_LADDER_TEXT[lang];
  return ladder && !base.includes(ladder) ? `${base} ${ladder}` : base;
};

/** Stale generated copy: cancelled 3-day trial and/or token wording/numbers,
 *  in every language the country data ships in. The day-word list covers the
 *  generated locales (dies/ditë/dias/jours/Tage/giorni/дней/dni/zile/dage/
 *  dagar/dagen/gün/hari/araw/ngày/วัน/दिन/天/일/أيام/روز/ימים/dana/denní/
 *  päeva/dienas/ημερών/napos…); token stems likewise. A bare "3 steps" or
 *  "Web3" is not stale — the 3 must sit next to a day word. Broken copy left
 *  by the old number-stripper ("Plus , Pro , Ultra") is stale too. */
export const STALE_PRICING = new RegExp([
  "3\\s*[-–]?\\s*(?:day|dies|ditë|ditore|ditës|dias|días|jours|tage|tägig|giorni|дн|dni|zile|dage|dagar|dagen|gün|hari|araw|ngày|วัน|दिन|天|日間|일|أيام|ايام|روز|ימים|dana|denní|dny|dní|päeva|dienas|dienų|ημ[έε]ρ|päiv|daags|dnevn|денн|дзён|dager|napos|nap|diena|maalmood|օրյա|օր|დღე|kun|kunun|dita|ditësh)",
  "three[- ]day|٣\\s*(?:أيام|ايام)",
  // Cancelled 7-day free Plus trial, in the languages the data ships in.
  // "7 days a week" is not stale — the trial/free wording must be present.
  "7[- ]day free|try Plus free for 7|free trial|start (?:your )?free trial",
  "7 أيام مجانًا|يجربوا Plus مجانًا|تجربة Plus المجانية|ابدأ التجربة المجانية",
  "7 jours gratuits|essayer Plus gratuitement pendant 7|7 días gratis|probar Plus gratis durante 7|7 dias grátis|testar o Plus grátis por 7",
  "7 дней бесплатно|попробовать Plus бесплатно|7 Tage kostenlos|Plus 7 Tage kostenlos testen|7 dagen gratis|Plus 7 dagen gratis proberen|7 giorni gratuit|provare Plus gratis per 7",
  "۷ روز رایگان|免费试用 Plus|7 दिनों तक मुफ़्त|7 gün ücretsiz|kujaribu Plus bure kwa siku 7|ku tijaabin karaan bilaash 7 maalmood",
  "tokens?|jetons?|jetoan|токен|توكن|توکن|词元|トークン|토큰|टोकन|টোকেন|ٹوکن|โทเคน|թոքեն|ტოკენ|žeton|tocyn|tákn|tokenë|tokeni|tokenu|tokena|tokenov|tokenů|tokenit|tokenų|tokenia|tokenów|tokenuri",
  "\\b1[.,\\s]000[.,\\s]000\\b",
  // Remnant of the old number-stripper ("Free to start, no card. 000."):
  // a standalone 000 group not preceded by a digit/separator, so a real
  // "500,000" population figure is never stale.
  "(?<![\\d.,])000(?:[.,]000)*\\b",
  "Plus\\s*,\\s*Pro\\s*,?\\s*(?:and|e|y|et|und|i|și|و)?\\s*Ultra\\s*,?\\s*$",
].join("|"), "i");

/** Returns a copy with every stale pricing field replaced by correct public copy.
 *  Applied at serve time so all country pages (visible text, meta description and
 *  FAQ JSON-LD) stay truthful even though the generated data files still contain
 *  the old wording. Every copy field is walked — description/sub/manifesto/uses/
 *  chapters included — not only faq/steps/highlights/ui. Identity and asset
 *  fields (code/lang/dir/flag/images/landmarks) are never rewritten. */
/** Unproven capability claims in the generated copy, rewritten phrase by
 *  phrase (whole-field replacement would destroy otherwise good local
 *  copy): no separate/dedicated computer per bot — bots work in a cloud
 *  workspace — and no phone-call answering/scheduling claims; voice is
 *  in the app. Covers the languages the generated data actually ships
 *  these phrases in; the raw data files carry the same fixes. */
const CLAIM_FIXES: [RegExp, string][] = [
  // Phone-call claims (English generated copy).
  [/automated client call management/gi, "automated client follow-ups"],
  [/answering calls( 24\/7)?/gi, "replying in chat"],
  [/schedules (follow-up )?calls/gi, "schedules follow-ups"],
  [/bots & calls/gi, "bots & voice in the app"],
  [/, calls,/gi, ", voice in the app,"],
  // Separate-computer claims, per language.
  [/\b(?:dedicated|isolated|own|private|separate) (?:cloud )?computers?\b/gi, "cloud workspace"],
  [/\bvirtual computers?\b/gi, "cloud workspaces"],
  [/\bcloud computers\b/gi, "cloud workspaces"],
  [/\bcloud computer\b/gi, "cloud workspace"],
  [/computadoras (?:virtuales|aisladas|cloud)(?: en la nube)?/gi, "espacios de trabajo en la nube"],
  [/computadora (?:virtual|aislada|cloud)(?: en la nube)?/gi, "espacio de trabajo en la nube"],
  [/computador dedicado na nuvem/gi, "espaço de trabalho na nuvem"],
  [/os computadores rodam/gi, "os agentes trabalham"],
  [/ordinadors aïllats al núvol|ordinadors al núvol/gi, "espais de treball al núvol"],
  [/ordinador aïllat al núvol|ordinador al núvol/gi, "espai de treball al núvol"],
  [/computere cloud (?:izolate|dedicate)/gi, "spații de lucru în cloud"],
  [/computerele cloud(?: Ceyo)?/gi, "spațiile de lucru în cloud"],
  [/computerul cloud dedicat|propriul computer în cloud|computer în cloud/gi, "spațiu de lucru în cloud"],
  [/mașină virtuală izolată în cloud/gi, "spațiu de lucru în cloud"],
  [/(?:izolovan\w*|sopstven\w*|zasebni|lični|vlastit\w*) (?:cloud )?računar\w*/gi, "cloud radni prostor"],
  [/cloud računari/gi, "cloud radni prostori"],
  [/cloud računar\w*/gi, "cloud radni prostor"],
  [/izolovanim serverima/gi, "cloud radnom prostoru"],
  [/macchina virtuale cloud indipendente|ambiente informatico isolato|proprio cloud dedicato/gi, "spazio di lavoro cloud"],
  [/son propre ordinateur hébergé dans le cloud/gi, "son espace de travail cloud"],
  [/ordinateurs cloud/gi, "espaces de travail cloud"],
  [/serveur cloud dédié/gi, "espace de travail cloud"],
  [/ločenem računalniku v oblaku/gi, "prostoru za delo v oblaku"],
];
const fixClaims = (v: string) =>
  CLAIM_FIXES.reduce(
    (s, [rx, to]) => s.replace(rx, (m) => (m[0] === m[0].toUpperCase() && m[0] !== m[0].toLowerCase() ? to[0].toUpperCase() + to.slice(1) : to)),
    v,
  );

export function cleanCountryData(d: CountryData): CountryData {
  const fix = (v: string) => (STALE_PRICING.test(v) ? pricingText(d.lang, d.code) : fixClaims(v));
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return fix(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  const { code, lang, dir, flag, images, landmarks, ...copy } = d;
  const cleaned = { code, lang, dir, flag, images, landmarks, ...(walk(copy) as Omit<CountryData, "code" | "lang" | "dir" | "flag" | "images" | "landmarks">) };
  // Egypt's page must state the fixed local price above the plan cards too,
  // not only in the cards/FAQ (the generated copy carries no local price).
  if (code.toLowerCase() === "eg") cleaned.ui = { ...cleaned.ui, pricingBody: pricingText(lang, code) };
  else if (cleaned.ui?.pricingBody) {
    let body = cleaned.ui.pricingBody;
    if (INTRO_LADDER_TEXT[lang] && !body.includes(INTRO_LADDER_TEXT[lang])) body = `${body} ${INTRO_LADDER_TEXT[lang]}`;
    if (body !== cleaned.ui.pricingBody) cleaned.ui = { ...cleaned.ui, pricingBody: body };
  }
  return cleaned;
}

export function startFreeText(lang: string): string {
  return START_FREE[lang] ?? START_FREE.en;
}

/** Google font for scripts that Latin display fonts cannot draw. */
const SCRIPT_FONTS: Record<string, string> = {
  ar: "Noto Sans Arabic", fa: "Noto Sans Arabic", ur: "Noto Sans Arabic", he: "Noto Sans Hebrew", hi: "Noto Sans Devanagari", ne: "Noto Sans Devanagari",
  bn: "Noto Sans Bengali", ja: "Noto Sans JP", ko: "Noto Sans KR", th: "Noto Sans Thai", km: "Noto Sans Khmer", lo: "Noto Sans Lao", my: "Noto Sans Myanmar",
  si: "Noto Sans Sinhala", ka: "Noto Sans Georgian", hy: "Noto Sans Armenian", am: "Noto Sans Ethiopic",
};
export function scriptFont(lang: string, code: string): { family: string | null; stack: string } {
  const family = lang === "zh" ? (code === "tw" ? "Noto Sans TC" : "Noto Sans SC") : SCRIPT_FONTS[lang] ?? null;
  return { family, stack: `${family ? `"${family}",` : ""}"Noto Sans",system-ui,-apple-system,"Segoe UI",sans-serif` };
}
export const fontLink = (families: string[]) =>
  `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?${families.map((f) => `family=${f}`).join("&")}&display=swap">`;

export function pageHead(d: CountryData, origin: string, path: string, scriptFamily: string | null) {
  const url = origin + path;
  const image = d.images[0]?.src || `${origin}/og-image.jpg`;
  const imageAlt = d.images[0]?.alt || "Ceyo — your personal AI bots";
  // Only real markets are indexable; the other generated country pages are
  // thin localisations — served for visitors, kept out of search, and with
  // no hreflang alternates advertising them.
  const indexable = isIndexableCountry(d.code);
  const ld = [
    { "@context": "https://schema.org", "@type": "SoftwareApplication", name: "Ceyo", applicationCategory: "BusinessApplication", operatingSystem: "Web, Android", url, inLanguage: d.lang, areaServed: { "@type": "Country", name: d.nameEn },
      description: d.description, offers: plansFor(d.code, d.lang).map((p) => ({ "@type": "Offer", name: p.name, price: p.price, priceCurrency: p.currency })) },
    { "@context": "https://schema.org", "@type": "FAQPage", inLanguage: d.lang, mainEntity: d.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
    { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Ceyo", item: origin + "/" }, { "@type": "ListItem", position: 2, name: d.name, item: url }] },
  ];
  return `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(d.title)}</title><meta name="description" content="${esc(d.description)}">${indexable ? "" : '<meta name="robots" content="noindex,follow">'}<link rel="canonical" href="${esc(url)}">${indexable ? `<link rel="alternate" hreflang="${esc(d.lang)}-${d.code.toUpperCase()}" href="${esc(url)}"><link rel="alternate" hreflang="x-default" href="${esc(url)}">` : ""}<meta property="og:type" content="website"><meta property="og:site_name" content="Ceyo"><meta property="og:title" content="${esc(d.title)}"><meta property="og:description" content="${esc(d.description)}"><meta property="og:url" content="${esc(url)}"><meta property="og:locale" content="${esc(d.lang)}_${d.code.toUpperCase()}"><meta property="og:image" content="${esc(image)}"><meta property="og:image:alt" content="${esc(imageAlt)}"><meta name="twitter:image" content="${esc(image)}"><meta name="twitter:image:alt" content="${esc(imageAlt)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(d.title)}"><meta name="twitter:description" content="${esc(d.description)}"><link rel="icon" href="/favicon.ico?v=ceyo-official-2" sizes="16x16 32x32 48x48 64x64"><link rel="icon" type="image/png" sizes="192x192" href="/app-icon-192.png?v=ceyo-official-2"><link rel="apple-touch-icon" sizes="180x180" href="/app-icon-180.png?v=ceyo-official-2">${scriptFamily ? fontLink([scriptFamily.replace(/ /g, "+") + ":wght@400;500;600;700"]) : ""}<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>`;
}

/** Splits text into word spans in the browser (Intl.Segmenter keeps Arabic, Thai and CJK shaping intact). */
export const SPLIT_JS = `function ceyoSplit(el,unit){var t=el.textContent;el.textContent='';var lang=document.documentElement.lang;var parts=[];try{var s=new Intl.Segmenter(lang,{granularity:unit==='char'&&!/^(ar|fa|ur|he|hi|ne|bn|th|km|lo|my|si|am)$/.test(lang)?'grapheme':'word'});for(var x of s.segment(t))parts.push(x.segment)}catch(e){parts=t.split(/(\\s+)/)}var out=[];parts.forEach(function(p){if(/^\\s+$/.test(p)){el.appendChild(document.createTextNode(p));return}var sp=document.createElement('span');sp.className='sx';sp.textContent=p;el.appendChild(sp);out.push(sp)});return out}`;

/** One reveal-on-scroll helper used by every design. */
export const REVEAL_JS = `(function(){var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}})},{threshold:.15});document.querySelectorAll('.rv').forEach(function(el){io.observe(el)})})();`;

export const faqList = (d: CountryData, cls = "faq") =>
  `<div class="${cls}">${d.faq.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join("")}</div>`;

/** Page shell. The injected rules guarantee focus visibility, a skip link,
 *  44px footer touch targets, and letter-spacing:0 in RTL — the designs'
 *  negative tracking would disconnect Arabic letterforms. */
export function doc(ctx: Ctx, css: string, body: string, js = "") {
  const { d } = ctx;
  return `<!DOCTYPE html><html lang="${esc(d.lang)}" dir="${d.dir === "rtl" ? "rtl" : "ltr"}"><head>${ctx.head}<style>${css}a:focus-visible,summary:focus-visible{outline:2px solid currentColor;outline-offset:3px}.ceyo-skip{position:absolute;inset-inline-start:16px;top:-60px;z-index:99;background:#111;color:#fff;padding:10px 18px;border-radius:999px}.ceyo-skip:focus{top:12px}[dir="rtl"] *{letter-spacing:0!important}.ft-top nav a,.ft-brand{display:inline-flex;align-items:center;min-height:44px}</style></head><body><a class="ceyo-skip" href="#pricing">Skip to pricing</a>${body}<script>${SPLIT_JS}${REVEAL_JS}${js}</script></body></html>`;
}

/** Footer: every country (in its own language) and every comparison page. */
export function footer(ctx: Ctx, cls = "ft") {
  const { d } = ctx;
  return `<footer class="${cls}"><div class="ft-top"><a class="ft-brand" href="/">Ceyo</a><nav><a href="#uses">${esc(ui(d, "features", "Features"))}</a><a href="#pricing">${esc(ui(d, "pricing", "Pricing"))}</a><a href="#faq">${esc(ui(d, "faq", "FAQ"))}</a><a href="/compare">${esc(ui(d, "compare", "Compare"))}</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/subscription-terms">Subscription &amp; refunds</a><a href="/cookies">Cookies</a><a href="/contact">Contact</a></nav></div>${ctx.links}<p class="ft-c">© 2026 Ceyo by Megsy · ${esc(ui(d, "rights", "All rights reserved"))}</p></footer>`;
}

const hexRgb = (h: string) => { const m = /^#?([0-9a-f]{6})$/i.exec((h || "").trim()); const n = m ? parseInt(m[1], 16) : 0x5b7cf0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const lum = (h: string) => { const [r, g, b] = hexRgb(h); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
/** Mixes two hex colours (t = share of b). */
export function mix(a: string, b: string, t: number) {
  const x = hexRgb(a), y = hexRgb(b);
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("");
}
/** Most usable flag colour: skips near-white/near-black. */
export function flagAccent(d: CountryData, fallback = "#5b7cf0") {
  const ok = (d.flag || []).filter((c) => /^#?[0-9a-f]{6}$/i.test(c?.trim?.() ?? "") && lum(c) > 0.12 && lum(c) < 0.85);
  return { a: ok[0] ?? fallback, b: ok[1] ?? ok[0] ?? fallback };
}
