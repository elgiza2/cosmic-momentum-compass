import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { Suspense, lazy } from "react";
import { bare, requestHostOrigin, showsLanding, surfaceFor } from "@/config/domains";
import { BootShell } from "@/components/common/BootShell";
const DevelopersPage = lazy(() => import("@/pages/sites/DevelopersPage").then((m) => ({ default: m.DevelopersPage })));
const StartupsPage = lazy(() => import("@/pages/sites/StartupsPage").then((m) => ({ default: m.StartupsPage })));

// Landing domains (ceyo.si, ceyo.app) show the landing page; every other host
// is the Ceyo app. Both are lazy so the landing never downloads the app boot.
const isLanding = typeof window !== "undefined" && showsLanding(window.location.host, window.location.search);
// Start the app download as soon as this route loads, exactly like a static import.
const isApi = typeof window !== "undefined" && surfaceFor(window.location.host) === "api";
const isStartups = typeof window !== "undefined" && surfaceFor(window.location.host) === "startups";
const spaModule = typeof window !== "undefined" && !isLanding && !isApi && !isStartups ? import("@/lib/spaMount") : null;
const SpaMount = lazy(() => (spaModule ?? import("@/lib/spaMount")).then((m) => ({ default: m.SpaMount })));
// Same early start for the landing chunk so the website paints one round-trip sooner.
const landingModule = isLanding ? import("@/components/landing/CeyoLanding") : null;
const CeyoLanding = lazy(() => landingModule ?? import("@/components/landing/CeyoLanding"));

function Home() {
  const landing = isLanding;
  if (isApi) return <Suspense fallback={<BootShell />}><DevelopersPage /></Suspense>;
  if (isStartups) return <Suspense fallback={<BootShell />}><StartupsPage /></Suspense>;
  return <Suspense fallback={<BootShell />}>{landing ? <CeyoLanding /> : <SpaMount />}</Suspense>;
}

function HomeRoute() {
  // SSR + pre-mount paint is the chat frame on every host that reaches this
  // route (app, web, review, telegram). Landing hosts are served full HTML
  // by hostRouting.server.ts before the router, so no SEO copy is lost.
  return <ClientOnly fallback={<BootShell />}><Home /></ClientOnly>;
}

export const Route = createFileRoute("/")({
  // "/" mirrored on pricing's pattern: on a landing surface serve the same
  // static landing HTML (with the H1) from the first byte; on every other
  // surface call next() so the route defers to the normal component render
  // (web/app/telegram roots keep serving the app shell). Returning undefined
  // throws in this Start version ("forgot to return a response").
  // This is what makes the static H1 survive platforms whose routing never
  // reaches the src/server.ts wrapper, as long as the visitor's real host
  // is resolved by requestHostOrigin (x-ceyo-host behind the proxy).
  server: { handlers: { GET: async ({ request, next }) => {
    const { url, host } = requestHostOrigin(request);
    if (bare(host) === "ceyo.app") return Response.redirect(`https://ceyo.si/${url.search}`, 301);
    if (surfaceFor(host) !== "landing") return next();
    const m = await import("@/components/landing/serveLanding.server");
    const { isPageLang } = await import("@/components/landing/localePages");
    const asked = url.searchParams.get("lang");
    const lang = asked && isPageLang(asked) ? asked : m.langFromRequest(request);
    return m.landingResponse(request, { lang, root: true });
  } } },
  component: HomeRoute,
  head: () => ({
    meta: [
      { title: "Ceyo — Personal AI Bots That Do Whole Projects" },
      {
        name: "description",
        content:
          "Ceyo personal bots work on complete projects in a cloud workspace, with specialist teams and app connections you approve. Free to start, no card.",
      },
      { property: "og:title", content: "Ceyo — Personal AI Bots That Do Whole Projects" },
      {
        property: "og:description",
        content:
          "Build a specialist team for complete projects with Ceyo. Explore its cloud workspace, app connections you approve, voice in the app and paid plans.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://ceyo.si/" },
      { property: "og:image", content: "https://ceyo.si/og-image.jpg" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: "https://ceyo.si/og-image.jpg" },
      { name: "twitter:title", content: "Ceyo — Personal AI Bots That Do Whole Projects" },
      {
        name: "twitter:description",
        content:
          "Build a specialist team for complete projects with Ceyo. Explore its cloud workspace, app connections you approve, voice in the app and paid plans.",
      },
    ],
    links: [
      { rel: "canonical", href: "https://ceyo.si/" },
      { rel: "alternate", hrefLang: "en", href: "https://ceyo.si/" },
      { rel: "alternate", hrefLang: "ar", href: "https://ceyo.si/ar" },
      { rel: "alternate", hrefLang: "x-default", href: "https://ceyo.si/" },
    ],
  }),
});
