import { SEO_HOST } from "@/config/domains";
import { StaticDocsDoc } from "./StaticDocsDoc";
import { docPath, findDoc } from "./catalogue";

/**
 * Public docs page: the static document only, server-rendered and left
 * exactly as rendered. The SPA is deliberately NOT mounted over it — the
 * same pattern took live /refund down (app boot/chunk failure replaced the
 * policy text with the app error screen; rootfix Dec 24 fixed legal only).
 * Docs are a trust surface: they must stay readable even when the app
 * cannot boot, so nothing here may import the app shell. All links on the
 * page are plain anchors, so navigation still works without the SPA.
 */
export function docsRouteComponent(slug: string | undefined) {
  return function DocsRoute() {
    return <StaticDocsDoc doc={findDoc(slug)} />;
  };
}

/** Unique title/description/canonical per docs page; unknown slugs are noindex. */
export function docsHead(slug: string | undefined) {
  const doc = findDoc(slug);
  if (!doc) {
    return {
      meta: [
        { title: "Page not found — Ceyo Docs" },
        { name: "description", content: "That Ceyo docs page does not exist. Start with the docs overview." },
        { name: "robots", content: "noindex, nofollow" },
      ],
      links: [{ rel: "canonical", href: `https://${SEO_HOST}/docs` }],
    };
  }
  const url = `https://${SEO_HOST}${docPath(doc.slug)}`;
  return {
    meta: [
      { title: doc.title },
      { name: "description", content: doc.description },
      { property: "og:title", content: doc.title },
      { property: "og:description", content: doc.description },
      { property: "og:type", content: "article" },
      { property: "og:url", content: url },
      { property: "og:image", content: `https://${SEO_HOST}/og-image.jpg` },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: doc.title },
      { name: "twitter:description", content: doc.description },
      { name: "twitter:image", content: `https://${SEO_HOST}/og-image.jpg` },
    ],
    links: [{ rel: "canonical", href: url }],
  };
}
