import { describe, expect, it } from "vitest";
import { landingRedirect, showsLanding, surfaceFor, webAppOrigin } from "./domains";

describe("domain split", () => {
  it("ceyo.si is the landing", () => expect(surfaceFor("ceyo.si")).toBe("landing"));
  it("ceyo.app is the landing", () => expect(surfaceFor("ceyo.app")).toBe("landing"));
  it("www.ceyo.app is the landing", () => expect(surfaceFor("www.ceyo.app")).toBe("landing"));
  it("web.ceyo.si is the web app", () => expect(surfaceFor("web.ceyo.si")).toBe("web"));
  it("app.ceyo.si is the Android app", () => expect(surfaceFor("app.ceyo.si")).toBe("android"));
  it("the landing page shows on ceyo.app", () => expect(showsLanding("ceyo.app")).toBe(true));
  it("the landing page never shows in the Android app", () => expect(showsLanding("app.ceyo.si", "?landing=1")).toBe(false));
  it("the landing page never shows in the web app", () => expect(showsLanding("web.ceyo.si", "?landing=1")).toBe(false));
  it("the mobile home stays on the landing, never bounces to signup (Dec 24)", () => {
    expect(showsLanding("ceyo.si", "", true)).toBe(true);
    expect(showsLanding("ceyo.app", "?landing=1", true)).toBe(true);
    expect(landingRedirect("ceyo.si", "/", "", true)).toBeNull();
    expect(landingRedirect("ceyo.si", "/privacy", "", true)).toBeNull();
    // App paths still move to the web app on a phone.
    expect(landingRedirect("ceyo.si", "/settings", "", true)).toBe("https://web.ceyo.si/settings");
  });
  it("previews can open the landing page", () => expect(showsLanding("localhost:8080", "?landing=1")).toBe(true));
  it("the landing home stays on ceyo.si", () => expect(landingRedirect("ceyo.si", "/")).toBeNull());
  it("app paths on ceyo.app move to web.ceyo.si", () => expect(landingRedirect("ceyo.app", "/settings", "?a=1")).toBe("https://web.ceyo.si/settings?a=1"));
  it("legal pages stay on ceyo.si", () => expect(landingRedirect("ceyo.si", "/privacy")).toBeNull());
  it("the web app never redirects", () => expect(landingRedirect("web.ceyo.si", "/settings")).toBeNull());
  it("landing buttons open web.ceyo.si", () => expect(webAppOrigin("ceyo.app", "https://ceyo.app")).toBe("https://web.ceyo.si"));
});

import { canonicalOrigin, robotsTagFor } from "./domains";
describe("search engine addresses", () => {
  it("every production host points search engines at ceyo.si", () => {
    expect(["ceyo.app", "matra.ceyo.app", "web.ceyo.si"].map((h) => canonicalOrigin(h, `https://${h}`))).toEqual(["https://ceyo.si", "https://ceyo.si", "https://ceyo.si"]);
  });
  it("localhost keeps its own address", () => expect(canonicalOrigin("localhost:8080", "http://localhost:8080")).toBe("http://localhost:8080"));
  it("duplicate hosts canonicalise to ceyo.si, never to themselves", () => {
    for (const h of ["web.ceyo.si", "ceyo.lovable.app", "preview.vercel.app"]) {
      expect(canonicalOrigin(h, `https://${h}`)).toBe("https://ceyo.si");
    }
  });
  it("the Android app is never indexed", () => expect(robotsTagFor("app.ceyo.si", "/pricing")).toBe("noindex, nofollow"));
  it("private web-app screens are not indexed", () => expect(robotsTagFor("web.ceyo.si", "/settings")).toBe("noindex"));
  it("public pages on the web host are duplicates of ceyo.si, so noindex too", () => expect(robotsTagFor("web.ceyo.si", "/privacy")).toBe("noindex"));
  it("Lovable/preview duplicates are never indexed", () => {
    expect(robotsTagFor("ceyo.lovable.app", "/")).toBe("noindex, nofollow");
    expect(robotsTagFor("preview.vercel.app", "/pricing")).toBe("noindex, nofollow");
    expect(robotsTagFor("localhost:8080", "/")).toBeNull();
  });
  it("the landing is indexable", () => expect(robotsTagFor("ceyo.app", "/")).toBeNull());
});

import { isTelegramSurface, telegramFeaturesAllowed } from "./domains";
describe("telegram surface (Dec 12 structure)", () => {
  it("telegram.ceyo.si is the telegram version", () => expect(surfaceFor("telegram.ceyo.si")).toBe("telegram"));
  it("landing never shows on telegram/app/web hosts", () => {
    for (const h of ["telegram.ceyo.si", "app.ceyo.si", "web.ceyo.si"]) expect(showsLanding(h, "?landing=1")).toBe(false);
  });
  it("telegram-only features are blocked on landing/web/android production hosts", () => {
    for (const h of ["ceyo.si", "ceyo.app", "web.ceyo.si", "app.ceyo.si"]) expect(telegramFeaturesAllowed(h)).toBe(false);
    expect(telegramFeaturesAllowed("telegram.ceyo.si")).toBe(true);
    expect(isTelegramSurface("telegram.ceyo.si")).toBe(true);
    expect(isTelegramSurface("web.ceyo.si")).toBe(false);
  });
  it("telegram version is never indexed; SEO stays on ceyo.si", () => {
    expect(robotsTagFor("telegram.ceyo.si", "/")).toBe("noindex, nofollow");
    expect(robotsTagFor("telegram.ceyo.si", "/pricing")).toBe("noindex, nofollow");
    expect(canonicalOrigin("telegram.ceyo.si", "https://telegram.ceyo.si")).toBe("https://ceyo.si");
  });
  it("app paths on ceyo.si still move to the web version", () =>
    expect(landingRedirect("ceyo.si", "/chat")).toBe("https://web.ceyo.si/chat"));
});

describe("api surface", () => {
  it("api.ceyo.si is api only", () => {
    expect(surfaceFor("api.ceyo.si")).toBe("api");
    expect(landingRedirect("api.ceyo.si", "/")).toBeNull();
    expect(landingRedirect("api.ceyo.si", "/developers")).toBeNull();
    expect(landingRedirect("api.ceyo.si", "/v1/models")).toBeNull();
    expect(landingRedirect("api.ceyo.si", "/chat")).toBe("https://api.ceyo.si/");
    expect(landingRedirect("api.ceyo.si", "/auth")).toBe("https://api.ceyo.si/");
    expect(surfaceFor("startups.ceyo.si")).toBe("startups");
    expect(landingRedirect("startups.ceyo.si", "/")).toBeNull();
    expect(landingRedirect("startups.ceyo.si", "/startups")).toBeNull();
    expect(landingRedirect("startups.ceyo.si", "/chat")).toBe("https://startups.ceyo.si/");
  });
});
