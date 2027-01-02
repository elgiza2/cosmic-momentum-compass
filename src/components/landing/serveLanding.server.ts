import { buildLandingHtml, type LandingOptions } from "./buildLanding";
import { canonicalOrigin, requestHostOrigin, webAppUrl } from "@/config/domains";
import { cleanRefCode, marketerCodeForHost } from "@/lib/referrals/rules";
import { COUNTRIES, PAGE_LANGS } from "./localePages";
import type { PageLang as LandingLang } from "./localePages";
import { COUNTRY_PAGES } from "@/components/countries/list";
import { attributionCaptureScript, attributionQueryString } from "@/lib/analytics/attribution";
import { withMarketingTags } from "@/lib/analytics/marketingTags";

/** Counts one marketer-page visit per browser session (same rule the in-app landing used). */
const refVisitScript = (code: string) => `<script>(function(){try{if(sessionStorage.getItem("ceyo_ref_visit"))return;sessionStorage.setItem("ceyo_ref_visit","1");fetch("/api/public/ref-visit",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:${JSON.stringify(code).replace(/</g, "\\u003c")}}),keepalive:true}).catch(function(){})}catch(e){}})()</script>`;

/** Full HTML response for a public marketing page, rendered on the server so search engines read it.
 *  `root` serves the site's home "/" itself (canonical "/"), not a /<lang> copy.
 *  `canonicalPath` overrides the canonical/hreflang-self path (English pricing
 *  lives at /pricing, so /pricing canonicalises to itself, not /en/pricing). */
export function landingResponse(request: Request, opts: { lang: LandingLang; mode?: "home" | "pricing"; countryCode?: string; root?: boolean; canonicalPath?: string }): Response {
  const url = new URL(request.url);
  // Behind the Cloudflare proxy the origin host is the deployment alias and
  // the visitor's real host arrives as x-forwarded-host. Reading only the
  // request URL here made pricing/landing Start buttons point at the
  // deployment host's /welcome — a different origin from web.ceyo.si, with
  // none of its session or seen-welcome state. requestHostOrigin trusts a
  // forwarded host only when it is one of our production hosts (or local).
  const { host, origin } = requestHostOrigin(request);
  const ref = url.searchParams.get("ref");
  // Campaign parameters (UTM/gclid/fbclid/ttclid) are echoed through the
  // app links so they survive ceyo.si → web.ceyo.si; nothing is stored on
  // the landing itself before consent (the capture script below and the
  // web app both wait for the cookie choice).
  const attributionQs = attributionQueryString(url.searchParams);
  const country = opts.countryCode ? COUNTRIES.find((c) => c.code === opts.countryCode) : undefined;
  const suffix = country ? `/${country.code}` : opts.mode === "pricing" ? "/pricing" : "";
  const path = opts.canonicalPath ?? (opts.root ? "/" : `/${opts.lang}${suffix}`);
  const countryPath = country ? `/countries/${COUNTRY_PAGES.find((c) => c.code === country.code)?.slug ?? country.code}` : null;
  const alternates = PAGE_LANGS.map((l) => ({ hreflang: country ? `${l}-${country.code.toUpperCase()}` : l, path: opts.canonicalPath && l === opts.lang ? opts.canonicalPath : l === "en" ? (countryPath ?? (suffix === "/pricing" ? "/pricing" : "/")) : `/${l}${suffix}` }));
  alternates.push({ hreflang: "x-default", path: opts.canonicalPath ?? countryPath ?? (suffix === "/pricing" ? "/pricing" : "/") });
  const o: LandingOptions = {
    lang: opts.lang, mode: opts.mode, country,
    appLink: (p) => {
      let path = ref && /^[a-z0-9_-]{1,32}$/i.test(ref) ? `${p}${p.includes("?") ? "&" : "?"}ref=${ref}` : p;
      if (attributionQs) path = `${path}${path.includes("?") ? "&" : "?"}${attributionQs}`;
      return webAppUrl(host, origin, path);
    },
    seo: { origin: canonicalOrigin(host, origin), path, alternates },
  };
  const visitCode = marketerCodeForHost(host) ?? cleanRefCode(ref);
  let html = buildLandingHtml(o);
  // Consent-gated first/last-touch capture for returning visitors who
  // already accepted tracking; first-time visitors store nothing here and
  // the parameters ride the app links until they choose in the web app.
  html = withMarketingTags(html.replace("</body>", `${attributionCaptureScript()}</body>`));
  if (visitCode) html = html.replace("</body>", `${refVisitScript(visitCode)}</body>`);
  // Speed: the plain public page (no ref/attribution baked into links) is
  // identical for every visitor, so let the CDN serve it and revalidate in
  // the background. Personalised links stay private and short-lived.
  const personalised = Boolean(visitCode || attributionQs || ref);
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": personalised ? "private, max-age=300" : "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400", "Vary": "x-forwarded-host, x-ceyo-host" } });
}

/** SEO landing page (20 slugs x 10 languages): main landing template,
 *  canonical per language, full reciprocal hreflang + x-default to English. */
export async function seoLandingResponse(request: Request, lang: LandingLang, slug: string): Promise<Response> {
  const { seoContent, SEO_LANGS, seoPath } = await import("@/pages/seo/SeoLandingPages");
  const { host, origin } = requestHostOrigin(request);
  const content = seoContent(lang as never, slug);
  const alternates = SEO_LANGS.map((l) => ({ hreflang: l, path: seoPath(l, slug) }));
  alternates.push({ hreflang: "x-default" as never, path: seoPath("en", slug) });
  const html = withMarketingTags(buildLandingHtml({
    lang, appLink: (path) => webAppUrl(host, origin, path),
    seo: { origin: canonicalOrigin(host, origin), path: content.path, alternates },
    seoPage: content,
  }).replace("</body>", `${attributionCaptureScript()}</body>`));
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" } });
}

/** /<lang>/pricing, /<lang>/<seo-slug>, or an old /<lang>/<country> link; unknown segments 404.
 *  English pricing/SEO live without /en, so /en/... 301-redirects there. */
export function localePageResponse(request: Request, lang: LandingLang, segment: string): Response | Promise<Response> {
  const SEO_SLUGS = ["personal-ai-assistant","ai-research-assistant","autonomous-ai-agents-for-projects","ai-agents-for-business","telegram-ai-bot-team","ai-bot-team","ai-agents-for-freelancers","ai-agents-for-founders","ai-project-assistant","ai-automation-assistant","chatgpt-alternative-for-whole-projects","manus-alternative-for-ongoing-projects","openclaw-alternative","always-on-ai-agent","agentic-ai","ai-digital-employee","browser-ai-agent","ai-agent-with-memory","telegram-ai-assistant","ai-agents-2027"];
  if (SEO_SLUGS.includes(segment)) {
    if (lang === "en") { const url = new URL(request.url); const { origin } = requestHostOrigin(request); return Response.redirect(`${origin}/${segment}${url.search}`, 301); }
    return seoLandingResponse(request, lang, segment);
  }
  if (segment === "pricing") {
    if (lang === "en") { const url = new URL(request.url); return Response.redirect(`https://ceyo.si/pricing${url.search}`, 301); }
    return landingResponse(request, { lang, mode: "pricing" });
  }
  const page = COUNTRY_PAGES.find((c) => c.code === segment.toLowerCase());
  if (!page) return new Response("Not found", { status: 404 });
  const url = new URL(request.url);
  const { origin } = requestHostOrigin(request);
  return Response.redirect(`${origin}/countries/${page.slug}${url.search}`, 301);
}

/** The site defaults to English. The browser's Accept-Language header no
 *  longer switches the landing language (Dec 7, 2026 — the landing opened in
 *  Arabic RTL for Arabic browsers). An explicit `?lang=` query or a /<lang>
 *  route still serves that language. */
export function langFromRequest(request: Request): LandingLang {
  void request;
  return "en";
}
