/**
 * Host-level SEO handling that runs before the app renders:
 * - landing hosts serve "/" as full server-rendered HTML (search engines can read it);
 * - landing hosts send app screens straight to the web app instead of an empty shell;
 * - unknown paths get a real 404 on every production host AND on the
 *   deployment alias — behind the Cloudflare proxy the origin sees
 *   ceyo.vercel.app instead of ceyo.si, so a landing-only 404 never fired
 *   in production and invented URLs fell through to the 200 SPA shell
 *   (soft 404). Known public pages, known app screens and asset/API paths
 *   pass through untouched on every host; preview/localhost hosts keep
 *   the SPA catch-all for development.
 * - every HTML response gets the host's X-Robots-Tag (the Android shell and private
 *   web-app screens stay out of search results).
 */
import { bare, DEPLOYMENT_HOSTS, isProductionHost, isPublicPath, landingRedirect, requestHostOrigin, robotsTagFor, surfaceFor } from "@/config/domains";
import { refundPageResponse } from "./refundPage.server";

/** Asset/API/platform paths: never pages, never 404'd or redirected here.
 *  A trailing extension only counts when it is a real asset type — an
 *  invented "/page.xyz" is an invented page, not a file. */
const NON_PAGE_PREFIX = /^\/(api|_|lovable|@|src|node_modules|assets|\.well-known)(\/|$)/;
const ASSET_EXTENSION = /\.(?:js|mjs|cjs|css|map|json|webmanifest|txt|xml|html?|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|eot|mp4|webm|mov|mp3|wav|ogg|pdf|zip|apk|ipa)$/i;
const isNonPagePath = (path: string) => NON_PAGE_PREFIX.test(path) || ASSET_EXTENSION.test(path);

/** Public pages that exist at exactly this path (optional trailing slash).
 *  Deliberately tighter than isPublicPath's prefix match: "/terms/invented"
 *  is not the terms page and must 404, not serve the SPA shell. */
const PUBLIC_EXACT = /^\/(contest|terms|privacy|subscription-terms|refund|refund-policy|about|research|advisors|news|contact|cookies|security|delete-account|pricing)\/?$/;
/** Public sections with one dynamic segment (docs slug, compare tool,
 *  country, guide, locale country). Their server handlers already return
 *  a real 404 for an unknown slug; deeper invented paths 404 here. */
const PUBLIC_SECTION = /^\/(docs|compare|countries|guides|en|ar|es|fr|de|pt|ru|tr|hi|zh)(\/[^/]+)?\/?$/;

/** Known app screens, matched on the first segment so deep links with ids
 *  (/invite/<token>, /g/<username>, /settings/<section>/<sub>,
 *  /auth/callback/<provider>) pass. Sources: src/routes-app/AppRoutes.tsx,
 *  the TanStack file routes in src/routes, the screens the app itself
 *  navigates to in-app (a refresh there must not 404: /gallery, /control,
 *  /integrations, /usage, /build …) and the legacy screens this file
 *  already treated as known. Anything else is an invented URL. */
const APP_PATH = /^\/(auth|chat|settings|welcome|onboarding|library|agent|agents|bots|groups|people|oauth|invite|preview|document|documents|appsumo|redeem|link|computer|developers|startups|v1|billing|profile|search|notifications|routines|tasks|voice|call|gift-cards|index|g|landing|login|signin|signup|register|reset-password|wallet|referrals|referral|support|help|connected|control|gallery|media|images|videos|cinema|megsy|workspace|build|usage|integrations|apps|mfa|change-password|change-email|accept-invite|switch-account)(\/|$)/;

/** True for every path that is a real page, app screen or asset/API path.
 *  False means invented: on production/deployment hosts it must 404. */
export function isKnownPath(path: string): boolean {
  return path === "/" || isNonPagePath(path) || PUBLIC_EXACT.test(path) || PUBLIC_SECTION.test(path) || APP_PATH.test(path);
}

const notFound = () =>
  new Response("<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"robots\" content=\"noindex,nofollow\"><title>Page not found — Ceyo</title></head><body style=\"margin:0;background:#000;color:#fff;font-family:system-ui,sans-serif;padding:64px 24px\"><h1>Page not found</h1><p>That page does not exist. <a style=\"color:#ffb59d\" href=\"/\">Ceyo home</a> · <a style=\"color:#ffb59d\" href=\"/pricing\">Pricing</a> · <a style=\"color:#ffb59d\" href=\"/docs\">Docs</a></p></body></html>", { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "X-Robots-Tag": "noindex, nofollow" } });

export async function landingHostResponse(request: Request): Promise<Response | null> {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const { url, host } = requestHostOrigin(request);
  const path = url.pathname;
  const surface = surfaceFor(host);
  // /refund is served from a zero-import static page before any router:
  // it must render even if the SPA route tree / legal registry is broken
  // (Dec 24: "Something went wrong", then HTTP 500, on ceyo.si/refund).
  if (isProductionHost(host) || (DEPLOYMENT_HOSTS as readonly string[]).includes(bare(host))) {
    const refund = refundPageResponse(path, url.search);
    if (refund) return refund;
  }
  // App hosts must not serve the marketing robots.txt/sitemap (web.ceyo.si
  // previously returned byte-identical copies, inviting duplicate indexing).
  if (surface !== "landing" && isProductionHost(host)) {
    if (path === "/robots.txt")
      return new Response("User-agent: *\nDisallow: /\n", { headers: { "Content-Type": "text/plain; charset=utf-8" } });
    if (path === "/sitemap.xml")
      return new Response("Not found", { status: 404, headers: { "X-Robots-Tag": "noindex, nofollow" } });
  }
  // Soft-404 fix, on every host production traffic can arrive on: the
  // landing/app/android/telegram/api/startups/computer hosts and the
  // deployment alias the Cloudflare proxy forwards to (ceyo.vercel.app).
  // requestHostOrigin only trusts an x-forwarded-host that names one of
  // our production hosts, so a spoofed forwarded host cannot dodge this.
  // Preview/localhost/unknown hosts are left alone (SPA catch-all in dev).
  const productionOrDeployment = isProductionHost(host) || (DEPLOYMENT_HOSTS as readonly string[]).includes(bare(host));
  if (productionOrDeployment && !isKnownPath(path)) return notFound();
  // /docs/<slug> is the one dynamic public section whose route does not
  // 404 an unknown slug itself (compare/countries/guides/locale handlers
  // do), so validate it against the docs catalogue here.
  if (productionOrDeployment && path.startsWith("/docs/")) {
    const slug = path.slice("/docs/".length).replace(/\/$/, "");
    if (slug && !slug.includes("/")) {
      const { findDoc } = await import("@/pages/docs/catalogue");
      if (!findDoc(slug)) return notFound();
    }
  }
  if (surface !== "landing") return null;
  // Duplicate-domain canonicalisation: ceyo.app serves the exact same landing
  // as ceyo.si with no redirect, so search engines see two copies of every
  // public page. Public pages on ceyo.app 301 to the same path on ceyo.si
  // (the canonical host). App screens are NOT redirected here — they keep
  // their existing 302 to the web app below. matra.ceyo.app is excluded —
  // it carries marketer attribution (?ref=matra) that a bare host redirect
  // would drop. Asset and API paths are left alone: they are not
  // indexable pages. Unknown paths already 404'd above, so an invented
  // URL on ceyo.app 404s directly instead of 301-ing to a 404.
  const h = bare(host);
  if ((h === "ceyo.app" || h === "www.ceyo.app") && isPublicPath(path)) {
    return Response.redirect(`https://ceyo.si${path}${url.search}`, 301);
  }
  if (path === "/") {
    const m = await import("@/components/landing/serveLanding.server");
    const { isPageLang } = await import("@/components/landing/localePages");
    const asked = url.searchParams.get("lang");
    const lang = asked && isPageLang(asked) ? asked : m.langFromRequest(request);
    return m.landingResponse(request, { lang, root: true });
  }
  if (isNonPagePath(path)) return null;
  const to = landingRedirect(host, path, url.search);
  // Only known app screens move to the web app; invented URLs already
  // 404'd above instead of redirecting to a 200 SPA shell (soft 404).
  if (to && APP_PATH.test(path)) return Response.redirect(to, 302);
  return null;
}

export function withRobotsTag(request: Request, response: Response): Response {
  const type = response.headers.get("content-type") || "";
  if (!type.includes("text/html")) return response;
  const { url, host } = requestHostOrigin(request);
  const tag = robotsTagFor(host, url.pathname);
  if (!tag) return response;
  const out = new Response(response.body, response);
  out.headers.set("X-Robots-Tag", tag);
  return out;
}
