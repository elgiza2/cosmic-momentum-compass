import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { Suspense, lazy } from "react";
import { showsLanding, surfaceFor } from "@/config/domains";
const DevelopersPage = lazy(() => import("./developers").then((m) => ({ default: m.DevelopersPage })));
const StartupsPage = lazy(() => import("./startups").then((m) => ({ default: m.StartupsPage })));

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
  if (isApi) return <Suspense fallback={<BootSkeleton />}><DevelopersPage /></Suspense>;
  if (isStartups) return <Suspense fallback={<BootSkeleton />}><StartupsPage /></Suspense>;
  return <Suspense fallback={<BootSkeleton />}>{landing ? <CeyoLanding /> : <SpaMount />}</Suspense>;
}

/**
 * Server-rendered home content (h1 + copy + links) so "/" is never an empty
 * app shell for crawlers or first paint, whichever host the proxy presents.
 * The landing host normally gets the full landing HTML from
 * hostRouting.server.ts; this is the belt-and-braces copy for every other
 * path to "/" (web/app duplicates canonicalise to https://ceyo.si/).
 * ClientOnly swaps it for the real landing/app after mount, same pattern as
 * the legal/company pages — no hydration mismatch, no design change.
 */
function StaticHomeSeo() {
  return (
    <main style={{ minHeight: "100dvh", background: "#fcfcfc", color: "#111111", padding: "48px 24px", fontFamily: "system-ui, sans-serif" }}>
      <h1>Ceyo — Personal AI Bots That Do Whole Projects</h1>
      <p>
        Ceyo gives you a team of personal AI bots working in a cloud workspace to research, code,
        browse and finish whole projects, with app connections you approve and voice in the app.
        Free to start, no card.
      </p>
      <p>
        Monthly intro pricing by plan for months one to three — Plus $1, $2, $6; Pro $5, $10,
        $18; Ultra $10, $20, $36 — then the regular price from month four: Plus $20, Pro $60,
        Ultra $120 a month. In Egypt, plans are Plus EGP 350/month or EGP 3,500/year, Pro
        EGP 1,050/month or EGP 10,500/year and Ultra EGP 2,100/month or EGP 21,000/year.
        Cancel anytime.
      </p>
      <nav aria-label="Ceyo">
        <a href="/pricing">Pricing</a>{" · "}
        <a href="/docs">Docs</a>{" · "}
        <a href="/">English</a>{" · "}
        <a href="/ar">العربية</a>{" · "}
        <a href="/about">About</a>{" · "}
        <a href="/refund">Refund policy</a>
      </nav>
    </main>
  );
}

function HomeRoute() {
  const page = <StaticHomeSeo />;
  return <ClientOnly fallback={page}><Home /></ClientOnly>;
}

/** B5: a branded skeleton instead of a black screen while the app or landing chunk loads. */
function BootSkeleton() {
  return (
    <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 20, padding: 24, background: "#fcfcfc", color: "#111111" }}>
      <style>{`@keyframes ceyo-boot-pulse { 0%,100% { opacity: .35 } 50% { opacity: 1 } }`}</style>
      <div style={{ fontSize: 28, fontWeight: 700, letterSpacing: ".02em", animation: "ceyo-boot-pulse 1.6s ease-in-out infinite" }}>Ceyo</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, width: "min(100%, 320px)" }}>
        <div style={{ height: 14, borderRadius: 999, background: "#e7e7e7", animation: "ceyo-boot-pulse 1.6s ease-in-out infinite" }} />
        <div style={{ height: 14, width: "72%", borderRadius: 999, background: "#e7e7e7", animation: "ceyo-boot-pulse 1.6s ease-in-out .2s infinite" }} />
        <div style={{ height: 14, width: "88%", borderRadius: 999, background: "#e7e7e7", animation: "ceyo-boot-pulse 1.6s ease-in-out .4s infinite" }} />
      </div>
      <div style={{ fontSize: 13, color: "#85858b" }}>One moment…</div>
    </div>
  );
}

export const Route = createFileRoute("/")({
  component: HomeRoute,
  head: () => ({
    meta: [
      { title: "Ceyo — Personal AI Bots That Do Whole Projects" },
      {
        name: "description",
        content:
          "Ceyo personal bots work on complete projects in a cloud workspace, with specialist teams, app connections you approve and voice in the app. Free to start, no card; monthly intro pricing by plan for months one to three — Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36 — then the regular price from month four.",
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
