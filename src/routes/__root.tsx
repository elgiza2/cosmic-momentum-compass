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
#root:empty::before { content: ""; display: block; margin: 20px; height: 120px; border-radius: 14px; background: rgba(127,127,127,.22); animation: ceyo-boot 1.2s ease-in-out infinite; }
@keyframes ceyo-boot { 0%{opacity:.35} 50%{opacity:.7} 100%{opacity:.35} }
`;


const THEME_BOOT_SCRIPT = `
(function(){try{
  var h=document.documentElement,m=localStorage.getItem("megsy_theme")||"dark",p=location.pathname;
  var t=/^\\/(auth|login|signin|sign-in|signup|sign-up|register|reset-password)(\\/|$)/.test(p)?"dark":m==="system"?(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):(m==="light"?"light":"dark");
  h.setAttribute("data-theme",t);
  h.classList.toggle("dark",t==="dark");
  h.classList.toggle("light",t==="light");
  h.style.colorScheme=t;
  var a=localStorage.getItem("megsy_accent");if(a==="telegram"||a==="blue"||a==="ocean"){localStorage.removeItem("megsy_accent");a=null;}if(a&&a!=="mono")h.setAttribute("data-accent",a);
}catch(e){}})();
`;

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
    var inTelegram =
      /[?#&]tgWebApp/.test(location.href) ||
      "TelegramWebviewProxy" in window ||
      /Telegram/i.test(navigator.userAgent);
    if (!inTelegram) return;
    document.write('<script src="https://telegram.org/js/telegram-web-app.js"><\\/script>');
  } catch (e) {}
})();`;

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
    inject(${JSON.stringify(CLARITY_SCRIPT)});
  };
  load();
  window.addEventListener("megsy:cookies-accepted",load);
})();`;

const DEFERRED_FONTS_SCRIPT = `(function () {
  var HREF =
    "https://fonts.googleapis.com/css2?family=Inter:wght@700&family=Instrument+Serif:ital@0;1&family=DM+Sans:wght@400;500;600;700&family=Cairo:wght@400;500;600;700&family=Tajawal:wght@400;500;700&family=Readex+Pro:wght@400;500;600;700&family=Playfair+Display:ital,wght@0,400;0,500;0,600;1,400;1,500;1,600&family=Sora:wght@400;500;600;700;800&family=Manrope:wght@400;500;600;700&family=Google+Sans:wght@500&display=swap";
  var EXTRA =
    "https://db.onlinewebfonts.com/c/e66905e07608167a84e6ad52f638c3c6?family=Helvetica+Now+Var";
  function add(href) {
    var l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = href;
    document.head.appendChild(l);
  }
  function go() {
    try {
      var c = navigator.connection || {};
      if (c.saveData) return;
      if (/2g/.test(c.effectiveType || "")) return;
    } catch (e) {}
    var run = function () { add(HREF); };
    if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 3000 });
    else setTimeout(run, 800);
  }
  if (document.readyState === "complete") go();
  else window.addEventListener("load", go, { once: true });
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
      inLanguage: ["en", "ar"],
    },
    {
      "@type": "SoftwareApplication",
      "@id": "https://ceyo.si/#software",
      name: "Ceyo",
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      url: "https://ceyo.si/",
      description:
        "Personal AI bots that work on whole projects in a cloud workspace. Free to start, no card; monthly intro pricing by plan for months one to three — Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36 — then Plus $20, Pro $60, Ultra $120 a month (Egypt Plus EGP 350/month or EGP 3,500/year, Pro EGP 1,050 or EGP 10,500, Ultra EGP 2,100 or EGP 21,000).",
      offers: {
        "@type": "AggregateOffer",
        priceCurrency: "USD",
        lowPrice: "1",
        highPrice: "120",
        availability: "https://schema.org/InStock",
      },
      publisher: { "@id": "https://ceyo.si/#organization" },
    },
  ],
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

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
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
      { rel: "preconnect", href: "https://d8j0ntlcm91z4.cloudfront.net", crossOrigin: "anonymous" },
      { rel: "dns-prefetch", href: "https://d8j0ntlcm91z4.cloudfront.net" },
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
        <style dangerouslySetInnerHTML={{ __html: BOOT_STYLE }} />
        <style dangerouslySetInnerHTML={{ __html: GARAMOND_STYLE }} />
        <script dangerouslySetInnerHTML={{ __html: TELEGRAM_SCRIPT }} />
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: DEFERRED_FONTS_SCRIPT }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ORG_JSON_LD }} />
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
