/**
 * Consent-gated GTM/Meta/Clarity for the static marketing pages
 * (landing/pricing/locale/country/guide/compare), which bypass the app
 * shell in __root.tsx and previously had no tags and no cookie banner —
 * ad clicks there produced no PageView and no retargeting entry.
 * Same consent keys as consent.ts / __root.tsx; nothing loads before an
 * explicit accept, and Do-Not-Track always wins. The banner is plain
 * fixed-position HTML (no layout shift) matching the app banner copy.
 */
export function marketingTagsScript(): string {
  return `<script>(function(){try{
var K1="megsy_cookies_accepted",K2="ceyo_analytics_consent";
function choice(){try{var a=localStorage.getItem(K1);if(a==="true")return 1;if(a==="false")return 0;var b=localStorage.getItem(K2);if(b==="granted")return 1;if(b==="denied")return 0}catch(e){}return -1}
var loaded=false;
function load(){if(loaded||navigator.doNotTrack==="1")return;loaded=true;
window.dataLayer=window.dataLayer||[];window.dataLayer.push({"gtm.start":Date.now(),event:"gtm.js"});
var g=document.createElement("script");g.async=true;g.src="https://www.googletagmanager.com/gtm.js?id=GTM-NBZ77LRT";document.head.appendChild(g);
window.dataLayer.push({event:"ceyo_page_view",path:location.pathname});
!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version="2.0";n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,"script","https://connect.facebook.net/en_US/fbevents.js");
fbq("init","1474535754148962");fbq("track","PageView");
(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y)})(window,document,"clarity","script","ythzqtrpnz");
}
function decide(ok){try{localStorage.setItem(K1,ok?"true":"false");localStorage.setItem(K2,ok?"granted":"denied")}catch(e){}var b=document.getElementById("ceyo-cookie-banner");if(b)b.remove();document.documentElement.style.removeProperty("--ceyo-cookie-banner-h");if(ok)load()}
var c=choice();
if(c===1){load();return}
if(c===0||navigator.doNotTrack==="1")return;
// One consent UI everywhere (Dec 26, 2026 phone audit: /pricing showed a
// different copy with Accept first in orange while the app showed
// Reject/Accept). Same words, order and colours as CookieConsentBanner.
var ar=(document.documentElement.lang||"").toLowerCase().indexOf("ar")===0||/^\/ar(\/|$)/.test(location.pathname);
var d=document.createElement("div");d.id="ceyo-cookie-banner";d.setAttribute("role","region");d.setAttribute("aria-label",ar?"الموافقة على الكوكيز":"Cookie consent");if(ar)d.setAttribute("dir","rtl");
d.style.cssText="position:fixed;left:16px;right:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:2147483000;max-width:560px;margin:0 auto;display:flex;flex-wrap:wrap;align-items:center;gap:12px;background:rgba(18,18,20,.96);color:#f5f5f4;border:1px solid rgba(255,255,255,.16);border-radius:16px;padding:14px 16px;font:14px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif;box-shadow:0 18px 50px rgba(0,0,0,.45)";
var text=ar?"بنستخدم تخزين أساسي عشان تفضل مسجل دخولك. كوكيز التحليلات والإعلانات الاختيارية مش بتتحمل غير لو وافقت.":"We use essential storage to keep you signed in. Optional analytics and advertising cookies load only if you accept.";
var learn=ar?"الكوكيز والتخزين المحلي":"Cookies & Local Storage";
d.innerHTML='<p style="margin:0;flex:1 1 260px">'+text+' <a href="/cookies" style="color:inherit;text-decoration:underline">'+learn+'</a></p><div style="display:flex;gap:8px"><button id="ceyo-cookie-reject" style="padding:10px 18px;min-height:44px;border-radius:999px;border:1px solid rgba(255,255,255,.35);background:transparent;color:inherit;font:inherit;font-weight:600;cursor:pointer">'+(ar?"رفض":"Reject")+'</button><button id="ceyo-cookie-accept" style="padding:10px 18px;min-height:44px;border-radius:999px;border:1px solid #f5f5f4;background:#f5f5f4;color:#121214;font:inherit;font-weight:700;cursor:pointer">'+(ar?"موافق":"Accept")+'</button></div>';
document.body.appendChild(d);
// Reserve the banner height so page content can scroll clear of it
// instead of ending hidden underneath (same var as the app banner).
var st=document.createElement("style");st.textContent="body{padding-bottom:var(--ceyo-cookie-banner-h,0px)}";document.head.appendChild(st);
function reserve(){document.documentElement.style.setProperty("--ceyo-cookie-banner-h",(d.offsetHeight+28)+"px")}
reserve();window.addEventListener("resize",reserve);
document.getElementById("ceyo-cookie-accept").onclick=function(){decide(true)};
document.getElementById("ceyo-cookie-reject").onclick=function(){decide(false)};
}catch(e){}})()</script>`;
}

/** Insert the marketing tags before </body> (no-op if already present). */
export function withMarketingTags(html: string): string {
  if (html.includes("ceyo-cookie-banner") || html.includes("GTM-NBZ77LRT")) return html;
  return html.includes("</body>") ? html.replace("</body>", `${marketingTagsScript()}</body>`) : html + marketingTagsScript();
}
