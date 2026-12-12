import { describe, expect, it } from "vitest";
import {
  DOMAINS,
  LANDING_HOSTS,
  SEO_HOST,
  bare,
  surfaceFor,
  isProductionHost,
  showsLanding,
  landingRedirect,
  webAppUrl,
  webAppOrigin,
  canonicalOrigin,
  isPublicPath,
  robotsTagFor,
  requestHostOrigin,
} from "./domains";

describe("bare", () => {
  it.each([
    ["ceyo.si", "ceyo.si"],
    ["CEYO.SI", "ceyo.si"],
    ["Ceyo.Si", "ceyo.si"],
    ["www.ceyo.si", "ceyo.si"],
    ["WWW.CEYO.SI", "ceyo.si"],
    ["ceyo.si:8080", "ceyo.si"],
    ["www.ceyo.si:3000", "ceyo.si"],
    ["localhost:5173", "localhost"],
    ["localhost", "localhost"],
    ["web.ceyo.si", "web.ceyo.si"],
    ["matra.ceyo.app", "matra.ceyo.app"],
    ["", ""],
  ])("bare(%s) = %s", (input, expected) => {
    expect(bare(input)).toBe(expected);
  });
});

describe("surfaceFor", () => {
  it.each([
    ["ceyo.si", "landing"],
    ["ceyo.app", "landing"],
    ["matra.ceyo.app", "landing"],
    ["WWW.CEYO.SI", "landing"],
    ["ceyo.si:443", "landing"],
    ["app.ceyo.si", "android"],
    ["APP.CEYO.SI", "android"],
    ["web.ceyo.si", "web"],
    ["localhost:5173", "web"],
    ["preview-123.vercel.app", "web"],
    ["example.com", "web"],
    ["", "web"],
  ])("surfaceFor(%s) = %s", (host, expected) => {
    expect(surfaceFor(host)).toBe(expected);
  });
});

describe("isProductionHost", () => {
  it.each(["ceyo.si", "ceyo.app", "matra.ceyo.app", "web.ceyo.si", "app.ceyo.si", "WWW.CEYO.APP"])(
    "%s is a production host",
    (host) => expect(isProductionHost(host)).toBe(true),
  );
  it.each(["localhost", "localhost:5173", "preview.vercel.app", "example.com", "other.ceyo.si", "ceyo.com"])(
    "%s is not a production host",
    (host) => expect(isProductionHost(host)).toBe(false),
  );
});

describe("showsLanding", () => {
  it("shows landing on every landing host", () => {
    for (const h of LANDING_HOSTS) expect(showsLanding(h)).toBe(true);
  });
  it("never shows landing on the web or android hosts, even with ?landing=1", () => {
    expect(showsLanding("web.ceyo.si", "?landing=1")).toBe(false);
    expect(showsLanding("app.ceyo.si", "?landing=1")).toBe(false);
  });
  it("shows landing on a preview host only with ?landing=1", () => {
    expect(showsLanding("preview.vercel.app", "?landing=1")).toBe(true);
    expect(showsLanding("preview.vercel.app", "")).toBe(false);
    expect(showsLanding("preview.vercel.app", "?landing=0")).toBe(false);
    expect(showsLanding("preview.vercel.app", "?landing=true")).toBe(false);
    expect(showsLanding("localhost:5173", "?foo=1&landing=1")).toBe(true);
  });
});

describe("landingRedirect", () => {
  it("stays on the landing host for / and public pages", () => {
    for (const p of ["/", "/terms", "/terms/", "/privacy", "/pricing", "/pricing/pro", "/compare", "/compare/x", "/countries", "/countries/eg", "/docs", "/docs/intro", "/sitemap.xml", "/en", "/en/eg", "/ar", "/zh/anything"]) {
      expect(landingRedirect("ceyo.si", p)).toBeNull();
    }
  });
  it.each(["/auth", "/auth?mode=signup", "/settings", "/settings/billing", "/chat", "/library", "/onboarding", "/welcome", "/unknown"])(
    "moves %s from the landing host to the web app",
    (path) => {
      expect(landingRedirect("ceyo.si", path)).toBe(`https://web.ceyo.si${path}`);
    },
  );
  it("preserves the query string when redirecting", () => {
    expect(landingRedirect("ceyo.si", "/auth", "?mode=signup&x=1")).toBe("https://web.ceyo.si/auth?mode=signup&x=1");
  });
  it("never redirects off the web or android hosts", () => {
    expect(landingRedirect("web.ceyo.si", "/auth")).toBeNull();
    expect(landingRedirect("app.ceyo.si", "/auth")).toBeNull();
    expect(landingRedirect("localhost:5173", "/auth")).toBeNull();
  });
  it("adds the marketer ref for matra.ceyo.app", () => {
    expect(landingRedirect("matra.ceyo.app", "/auth")).toBe("https://web.ceyo.si/auth?ref=matra");
    expect(landingRedirect("matra.ceyo.app", "/auth", "?mode=signup")).toBe("https://web.ceyo.si/auth?mode=signup&ref=matra");
    expect(landingRedirect("matra.ceyo.app", "/")).toBeNull();
  });
});

describe("webAppOrigin / webAppUrl", () => {
  it("points production hosts at web.ceyo.si", () => {
    for (const h of ["ceyo.si", "ceyo.app", "matra.ceyo.app", "web.ceyo.si", "app.ceyo.si"]) {
      expect(webAppOrigin(h, "https://example.com")).toBe("https://web.ceyo.si");
    }
  });
  it("keeps the current origin on previews and localhost", () => {
    expect(webAppOrigin("preview.vercel.app", "https://preview.vercel.app")).toBe("https://preview.vercel.app");
    expect(webAppOrigin("localhost:5173", "http://localhost:5173")).toBe("http://localhost:5173");
  });
  it.each([
    ["ceyo.si", "https://ceyo.si", "/auth", "https://web.ceyo.si/auth"],
    ["web.ceyo.si", "https://web.ceyo.si", "/settings", "https://web.ceyo.si/settings"],
    ["preview.vercel.app", "https://preview.vercel.app", "/auth", "https://preview.vercel.app/auth"],
    ["matra.ceyo.app", "https://matra.ceyo.app", "/auth", "https://web.ceyo.si/auth?ref=matra"],
    ["matra.ceyo.app", "https://matra.ceyo.app", "/auth?mode=signup", "https://web.ceyo.si/auth?mode=signup&ref=matra"],
  ])("webAppUrl(%s, %s, %s) = %s", (host, origin, path, expected) => {
    expect(webAppUrl(host, origin, path)).toBe(expected);
  });
});

describe("canonicalOrigin", () => {
  it("uses the SEO host on every production host", () => {
    for (const h of ["ceyo.si", "ceyo.app", "matra.ceyo.app", "web.ceyo.si", "app.ceyo.si"]) {
      expect(canonicalOrigin(h, "https://ignored.example")).toBe("https://ceyo.si");
    }
  });
  it("uses the request origin on previews", () => {
    expect(canonicalOrigin("preview.vercel.app", "https://preview.vercel.app")).toBe("https://preview.vercel.app");
  });
  it("SEO_HOST is ceyo.si", () => {
    expect(SEO_HOST).toBe("ceyo.si");
  });
});

describe("isPublicPath", () => {
  it.each(["/", "/terms", "/privacy", "/subscription-terms", "/about", "/contact", "/cookies", "/security", "/docs", "/docs/x", "/pricing", "/compare", "/compare/a", "/countries", "/countries/eg", "/sitemap.xml", "/en", "/ar/eg", "/es", "/fr/x", "/de", "/pt", "/ru", "/tr", "/hi", "/zh"])(
    "%s is public",
    (p) => expect(isPublicPath(p)).toBe(true),
  );
  it.each(["/auth", "/settings", "/chat", "/library", "/onboarding", "/welcome", "/terms2", "/pricing2", "/enx", "/docsx"])(
    "%s is not public",
    (p) => expect(isPublicPath(p)).toBe(false),
  );
  it("the sitemap path matches with a trailing segment (regex allows /sitemap.xml/…)", () => {
    expect(isPublicPath("/sitemap.xml/extra")).toBe(true);
  });
});

describe("robotsTagFor", () => {
  it("never indexes the Android app shell", () => {
    expect(robotsTagFor("app.ceyo.si", "/")).toBe("noindex, nofollow");
    expect(robotsTagFor("app.ceyo.si", "/terms")).toBe("noindex, nofollow");
    expect(robotsTagFor("app.ceyo.si", "/auth")).toBe("noindex, nofollow");
  });
  it("noindexes private screens on the web host", () => {
    expect(robotsTagFor("web.ceyo.si", "/")).toBe("noindex");
    expect(robotsTagFor("web.ceyo.si", "/auth")).toBe("noindex");
    expect(robotsTagFor("web.ceyo.si", "/settings")).toBe("noindex");
  });
  it("allows public pages on the web host", () => {
    expect(robotsTagFor("web.ceyo.si", "/terms")).toBeNull();
    expect(robotsTagFor("web.ceyo.si", "/pricing")).toBeNull();
    expect(robotsTagFor("web.ceyo.si", "/docs")).toBeNull();
  });
  it("returns null for landing hosts and previews", () => {
    expect(robotsTagFor("ceyo.si", "/")).toBeNull();
    expect(robotsTagFor("ceyo.si", "/terms")).toBeNull();
    expect(robotsTagFor("preview.vercel.app", "/auth")).toBeNull();
  });
});

describe("requestHostOrigin", () => {
  it("trusts x-forwarded-host only on localhost", () => {
    const r = requestHostOrigin(
      new Request("http://localhost:5173/terms", { headers: { "x-forwarded-host": "ceyo.si" } }),
    );
    expect(r.host).toBe("ceyo.si");
    expect(r.origin).toBe("https://ceyo.si");
    expect(r.url.pathname).toBe("/terms");
  });
  it("ignores x-forwarded-host off localhost", () => {
    const r = requestHostOrigin(
      new Request("https://web.ceyo.si/terms", { headers: { "x-forwarded-host": "evil.example" } }),
    );
    expect(r.host).toBe("web.ceyo.si");
    expect(r.origin).toBe("https://web.ceyo.si");
  });
  it("uses the request host when no forwarded header is present", () => {
    const r = requestHostOrigin(new Request("https://ceyo.app/pricing"));
    expect(r.host).toBe("ceyo.app");
    expect(r.origin).toBe("https://ceyo.app");
  });
});

describe("domain constants", () => {
  it("DOMAINS maps the four surfaces", () => {
    expect(DOMAINS).toEqual({ landing: "ceyo.si", web: "web.ceyo.si", android: "app.ceyo.si", telegram: "telegram.ceyo.si" });
  });
  it("LANDING_HOSTS lists the landing hosts", () => {
    expect([...LANDING_HOSTS]).toEqual(["ceyo.si", "ceyo.app", "matra.ceyo.app"]);
  });
});
