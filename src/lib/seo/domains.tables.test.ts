import { describe, expect, it } from "vitest";
import {
  DOMAINS,
  LANDING_HOSTS,
  SEO_HOST,
  bare,
  canonicalOrigin,
  isProductionHost,
  isPublicPath,
  landingRedirect,
  requestHostOrigin,
  robotsTagFor,
  showsLanding,
  surfaceFor,
  webAppOrigin,
  webAppUrl,
} from "@/config/domains";

describe("constants", () => {
  it("DOMAINS maps the four surfaces", () => {
    expect(DOMAINS).toEqual({ landing: "ceyo.si", web: "web.ceyo.si", android: "app.ceyo.si", telegram: "telegram.ceyo.si" });
  });
  it("LANDING_HOSTS lists the landing hosts", () => {
    expect([...LANDING_HOSTS]).toEqual(["ceyo.si", "ceyo.app", "matra.ceyo.app"]);
  });
  it("SEO_HOST is ceyo.si", () => {
    expect(SEO_HOST).toBe("ceyo.si");
  });
});

describe("bare", () => {
  it.each([
    ["ceyo.si", "ceyo.si"],
    ["CEYO.SI", "ceyo.si"],
    ["www.ceyo.si", "ceyo.si"],
    ["WWW.Ceyo.Si", "ceyo.si"],
    ["localhost:3000", "localhost"],
    ["ceyo.si:8080", "ceyo.si"],
    ["web.ceyo.si:3000", "web.ceyo.si"],
    ["matra.ceyo.app", "matra.ceyo.app"],
    ["", ""],
  ])("bare(%s) = %s", (input, expected) => {
    expect(bare(input as string)).toBe(expected);
  });
});

describe("surfaceFor", () => {
  it.each([
    ["ceyo.si", "landing"],
    ["ceyo.app", "landing"],
    ["matra.ceyo.app", "landing"],
    ["WWW.CEYO.SI", "landing"],
    ["app.ceyo.si", "android"],
    ["web.ceyo.si", "web"],
    ["localhost:3000", "web"],
    ["preview.vercel.app", "web"],
    ["example.com", "web"],
  ])("surfaceFor(%s) = %s", (input, expected) => {
    expect(surfaceFor(input as string)).toBe(expected);
  });
});

describe("isProductionHost", () => {
  it.each([
    "ceyo.si",
    "ceyo.app",
    "matra.ceyo.app",
    "web.ceyo.si",
    "app.ceyo.si",
    "WWW.CEYO.APP",
  ])("isProductionHost(%s) = true", (host) => {
    expect(isProductionHost(host as string)).toBe(true);
  });
  it.each(["localhost", "localhost:3000", "preview.vercel.app", "example.com", "ceyo.io"])(
    "isProductionHost(%s) = false",
    (host) => {
      expect(isProductionHost(host as string)).toBe(false);
    },
  );
});

describe("showsLanding", () => {
  it("landing hosts always show the landing page", () => {
    expect(showsLanding("ceyo.si")).toBe(true);
    expect(showsLanding("ceyo.app", "?landing=0")).toBe(true);
  });
  it("production web/android hosts never show it", () => {
    expect(showsLanding("web.ceyo.si", "?landing=1")).toBe(false);
    expect(showsLanding("app.ceyo.si", "?landing=1")).toBe(false);
  });
  it("previews opt in with ?landing=1", () => {
    expect(showsLanding("preview.vercel.app", "?landing=1")).toBe(true);
    expect(showsLanding("preview.vercel.app", "?landing=0")).toBe(false);
    expect(showsLanding("preview.vercel.app")).toBe(false);
    expect(showsLanding("localhost:3000", "?landing=1")).toBe(true);
  });
  it("other query params do not opt in", () => {
    expect(showsLanding("preview.vercel.app", "?landing=2")).toBe(false);
    expect(showsLanding("preview.vercel.app", "?foo=landing")).toBe(false);
  });
});

describe("landingRedirect", () => {
  it("non-landing hosts never redirect", () => {
    expect(landingRedirect("web.ceyo.si", "/chat")).toBeNull();
    expect(landingRedirect("localhost:3000", "/chat")).toBeNull();
  });
  it("root and public pages stay on the landing host", () => {
    for (const path of ["/", "/terms", "/privacy", "/pricing", "/about", "/docs", "/en", "/ar"]) {
      expect(landingRedirect("ceyo.si", path)).toBeNull();
    }
  });
  it("app paths move to the web app with the same path", () => {
    expect(landingRedirect("ceyo.si", "/chat")).toBe("https://web.ceyo.si/chat");
    expect(landingRedirect("ceyo.si", "/settings")).toBe("https://web.ceyo.si/settings");
    expect(landingRedirect("ceyo.app", "/chat", "?next=/home")).toBe(
      "https://web.ceyo.si/chat?next=/home",
    );
  });
  it("public sub-paths stay", () => {
    expect(landingRedirect("ceyo.si", "/terms/extra")).toBeNull();
    expect(landingRedirect("ceyo.si", "/en/pricing")).toBeNull();
  });
  it("similar-but-different paths redirect", () => {
    expect(landingRedirect("ceyo.si", "/pricing2")).toBe("https://web.ceyo.si/pricing2");
    expect(landingRedirect("ceyo.si", "/terms2")).toBe("https://web.ceyo.si/terms2");
  });
  it("a marketer subdomain adds ?ref= to the redirect", () => {
    // matra.ceyo.app is a landing host; its marketer code is "matra".
    expect(landingRedirect("matra.ceyo.app", "/chat")).toBe("https://web.ceyo.si/chat?ref=matra");
  });
});

describe("webAppUrl / webAppOrigin", () => {
  it("production hosts point at the web app", () => {
    expect(webAppOrigin("ceyo.si", "https://ceyo.si")).toBe("https://web.ceyo.si");
    expect(webAppOrigin("app.ceyo.si", "https://app.ceyo.si")).toBe("https://web.ceyo.si");
    expect(webAppUrl("ceyo.si", "https://ceyo.si", "/chat")).toBe("https://web.ceyo.si/chat");
  });
  it("previews keep their own origin", () => {
    expect(webAppOrigin("localhost:3000", "http://localhost:3000")).toBe("http://localhost:3000");
    expect(webAppUrl("preview.vercel.app", "https://preview.vercel.app", "/chat")).toBe(
      "https://preview.vercel.app/chat",
    );
  });
  it("a marketer host appends ?ref=", () => {
    expect(webAppUrl("matra.ceyo.app", "https://matra.ceyo.app", "/chat")).toBe(
      "https://web.ceyo.si/chat?ref=matra",
    );
    expect(webAppUrl("matra.ceyo.app", "https://matra.ceyo.app", "/chat?x=1")).toBe(
      "https://web.ceyo.si/chat?x=1&ref=matra",
    );
  });
});

describe("canonicalOrigin", () => {
  it("production hosts canonicalise to ceyo.si", () => {
    expect(canonicalOrigin("ceyo.app", "https://ceyo.app")).toBe("https://ceyo.si");
    expect(canonicalOrigin("web.ceyo.si", "https://web.ceyo.si")).toBe("https://ceyo.si");
    expect(canonicalOrigin("matra.ceyo.app", "https://matra.ceyo.app")).toBe("https://ceyo.si");
  });
  it("previews keep their own origin", () => {
    expect(canonicalOrigin("localhost:3000", "http://localhost:3000")).toBe("http://localhost:3000");
  });
});

describe("isPublicPath", () => {
  it.each([
    "/",
    "/terms",
    "/privacy",
    "/subscription-terms",
    "/about",
    "/contact",
    "/cookies",
    "/security",
    "/docs",
    "/pricing",
    "/compare",
    "/countries",
    "/sitemap.xml",
    "/en",
    "/ar",
    "/es",
    "/fr",
    "/de",
    "/pt",
    "/ru",
    "/tr",
    "/hi",
    "/zh",
    "/terms/child",
    "/en/pricing",
  ])("isPublicPath(%s) = true", (path) => {
    expect(isPublicPath(path as string)).toBe(true);
  });
  it.each(["/chat", "/settings", "/login", "/terms2", "/pricing2", "/english", "/enx", "/docs2", ""])(
    "isPublicPath(%s) = false",
    (path) => {
      expect(isPublicPath(path as string)).toBe(false);
    },
  );
});

describe("robotsTagFor", () => {
  it("the Android shell is never indexed", () => {
    expect(robotsTagFor("app.ceyo.si", "/")).toBe("noindex, nofollow");
    expect(robotsTagFor("app.ceyo.si", "/terms")).toBe("noindex, nofollow");
  });
  it("production web host: root and private screens are noindex", () => {
    expect(robotsTagFor("web.ceyo.si", "/")).toBe("noindex");
    expect(robotsTagFor("web.ceyo.si", "/chat")).toBe("noindex");
    expect(robotsTagFor("web.ceyo.si", "/settings")).toBe("noindex");
  });
  it("production web host: public pages are indexable", () => {
    expect(robotsTagFor("web.ceyo.si", "/terms")).toBeNull();
    expect(robotsTagFor("web.ceyo.si", "/pricing")).toBeNull();
    expect(robotsTagFor("web.ceyo.si", "/en")).toBeNull();
  });
  it("landing hosts have no robots tag", () => {
    expect(robotsTagFor("ceyo.si", "/")).toBeNull();
    expect(robotsTagFor("ceyo.si", "/chat")).toBeNull();
  });
  it("previews have no robots tag", () => {
    expect(robotsTagFor("localhost:3000", "/chat")).toBeNull();
    expect(robotsTagFor("preview.vercel.app", "/")).toBeNull();
  });
});

describe("requestHostOrigin", () => {
  const req = (url: string, headers: Record<string, string> = {}) =>
    new Request(url, { headers });
  it("returns the request host and origin", () => {
    const out = requestHostOrigin(req("https://ceyo.si/chat"));
    expect(out.host).toBe("ceyo.si");
    expect(out.origin).toBe("https://ceyo.si");
    expect(out.url.pathname).toBe("/chat");
  });
  it("keeps the port in host and origin", () => {
    const out = requestHostOrigin(req("http://localhost:3000/chat"));
    expect(out.host).toBe("localhost:3000");
    expect(out.origin).toBe("http://localhost:3000");
  });
  it("trusts x-forwarded-host only on localhost", () => {
    const out = requestHostOrigin(req("http://localhost:3000/chat", { "x-forwarded-host": "web.ceyo.si" }));
    expect(out.host).toBe("web.ceyo.si");
    expect(out.origin).toBe("https://web.ceyo.si");
  });
  it("ignores x-forwarded-host on a non-localhost host", () => {
    const out = requestHostOrigin(req("https://ceyo.si/chat", { "x-forwarded-host": "evil.com" }));
    expect(out.host).toBe("ceyo.si");
    expect(out.origin).toBe("https://ceyo.si");
  });
  it("ignores x-forwarded-host on localhost without the header", () => {
    const out = requestHostOrigin(req("http://localhost:3000/"));
    expect(out.host).toBe("localhost:3000");
  });
});
