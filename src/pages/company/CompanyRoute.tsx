import { SEO_HOST } from "@/config/domains";
import CompanyPage, { COMPANY_PAGES, type CompanySlug } from "./CompanyPages";

/**
 * Public company page: the static document only, server-rendered and left
 * exactly as rendered. The SPA is deliberately NOT mounted over it — the
 * same pattern took live /refund down (app boot/chunk failure replaced the
 * policy text with the app error screen; rootfix Dec 24 fixed legal only).
 * Company pages are trust surfaces: they must stay readable even when the
 * app cannot boot, so nothing here may import the app shell. All links on
 * the page are plain anchors, so navigation still works without the SPA.
 */
export function companyRouteComponent(slug: CompanySlug) {
  return function CompanyRoute() {
    return <CompanyPage slug={slug} />;
  };
}

export function companyHead(slug: CompanySlug) {
  const doc = COMPANY_PAGES[slug];
  const title = `${doc.title} — Ceyo`;
  return {
    meta: [
      { title },
      { name: "description", content: doc.description },
      { property: "og:title", content: title },
      { property: "og:description", content: doc.description },
      { property: "og:type", content: "website" },
      { property: "og:image", content: `https://${SEO_HOST}/og-image.jpg` },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: doc.description },
      { name: "twitter:image", content: `https://${SEO_HOST}/og-image.jpg` },
      { property: "og:url", content: `https://${SEO_HOST}/${slug}` },
    ],
    links: [{ rel: "canonical", href: `https://${SEO_HOST}/${slug}` }],
  };
}
