import { describe, expect, it } from "vitest";
import { landingHostResponse, withRobotsTag } from "./hostRouting.server";

describe("landing host routing", () => {
  it("serves the home page as full HTML with its own canonical link", async () => {
    const res = await landingHostResponse(new Request("https://ceyo.si/"));
    expect(res?.status).toBe(200);
    const html = await res!.text();
    expect(html).toContain('<link rel="canonical" href="https://ceyo.si/">');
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
  it.each([
    "/landing", "/login", "/signin", "/signup", "/register", "/reset-password",
    "/wallet", "/referrals", "/referral", "/usage", "/integrations", "/g/someone",
  ])("sends %s on the landing host to the web app instead of 404ing", async (path) => {
    const res = await landingHostResponse(new Request(`https://ceyo.si${path}`));
    expect(res?.status).toBe(302);
    expect(res?.headers.get("location")).toBe(`https://web.ceyo.si${path}`);
  });
  it("keeps the order id on a payment return that lands on the landing host", async () => {
    const res = await landingHostResponse(new Request("https://ceyo.si/settings/plans?order=ceyo_abc"));
    expect(res?.headers.get("location")).toBe("https://web.ceyo.si/settings/plans?order=ceyo_abc");
    const gift = await landingHostResponse(new Request("https://ceyo.si/settings/gift-cards?order=ceyo_gift_1"));
    expect(gift?.headers.get("location")).toBe("https://web.ceyo.si/settings/gift-cards?order=ceyo_gift_1");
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
