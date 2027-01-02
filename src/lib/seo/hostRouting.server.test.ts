import { describe, expect, it } from "vitest";
import { landingHostResponse, withRobotsTag } from "./hostRouting.server";

describe("landing host routing", () => {
  it("serves the home page as full HTML with its own canonical link", async () => {
    const res = await landingHostResponse(new Request("https://ceyo.si/"));
    expect(res?.status).toBe(200);
    const html = await res!.text();
    expect(html).toContain('<link rel="canonical" href="https://ceyo.si/">');
  });
  it("serves the landing home when the proxy chain forwards the deployment alias first", async () => {
    const res = await landingHostResponse(new Request("https://ceyo.vercel.app/", {
      headers: { "x-forwarded-host": "ceyo.vercel.app, ceyo.si" },
    }));
    expect(res?.status).toBe(200);
    const html = await res!.text();
    expect(html).toContain("Fire your chatbot.");
    expect(html).toContain('<link rel="canonical" href="https://ceyo.si/">');
    expect(html).not.toContain("Start for $1");
  });
  it("serves the landing home from the worker x-ceyo-host stamp when x-forwarded-host is the deployment alias", async () => {
    const res = await landingHostResponse(new Request("https://cosmic-momentum-compass.vercel.app/", {
      headers: { "x-ceyo-host": "ceyo.si", "x-forwarded-host": "cosmic-momentum-compass.vercel.app" },
    }));
    expect(res?.status).toBe(200);
    const html = await res!.text();
    expect(html).toContain("Fire your chatbot.");
    expect(html).toContain('<link rel="canonical" href="https://ceyo.si/">');
  });
  it("does not serve the landing when the worker stamp names the web app", async () => {
    expect(await landingHostResponse(new Request("https://ceyo.vercel.app/", {
      headers: { "x-ceyo-host": "web.ceyo.si" },
    }))).toBeNull();
  });
  it("ignores a worker stamp that is not a production host", async () => {
    expect(await landingHostResponse(new Request("https://ceyo.vercel.app/", {
      headers: { "x-ceyo-host": "evil.example" },
    }))).toBeNull();
  });
  it("ignores the worker stamp when the request host is already the web app", async () => {
    expect(await landingHostResponse(new Request("https://web.ceyo.si/", {
      headers: { "x-ceyo-host": "ceyo.si" },
    }))).toBeNull();
  });
  it("ignores a forwarded chain with no trusted production host", async () => {
    const res = await landingHostResponse(new Request("https://ceyo.vercel.app/", {
      headers: { "x-forwarded-host": "ceyo.vercel.app, evil.example" },
    }));
    expect(res).toBeNull();
  });
  it("sends app screens on the landing to the web app", async () => {
    const res = await landingHostResponse(new Request("https://ceyo.app/settings?a=1"));
    expect(res?.headers.get("location")).toBe("https://web.ceyo.si/settings?a=1");
  });
  it("301s public pages on ceyo.app to the canonical host ceyo.si", async () => {
    const home = await landingHostResponse(new Request("https://ceyo.app/"));
    expect(home?.status).toBe(301);
    expect(home?.headers.get("location")).toBe("https://ceyo.si/");
    const page = await landingHostResponse(new Request("https://ceyo.app/privacy"));
    expect(page?.status).toBe(301);
    expect(page?.headers.get("location")).toBe("https://ceyo.si/privacy");
    const compare = await landingHostResponse(new Request("https://ceyo.app/compare/chatgpt"));
    expect(compare?.headers.get("location")).toBe("https://ceyo.si/compare/chatgpt");
  });
  it("leaves files and the canonical host's public pages alone", async () => {
    expect(await landingHostResponse(new Request("https://ceyo.app/assets/app.js"))).toBeNull();
    expect(await landingHostResponse(new Request("https://ceyo.si/privacy"))).toBeNull();
  });
  it("keeps marketer subdomains (matra) instead of redirecting them", async () => {
    expect(await landingHostResponse(new Request("https://matra.ceyo.app/privacy"))).toBeNull();
  });
  it("404s invented URLs on the landing host instead of a soft-404 shell", async () => {
    const res = await landingHostResponse(new Request("https://ceyo.si/this-page-should-404-xyz"));
    expect(res?.status).toBe(404);
    expect(res?.headers.get("x-robots-tag")).toContain("noindex");
    const app = await landingHostResponse(new Request("https://ceyo.si/chat"));
    expect(app?.headers.get("location")).toBe("https://web.ceyo.si/chat");
  });
  it("serves disallow-all robots and no sitemap on app hosts", async () => {
    const robots = await landingHostResponse(new Request("https://web.ceyo.si/robots.txt"));
    expect(await robots!.text()).toContain("Disallow: /");
    const sitemap = await landingHostResponse(new Request("https://web.ceyo.si/sitemap.xml"));
    expect(sitemap?.status).toBe(404);
  });
  it("does nothing on the web app host", async () => expect(await landingHostResponse(new Request("https://web.ceyo.si/"))).toBeNull());
  it("tags every web.ceyo.si page noindex (canonical lives on ceyo.si)", () => {
    for (const path of ["/", "/pricing", "/docs", "/chat"]) {
      const res = withRobotsTag(new Request(`https://web.ceyo.si${path}`), new Response("<p>x</p>", { headers: { "content-type": "text/html" } }));
      expect(res.headers.get("x-robots-tag"), path).toBe("noindex");
    }
    const landing = withRobotsTag(new Request("https://ceyo.si/"), new Response("<p>x</p>", { headers: { "content-type": "text/html" } }));
    expect(landing.headers.get("x-robots-tag")).toBeNull();
  });
  it("tags Android app pages as not indexable", () => {
    const res = withRobotsTag(new Request("https://app.ceyo.si/"), new Response("<p>x</p>", { headers: { "content-type": "text/html" } }));
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });
});

describe("telegram host routing", () => {
  it("does not serve the landing or redirect on telegram.ceyo.si", async () => {
    expect(await landingHostResponse(new Request("https://telegram.ceyo.si/"))).toBeNull();
    expect(await landingHostResponse(new Request("https://telegram.ceyo.si/settings"))).toBeNull();
  });
  it("tags telegram pages as not indexable", () => {
    const res = withRobotsTag(new Request("https://telegram.ceyo.si/"), new Response("<p>x</p>", { headers: { "content-type": "text/html" } }));
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });
});

describe("unknown paths 404 on every production/deployment host", () => {
  // Behind the Cloudflare proxy the origin sees ceyo.vercel.app, so the
  // deployment alias is the host that actually served the soft 404.
  const hosts = [
    "ceyo.si", "www.ceyo.si", "ceyo.app", "www.ceyo.app", "matra.ceyo.app",
    "web.ceyo.si", "app.ceyo.si", "telegram.ceyo.si", "api.ceyo.si",
    "startups.ceyo.si", "computer.ceyo.si", "ceyo.vercel.app",
  ];
  it.each(hosts)("404s an invented URL on %s instead of the 200 SPA shell", async (host) => {
    const res = await landingHostResponse(new Request(`https://${host}/this-page-should-404-xyz`));
    expect(res?.status).toBe(404);
    expect(res?.headers.get("x-robots-tag")).toContain("noindex");
    expect(await res!.text()).toContain("Page not found");
  });
  it.each(hosts)("404s invented subpaths of real pages on %s", async (host) => {
    for (const path of ["/terms/invented", "/pricing/invented", "/docs/a/b", "/compare/a/b", "/refund/invented"]) {
      const res = await landingHostResponse(new Request(`https://${host}${path}`));
      expect(res?.status, `${host}${path}`).toBe(404);
    }
  });
  it("404s on the deployment alias whatever the forwarded host claims", async () => {
    for (const fwd of ["ceyo.si", "web.ceyo.si", "app.ceyo.si", "telegram.ceyo.si", "evil.example.com"]) {
      const res = await landingHostResponse(new Request("https://ceyo.vercel.app/invented-xyz", { headers: { "x-forwarded-host": fwd } }));
      expect(res?.status, fwd).toBe(404);
    }
  });
  it("404s HEAD as well as GET, and leaves other methods to the app", async () => {
    const head = await landingHostResponse(new Request("https://ceyo.vercel.app/invented-xyz", { method: "HEAD" }));
    expect(head?.status).toBe(404);
    expect(await landingHostResponse(new Request("https://ceyo.vercel.app/invented-xyz", { method: "POST" }))).toBeNull();
  });
  it("404s an unknown docs slug (its route does not 404 by itself)", async () => {
    for (const host of ["ceyo.si", "web.ceyo.si", "ceyo.vercel.app"]) {
      const res = await landingHostResponse(new Request(`https://${host}/docs/invented-xyz`));
      expect(res?.status, host).toBe(404);
      expect(await landingHostResponse(new Request(`https://${host}/docs/get-started`)), host).toBeNull();
      expect(await landingHostResponse(new Request(`https://${host}/docs`)), host).toBeNull();
    }
  });
  it("does not 301 an invented URL on ceyo.app to a 404 on ceyo.si", async () => {
    const res = await landingHostResponse(new Request("https://ceyo.app/terms/invented"));
    expect(res?.status).toBe(404);
  });
  it("keeps the SPA catch-all on preview/localhost/unknown hosts", async () => {
    for (const url of ["https://preview.vercel.app/invented-xyz", "http://localhost:3000/invented-xyz", "https://example.com/invented-xyz"]) {
      expect(await landingHostResponse(new Request(url)), url).toBeNull();
    }
  });
});

describe("known paths pass through on production/deployment hosts", () => {
  const known = [
    "/", "/terms", "/privacy", "/subscription-terms", "/cookies", "/security",
    "/about", "/contact", "/research", "/advisors", "/news", "/pricing", "/delete-account",
    "/contest", "/docs", "/docs/get-started", "/compare", "/compare/chatgpt",
    "/countries", "/countries/egypt", "/guides", "/guides/some-guide", "/en", "/en/egypt", "/ar",
    "/chat", "/settings", "/settings/plans", "/settings/apps/category/ai", "/auth", "/auth/mfa",
    "/auth/callback/google", "/auth/native-return", "/login", "/signup", "/welcome", "/onboarding",
    "/library", "/library/preview/abc", "/invite/token123", "/g/someuser", "/oauth/authorize",
    "/reset-password", "/appsumo", "/redeem", "/link", "/link/whatsapp", "/connected", "/computer",
    "/developers", "/startups", "/v1/models", "/support", "/help", "/gallery", "/control",
    "/api/ceyo-chat", "/api/public/geo", "/assets/app-abc.js", "/brand/ceyo-char.webp",
    "/favicon.ico", "/og-image.jpg", "/site.webmanifest", "/offline.html", "/llms.txt",
    "/.well-known/apple-app-site-association", "/lovable/email/auth/webhook",
  ];
  it.each(["web.ceyo.si", "app.ceyo.si", "telegram.ceyo.si", "ceyo.vercel.app"])(
    "leaves every known path alone on %s",
    async (host) => {
      for (const path of known) {
        expect(await landingHostResponse(new Request(`https://${host}${path}`)), `${host}${path}`).toBeNull();
      }
    },
  );
  it("leaves known public/asset/API paths alone on the landing host", async () => {
    for (const path of ["/terms", "/pricing", "/docs/get-started", "/en/egypt", "/api/ceyo-chat", "/assets/app.js", "/sitemap.xml", "/robots.txt"]) {
      expect(await landingHostResponse(new Request(`https://ceyo.si${path}`)), path).toBeNull();
    }
  });
  it("sends known app screens from the landing host to the web app", async () => {
    for (const path of ["/chat", "/login", "/g/someuser", "/support", "/settings/plans"]) {
      const res = await landingHostResponse(new Request(`https://ceyo.si${path}`));
      expect(res?.status, path).toBe(302);
      expect(res?.headers.get("location"), path).toBe(`https://web.ceyo.si${path}`);
    }
  });
  it("keeps each special surface's own paths reachable", async () => {
    expect(await landingHostResponse(new Request("https://api.ceyo.si/developers"))).toBeNull();
    expect(await landingHostResponse(new Request("https://api.ceyo.si/v1/models"))).toBeNull();
    expect(await landingHostResponse(new Request("https://startups.ceyo.si/startups"))).toBeNull();
    expect(await landingHostResponse(new Request("https://computer.ceyo.si/computer"))).toBeNull();
    expect(await landingHostResponse(new Request("https://computer.ceyo.si/auth"))).toBeNull();
  });
});
