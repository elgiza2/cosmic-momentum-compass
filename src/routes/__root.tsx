import {
  Outlet,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  Link,
} from "@tanstack/react-router";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";

import "../styles/app.css";
import { reportLovableError } from "../lib/lovable-error-reporting";
import CookieConsentBanner from "../components/common/CookieConsentBanner";
import { PLAN_PRICES } from "../lib/payments/plans";

// First-paint colours match the stored theme. No splash screen.
const BOOT_STYLE = `
:root { color-scheme: dark; }
html, body { background-color: #000000; margin: 0; }
#root { min-height: 100dvh; background-color: #000000; }
html[data-theme="dark"] { color-scheme: dark; }
html[data-theme="dark"], html[data-theme="dark"] body { background-color: #000000; }
html[data-theme="dark"] #root { background-color: #000000; }
html[data-theme="light"] { color-scheme: light; }
html[data-theme="light"], html[data-theme="light"] body, html[data-theme="light"] #root { background-color: #fff; }
#root:empty::before { content: ""; display: block; margin: 20px; height: 120px; border-radius: 14px; background: transparent; }
/* Boot shell: chat frame painted instantly, never a black screen. */
.ceyo-boot-shell { position: fixed; inset: 0; background: #000; } html[data-theme="dark"] .ceyo-boot-shell { background: #000; }
.ceyo-boot-head { display: flex; align-items: center; gap: 10px; padding: calc(max(14px, env(safe-area-inset-top)) + 8px) 16px 0; }
.ceyo-boot-menu { display: flex; flex-direction: column; gap: 5px; padding: 10px 4px; }
.ceyo-boot-menu i { display: block; height: 2px; width: 20px; border-radius: 2px; background: #fff; }
.ceyo-boot-menu i:nth-child(2) { width: 14px; }
.ceyo-boot-pill { display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 16px 0 6px; border-radius: 999px; background: #262626; }
.ceyo-boot-dot { width: 28px; height: 28px; border-radius: 50%; background: #d62976; }
.ceyo-boot-name { width: 44px; height: 12px; border-radius: 6px; background: #3a3a3c; }
.ceyo-boot-composer { position: absolute; left: 16px; right: 16px; bottom: max(14px, env(safe-area-inset-bottom)); height: 52px; border-radius: 26px; background: #262626; display: flex; align-items: center; justify-content: space-between; padding: 0 18px; color: #fff; font-size: 22px; }
.ceyo-boot-plus::before { content: "+"; }
.ceyo-boot-wave { display: flex; align-items: center; gap: 3px; }
.ceyo-boot-wave i { width: 3px; border-radius: 2px; background: #fff; }
.ceyo-boot-wave i:nth-child(1) { height: 10px; } .ceyo-boot-wave i:nth-child(2) { height: 18px; }
.ceyo-boot-wave i:nth-child(3) { height: 14px; } .ceyo-boot-wave i:nth-child(4) { height: 8px; }
html[data-theme="light"] .ceyo-boot-shell { background: #fff; }
html[data-theme="light"] .ceyo-boot-menu i, html[data-theme="light"] .ceyo-boot-wave i { background: #1c1c1e; }
html[data-theme="light"] .ceyo-boot-pill, html[data-theme="light"] .ceyo-boot-composer { background: #f0f0f2; color: #1c1c1e; }
html[data-theme="light"] .ceyo-boot-name { background: #d8d8dc; }
@keyframes ceyo-boot { 0%{opacity:.35} 50%{opacity:.7} 100%{opacity:.35} }
`;


const THEME_BOOT_SCRIPT = `
(function(){try{
  var h=document.documentElement,m=localStorage.getItem("megsy_theme")||"dark",p=location.pathname;
  var landingHost=(location.hostname==="ceyo.si"||location.hostname==="www.ceyo.si")&&!/^\\/(auth|welcome|settings|chat|bots|groups)(\\/|$)/.test(p);
  var t = (landingHost || /^\\/(checkout|pricing|terms|privacy|refund|subscription-terms|bot-terms|company|about|contact|help|faq|features|bots|download|gift|referral)(\\/|$)/.test(p)) ? "light":/^\\/(auth|login|signin|sign-in|signup|sign-up|register|reset-password)(\\/|$)/.test(p)?"dark":m==="system"?(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):(m==="light"?"light":"dark");
  if((location.hostname==="web.ceyo.si"||location.hostname==="app.ceyo.si")&&!/^\\/(checkout|pricing|terms|privacy|refund|subscription-terms|bot-terms|company|about|contact|help|faq|features|bots|download|gift|referral)/.test(p))t="dark";h.setAttribute("data-theme",t);
  h.classList.toggle("dark",t==="dark");
  h.classList.toggle("light",t==="light");
  h.style.colorScheme=t;h.style.backgroundColor=t==="light"?"#ffffff":"#000000";
  var lg=(localStorage.getItem("ceyo_language")||localStorage.getItem("app_lang")||localStorage.getItem("language")||"en").toLowerCase();
  if(lg==="system")lg="en";
  var base=lg.split("-")[0];
  h.setAttribute("lang",lg==="ar-eg"?"ar":lg);
  h.setAttribute("dir",(base==="ar"||base==="fa"||base==="ur")?"rtl":"ltr");
  var a=localStorage.getItem("megsy_accent");if(a==="telegram"||a==="blue"||a==="ocean"){localStorage.removeItem("megsy_accent");a=null;}if(a&&a!=="mono")h.setAttribute("data-accent",a);
}catch(e){}})();
`;

const CRITICAL_STYLE = `html{background:#0a0a0a;color:#f5f0ea}html.light{background:#faf7f2;color:#17130f}body{margin:0;background:inherit;color:inherit;font-family:"Readex Pro","Cairo","Noto Sans Arabic","Segoe UI",system-ui,sans-serif}*{box-sizing:border-box}`;
const GARAMOND_STYLE = `
@font-face {
  font-family: "ITC Garamond Std Narrow"; font-weight: 300; font-style: normal; font-display: swap;
  src: url("https://res.cloudinary.com/dgupuutfn/raw/upload/v1783596334/ITCGaramondStd-LtNarrow_i2zcip.woff2") format("woff2"),
       url("https://res.cloudinary.com/dgupuutfn/raw/upload/v1783596334/ITCGaramondStd-LtNarrow_soc5vc.woff") format("woff");
}
@font-face {
  font-family: "ITC Garamond Std Narrow"; font-weight: 400; font-style: normal; font-display: swap;
  src: url("https://res.cloudinary.com/dgupuutfn/raw/upload/v1783596334/ITCGaramondStd-BkNarrow_xjfoc0.woff2") format("woff2"),
       url("https://res.cloudinary.com/dgupuutfn/raw/upload/v1783596334/ITCGaramondStd-BkNarrow_xjfoc0.woff") format("woff");
}
@font-face {
  font-family: "ITC Garamond Std Narrow"; font-weight: 400; font-style: italic; font-display: swap;
  src: url("https://res.cloudinary.com/dgupuutfn/raw/upload/v1783596334/ITCGaramondStd-BkNarrowIta_hiy9ld.woff2") format("woff2"),
       url("https://res.cloudinary.com/dgupuutfn/raw/upload/v1783596334/ITCGaramondStd-BkNarrowIta_rlarxo.woff") format("woff");
}
@font-face {
  font-family: "ITC Garamond Std Narrow"; font-weight: 500; font-style: normal; font-display: swap;
  src: url("https://res.cloudinary.com/dgupuutfn/raw/upload/v1783596334/ITCGaramondStd-BkNarrow_xjfoc0.woff2") format("woff2"),
       url("https://res.cloudinary.com/dgupuutfn/raw/upload/v1783596334/ITCGaramondStd-BkNarrow_xjfoc0.woff") format("woff");
}
`;

const TELEGRAM_SCRIPT = `(function () {
  try {
    var inTelegram = /[?#&]tgWebApp/.test(location.href) || "TelegramWebviewProxy" in window || /Telegram/i.test(navigator.userAgent) || sessionStorage.getItem("ceyo-in-telegram")==="1"; if(inTelegram){try{sessionStorage.setItem("ceyo-in-telegram","1")}catch(e){}}
    if (!inTelegram) return;
    document.documentElement.classList.add("in-telegram");
    document.documentElement.style.setProperty("--safe-top", "112px");
    var s = document.createElement("script");
    s.src = "https://telegram.org/js/telegram-web-app.js";
    s.async = false;
    document.head.appendChild(s);
    var tries = 0;
    var go = function () {
      var tg = window.Telegram && window.Telegram.WebApp;
      if (tg) {
        try { tg.ready(); } catch (e) {}
        try { tg.expand(); } catch (e) {}
        try { if (!tg.isFullscreen && tg.requestFullscreen && (!tg.isVersionAtLeast || tg.isVersionAtLeast("8.0"))) tg.requestFullscreen(); } catch (e) {}
        if (tg.isFullscreen) return;
      }
      if (++tries < 60) setTimeout(go, 100);
    };
    go();
    var noPip = function () { try { if (document.pictureInPictureElement && document.exitPictureInPicture) document.exitPictureInPicture(); } catch (e) {} document.querySelectorAll("video").forEach(function (v) { try { v.disablePictureInPicture = true; if (!v.hasAttribute("disablepictureinpicture")) v.setAttribute("disablepictureinpicture",""); if (v.hasAttribute("controls")) v.removeAttribute("controls"); v.autoplay = false; if (v.hasAttribute("autoplay")) v.removeAttribute("autoplay"); if (v.preload !== "none") v.preload = "none"; if (!v.paused) v.pause(); } catch (e) {} }); };
    document.addEventListener("DOMContentLoaded", noPip);
    document.addEventListener("play", function (e) { try { if (e.target && e.target.tagName === "VIDEO") { e.target.pause(); } } catch (err) {} }, true);
    try { new MutationObserver(noPip).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
    setInterval(noPip, 1000);
    try{var cur=(document.querySelector('meta[name="ceyo-build"]')||{}).content||"";fetch(location.pathname+"?__ceyo_v="+Date.now(),{cache:"no-store",headers:{"cache-control":"no-cache"}}).then(function(r){return r.text()}).then(function(t){var m=t.match(/name="ceyo-build" content="([^"]+)"/);if(m&&cur&&m[1]!==cur&&sessionStorage.getItem("ceyo-vtried")!==m[1]){sessionStorage.setItem("ceyo-vtried",m[1]);var u=new URL(location.href);u.searchParams.set("v",m[1].split(" ")[0]);location.replace(u.toString())}}).catch(function(){})}catch(e){}
  } catch (e) {}
})();`;

const TELEGRAM_STYLE = `html.in-telegram{--safe-top:112px!important}html.in-telegram [data-app-sidebar-panel]>:first-child{padding-top:120px!important;height:auto!important;min-height:56px}html.in-telegram .app-floating-controls{top:120px!important}html.in-telegram :is(.hub-home-header,.hub-chat-header,.ceyo-top,.cx-head,.cx-sub-head,header.sticky,[data-app-header],.app-header,.mobile-header){padding-top:118px!important}html body section.cbox-screen.cbox-tg{--safe-top:64px!important;background:rgb(0 0 0/45%)!important;backdrop-filter:blur(8px) saturate(1.2)!important;align-items:flex-end!important;padding-top:72px!important}html.in-telegram .ceyo-plans{--safe-top:56px!important}html.in-telegram .paywall-scroll{padding-top:80px!important}`;
const GTM_SCRIPT = `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','GTM-NBZ77LRT');`;

// Meta dataset 1474535754148962 is the documented Ceyo dataset (connected
// to the Ceyo ad account; see src/lib/analytics/metaPixel.ts). A second
// dataset (2321967525258219) was also initialised here with no record of
// what it belongs to, splitting PageView/conversion signal across two
// datasets. It is disabled by default; set VITE_META_SECONDARY_DATASET_ID
// at build time only if that dataset is confirmed intentional.
const META_SECONDARY_DATASET_ID = (
  (import.meta.env.VITE_META_SECONDARY_DATASET_ID as string | undefined)?.trim() || ""
).replace(/[^0-9]/g, "");
const META_PIXEL_SCRIPT = `!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}(window, document,'script',
'https://connect.facebook.net/en_US/fbevents.js');
${META_SECONDARY_DATASET_ID ? `fbq('init', '${META_SECONDARY_DATASET_ID}');` : ""}
fbq('init', '1474535754148962');
fbq('track', 'PageView');`;

// GA4 (new property G-0GGDK28X15) — single GA path: direct gtag.js loaded
// consent-gated in the same loader as GTM/Meta/Clarity. The published old
// GTM container GTM-NBZ77LRT was fetched and checked 2 Jan 2027: it carries
// no GA measurement ID, so it fires no GA4 page_view and adding this config
// cannot double-count. Old GTM + old Meta Pixel stay untouched (package
// option b); the new Meta pixel does not exist yet and is not replaced here.
const GA4_SCRIPT = `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}var ga4s=document.createElement("script");ga4s.async=true;ga4s.src="https://www.googletagmanager.com/gtag/js?id=G-0GGDK28X15";document.head.appendChild(ga4s);gtag("js",new Date());gtag("config","G-0GGDK28X15");`;

const CLARITY_SCRIPT = `(function(c,l,a,r,i,t,y){
    c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
    t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
    y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
})(window, document, "clarity", "script", "ythzqtrpnz");`;

// Optional tracking (GTM, Meta Pixel, Microsoft Clarity) loads ONLY after
// the visitor accepts in the cookie banner — never before, never on reject,
// never under Do-Not-Track, and not inside the Android app WebView. The
// stored flag ("megsy_cookies_accepted" === "true") and the
// "megsy:cookies-accepted" event are written by
// src/lib/analytics/consent.ts; keep the strings in sync.
const CONSENT_GATED_TRACKING_SCRIPT = `(function(){
  var loaded=false;
  var load=function(){
    if(loaded)return;
    try{
      if(localStorage.getItem("megsy_cookies_accepted")!=="true")return;
      if(navigator.doNotTrack==="1")return;
      if("MegsyAndroid" in window)return;
    }catch(e){return;}
    loaded=true;
    var inject=function(code){var s=document.createElement("script");s.textContent=code;document.head.appendChild(s);};
    inject(${JSON.stringify(GTM_SCRIPT)});
    inject(${JSON.stringify(META_PIXEL_SCRIPT)});
    inject(${JSON.stringify(GA4_SCRIPT)});
    inject(${JSON.stringify(CLARITY_SCRIPT)});
  };
  load();
  window.addEventListener("megsy:cookies-accepted",load);
})();`;

const DEFERRED_FONTS_SCRIPT = `(function () {
  var MAIN =
    "https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700&family=Noto+Sans+Arabic:wght@400;600;700&family=Readex+Pro:wght@400;500;600;700&display=swap";
  var HREF =
    "https://fonts.googleapis.com/css2?family=Inter:wght@700&family=Instrument+Serif:ital@0;1&family=DM+Sans:wght@400;500;600;700&family=Tajawal:wght@400;500;700&family=Playfair+Display:wght@400&family=Sora:wght@400;500;600;700;800&family=Manrope:wght@400;500;600;700&family=Google+Sans:wght@500&display=swap";
  var EXTRA =
    "https://db.onlinewebfonts.com/c/e66905e07608167a84e6ad52f638c3c6?family=Helvetica+Now+Var";
  function add(href) {
    var l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = href;
    document.head.appendChild(l);
  }
  function go() {
    // Main text fonts start now, async: first paint never waits on Google
    // Fonts, and swap keeps text visible in the fallback meanwhile.
    add(MAIN);
    try {
      var c = navigator.connection || {};
      if (c.saveData) return;
      if (/2g/.test(c.effectiveType || "")) return;
    } catch (e) {}
    var run = function () { add(HREF); };
    if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 3000 });
    else setTimeout(run, 800);
  }
  go();
})();`;

const ORG_JSON_LD = JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://ceyo.si/#organization",
      name: "Ceyo",
      alternateName: ["Ceyo AI", "ceyo.si"],
      slogan: "Personal AI agents that do whole projects",
      url: "https://ceyo.si/",
      logo: "https://ceyo.si/app-icon-512.png",
      sameAs: ["https://x.com/ceyo_ai", "https://www.producthunt.com/products/ceyo-2", "https://t.me/Ceyoai", "https://www.reddit.com/user/ceyoai/"],
      founder: { "@type": "Person", name: "Hamza Hassan Elgzairy", url: "https://www.linkedin.com/in/hamzame" },
      description:
        "Ceyo is a team of personal AI bots that work on whole projects in a cloud workspace — research, code, files, web browsing and voice in the app. Free to start, no card.",
    },
    {
      "@type": "WebSite",
      "@id": "https://ceyo.si/#website",
      name: "Ceyo",
      alternateName: "Ceyo AI",
      url: "https://ceyo.si/",
      publisher: { "@id": "https://ceyo.si/#organization" },
      inLanguage: ["en", "ar", "es", "fr", "de", "pt", "ru", "tr", "hi", "zh"],
    },
    {
      "@type": "SoftwareApplication",
      "@id": "https://ceyo.si/#software",
      name: "Ceyo",
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web, Android, Windows",
      url: "https://ceyo.si/",
      description:
        "Personal AI bots that work on whole projects in a cloud workspace. Free to start, no card.",
      offers: {
        "@type": "AggregateOffer",
        priceCurrency: "USD",
        lowPrice: PLAN_PRICES.plus.monthly,
        highPrice: PLAN_PRICES.ultra.monthly,
        offerCount: 3,
        offers: (["plus", "pro", "ultra"] as const).map((tier) => ({ "@type": "Offer", name: `Ceyo ${tier} monthly`, price: PLAN_PRICES[tier].monthly, priceCurrency: "USD", availability: "https://schema.org/InStock" })),
      },
      publisher: { "@id": "https://ceyo.si/#organization" },
    },
  ],
});

const SPECULATION_RULES = JSON.stringify({
  prefetch: [{ source: "list", urls: ["/pricing", "/welcome"], eagerness: "moderate" }],
});

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold">404</h1>
        <h2 className="mt-4 text-xl font-semibold">Page not found</h2>
        <p className="mt-2 text-sm opacity-70">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md border px-4 py-2 text-sm font-medium"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight">This page didn't load</h1>
        <p className="mt-2 text-sm opacity-70">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md border px-4 py-2 text-sm font-medium"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border px-4 py-2 text-sm font-medium"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

declare const __CEYO_BUILD__: string;

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "ceyo-build",
        content: typeof __CEYO_BUILD__ === "string" ? __CEYO_BUILD__ : "local" },
      {
        name: "viewport",
        content:
          "width=device-width, initial-scale=1.0, viewport-fit=cover, interactive-widget=resizes-content",
      },
      { name: "google", content: "notranslate" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "Ceyo" },
      { name: "application-name", content: "Ceyo" },
      { name: "theme-color", content: "#000000" },
      // No global robots meta: indexability is per-host via X-Robots-Tag
      // (robotsTagFor) so web/Lovable duplicates are noindex while ceyo.si
      // stays indexable by default.
      { name: "format-detection", content: "telephone=no" },
      { title: "Ceyo — Personal AI Bots That Do Whole Projects" },
      {
        name: "description",
        content:
          "Ceyo gives you a team of personal AI bots working in a cloud workspace to research, code, browse and finish whole projects. Free to start, no card.",
      },
      {
        property: "og:title",
        content: "Ceyo — Personal AI Bots That Do Whole Projects",
      },
      {
        property: "og:description",
        content:
          "Ceyo gives you a team of personal AI bots working in a cloud workspace to research, code, browse and finish whole projects. Free to start, no card.",
      },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "Ceyo" },
      { property: "og:locale", content: "en_US" },
      { property: "og:locale:alternate", content: "ar_EG" },
      // E1: social card image — the fur-ball logo, served from the canonical brand host.
      { property: "og:image", content: "https://ceyo.si/og-image.jpg" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: "Ceyo — your personal AI bots" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: "https://ceyo.si/og-image.jpg" },
      { name: "twitter:image:alt", content: "Ceyo — your personal AI bots" },
    ],
    links: [
      // Ceyo official icon only (never Lovable's) — versioned to bust Google's favicon cache.
      { rel: "icon", href: "/favicon.ico?v=ceyo-official-2", sizes: "16x16 32x32 48x48 64x64" },
      { rel: "icon", type: "image/png", sizes: "64x64", href: "/favicon.png?v=ceyo-official-2" },
      { rel: "icon", type: "image/png", sizes: "32x32", href: "/app-icon-32.png?v=ceyo-official-2" },
      { rel: "icon", type: "image/png", sizes: "192x192", href: "/app-icon-192.png?v=ceyo-official-2" },
      { rel: "icon", type: "image/png", sizes: "512x512", href: "/app-icon-512.png?v=ceyo-official-2" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/app-icon-180.png?v=ceyo-official-2" },
      { rel: "manifest", href: "/site.webmanifest" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "preconnect",
        href: "https://kcrssdgsefhpzoidlhhm.supabase.co",
        crossOrigin: "anonymous",
      },
      { rel: "dns-prefetch", href: "https://kcrssdgsefhpzoidlhhm.supabase.co" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

// AdRoll retargeting pixel. Loaded lazily after the app is interactive so the
// third-party request never competes with the first paint, and re-fired on SPA
// navigation because the loader only counts one pageView per document.
// IMPORTANT: the tag only starts after the visitor accepted cookies through
// Ceyo's own banner (megsy_cookies_accepted === "true"), never under
// Do-Not-Track, and it stops firing if consent is later rejected — the
// same rule as GTM/Meta/Clarity and the cookies-page promise. Loading it earlier
// makes AdRoll/NextRoll show its full-screen Didomi consent dialog, which
// covers the pricing/checkout UI.
const ADROLL_SCRIPT = `
(function(){
  var allowed = function(){
    try {
      if (navigator.doNotTrack === "1") return false;
      return localStorage.getItem("megsy_cookies_accepted") === "true";
    } catch (e) { return false; }
  };
  var start = function(){
    if (!allowed()) return;
    if (window.__adroll_loaded) return;
    var w = window, d = document;
    // Consent was already collected by Ceyo's own banner: suppress the
    // AdRoll/NextRoll (Didomi) dialog, which otherwise overlays the whole app
    // and swallows clicks on the chat composer and the checkout buttons.
    try {
      var cs = d.createElement('style');
      cs.textContent = '#adroll_consent_container,#adroll_consent_banner,#didomi-host,.didomi-popup-open,.adroll_consent_container{display:none!important;pointer-events:none!important;visibility:hidden!important}';
      d.head.appendChild(cs);
      var strip = function(){
        var nodes = d.querySelectorAll('#adroll_consent_container,#didomi-host');
        for (var i = 0; i < nodes.length; i++) { try { nodes[i].remove(); } catch (er) {} }
        d.documentElement.classList.remove('didomi-popup-open');
        d.body && d.body.classList.remove('didomi-popup-open');
      };
      new MutationObserver(strip).observe(d.documentElement, { childList: true, subtree: true });
      strip();
    } catch (er) {}

    w.adroll_adv_id = "U7L76NUFIBDU5JJZWFGSPY";
    w.adroll_pix_id = "YH6HQKQYMVBAFP6KK4M5WU";
    w.adroll_version = "2.0";
    w.adroll_tag_source = w.adroll_tag_source || "manual";
    w.__adroll_loaded = true;
    w.adroll = w.adroll || [];
    w.adroll.f = ['setProperties','identify','track','identify_email','get_cookie'];
    for (var a = 0; a < w.adroll.f.length; a++) {
      w.adroll[w.adroll.f[a]] = w.adroll[w.adroll.f[a]] || (function(n){
        return function(){ w.adroll.push([n, arguments]); };
      })(w.adroll.f[a]);
    }
    var e = d.createElement('script');
    var o = d.getElementsByTagName('script')[0];
    e.async = 1;
    e.src = "https://s.adroll.com/j/" + w.adroll_adv_id + "/roundtrip.js";
    o.parentNode.insertBefore(e, o);
    w.adroll.track("pageView");
    var last = location.pathname;
    var onNav = function(){
      if (location.pathname === last) return;
      last = location.pathname;
      if (!allowed()) return;
      try { w.adroll.track("pageView"); } catch (err) {}
    };
    w.addEventListener("megsy:navigation", onNav);
    w.addEventListener("popstate", onNav);
    // If consent arrives after boot (user clicks Accept in the Ceyo banner),
    // start the pixel then.
    w.addEventListener("megsy:cookies-accepted", start);
  };
  if (window.requestIdleCallback) requestIdleCallback(start, { timeout: 4000 });
  else setTimeout(start, 2500);
})();
`;

/** Reloads once when the app's startup file was replaced by an update before it finished loading. */
const ENTRY_RECOVERY_SCRIPT = `(function(){var K="ceyo-entry-reload";function r(e){var m=String((e&&(e.reason&&e.reason.message||e.message))||"");if(!/Failed to fetch dynamically imported module|Importing a module script failed/i.test(m))return;try{var t=+sessionStorage.getItem(K)||0;if(Date.now()-t<15000)return;sessionStorage.setItem(K,String(Date.now()))}catch(_){}location.reload()}addEventListener("error",r);addEventListener("unhandledrejection",r)})();`;

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" dir="ltr" className="dark" translate="no" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: CONSENT_GATED_TRACKING_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: ENTRY_RECOVERY_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        <style dangerouslySetInnerHTML={{ __html: CRITICAL_STYLE }} />
        <style dangerouslySetInnerHTML={{ __html: BOOT_STYLE }} />
        <style dangerouslySetInnerHTML={{ __html: GARAMOND_STYLE }} />
        <style dangerouslySetInnerHTML={{ __html: TELEGRAM_STYLE }} />
        <script dangerouslySetInnerHTML={{ __html: TELEGRAM_SCRIPT }} />
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: DEFERRED_FONTS_SCRIPT }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ORG_JSON_LD }} />
        <script type="speculationrules" dangerouslySetInnerHTML={{ __html: SPECULATION_RULES }} />
      </head>
      <body>
        {/* No noscript GTM/Meta trackers: without JavaScript there is no
            consent banner, so optional tracking must not fire at all. */}
        <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
          <defs>
            <filter id="megsy-glass-warp" x="-10%" y="-10%" width="120%" height="120%">
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.008 0.014"
                numOctaves="2"
                seed="7"
                result="noise"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="noise"
                scale="28"
                xChannelSelector="R"
                yChannelSelector="G"
              />
            </filter>
            {/* A tighter wavelength for small panes: at 0.045 the noise varies on
                roughly the same pitch as the dotted canvas, so a pane's rim really
                drags the dots with it instead of shifting the whole grid evenly. */}
            <filter
              id="megsy-glass-warp-tight"
              x="-20%"
              y="-20%"
              width="140%"
              height="140%"
            >
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.045 0.05"
                numOctaves="2"
                seed="9"
                result="noise"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="noise"
                scale="16"
                xChannelSelector="R"
                yChannelSelector="G"
              />
            </filter>
          </defs>
        </svg>
        <div id="root">{children}</div>
        {/* Private app navigation uses cached route chunks, not whole-page prerenders. */}
        <script dangerouslySetInnerHTML={{ __html: ADROLL_SCRIPT }} />
        <Scripts />
      </body>
    </html>
  );
}

export function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
      <CookieConsentBanner />
    </QueryClientProvider>
  );
}
