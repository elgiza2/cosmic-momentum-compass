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
if("MegsyAndroid" in window)return;
var K1="megsy_cookies_accepted",K2="ceyo_analytics_consent";
function choice(){try{var a=localStorage.getItem(K1);if(a==="true")return 1;if(a==="false")return 0;var b=localStorage.getItem(K2);if(b==="granted")return 1;if(b==="denied")return 0}catch(e){}return -1}
var loaded=false;
function load(){if(loaded||navigator.doNotTrack==="1")return;loaded=true;
if(window.fbq||(window.dataLayer||[]).some(function(e){return e&&e.event==="gtm.js"}))return;
window.dataLayer=window.dataLayer||[];window.dataLayer.push({"gtm.start":Date.now(),event:"gtm.js"});
var g=document.createElement("script");g.async=true;g.src="https://www.googletagmanager.com/gtm.js?id=GTM-NBZ77LRT";document.head.appendChild(g);
window.gtag=window.gtag||function(){(window.dataLayer=window.dataLayer||[]).push(arguments)};var ga=document.createElement("script");ga.async=true;ga.src="https://www.googletagmanager.com/gtag/js?id=G-0GGDK28X15";document.head.appendChild(ga);window.gtag("js",new Date());window.gtag("config","G-0GGDK28X15");
window.dataLayer.push({event:"ceyo_page_view",path:location.pathname});
!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version="2.0";n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,"script","https://connect.facebook.net/en_US/fbevents.js");
fbq("init","1474535754148962");fbq("track","PageView");
(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y)})(window,document,"clarity","script","ythzqtrpnz");
}
function decide(ok){try{localStorage.setItem(K1,ok?"true":"false");localStorage.setItem(K2,ok?"granted":"denied")}catch(e){}var b=document.getElementById("ceyo-cookie-banner");if(b)b.remove();document.body.style.paddingBottom="";if(ok)load()}
var c=choice();
if(c===1){load();return}
if(c===0||navigator.doNotTrack==="1")return;
var d=document.createElement("div");d.id="ceyo-cookie-banner";d.setAttribute("role","region");d.setAttribute("aria-label","Cookie consent");
d.style.cssText="position:fixed;left:16px;right:16px;bottom:16px;z-index:9999;max-width:560px;margin:0 auto;background:#17181c;color:#eee;border:1px solid #2a2b31;border-radius:16px;padding:16px 18px;font:14px/1.5 system-ui,sans-serif;box-shadow:0 12px 40px rgba(0,0,0,.45)";
var ar=(document.documentElement.lang||"").indexOf("ar")===0;
d.innerHTML='<p style="margin:0 0 12px">'+(ar?'نستخدم ملفات تعريف ارتباط اختيارية للتحليلات وقياس الإعلانات. اقبل لمساعدتنا على تحسين Ceyo، أو ارفض وتابع التصفح. <a href="/cookies" style="color:#ffb59d">سياسة ملفات تعريف الارتباط</a>':'We use optional cookies for analytics and ads measurement. Accept to help us improve Ceyo, or reject and keep browsing. <a href="/cookies" style="color:#ffb59d">Cookie policy</a>')+'</p><div style="display:flex;gap:10px"><button id="ceyo-cookie-accept" style="flex:1;min-height:44px;border:0;border-radius:999px;background:#ff5a2a;color:#fff;font-weight:600;cursor:pointer">'+(ar?'قبول':'Accept')+'</button><button id="ceyo-cookie-reject" style="flex:1;min-height:44px;border:1px solid #3a3b42;border-radius:999px;background:transparent;color:#eee;cursor:pointer">'+(ar?'رفض':'Reject')+'</button></div>';
document.body.appendChild(d);document.body.style.paddingBottom=(d.offsetHeight+32)+"px";
document.getElementById("ceyo-cookie-accept").onclick=function(){decide(true)};
document.getElementById("ceyo-cookie-reject").onclick=function(){decide(false)};
}catch(e){}})()</script>`;
}

/** Insert the marketing tags before </body> (no-op if already present). */
export function withMarketingTags(html: string): string {
  if (html.includes("ceyo-cookie-banner") || html.includes("GTM-NBZ77LRT") || html.includes("G-0GGDK28X15")) return html;
  return html.includes("</body>") ? html.replace("</body>", `${marketingTagsScript()}</body>`) : html + marketingTagsScript();
}
