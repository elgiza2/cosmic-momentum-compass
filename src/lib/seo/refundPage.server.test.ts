import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { refundPageResponse, REFUND_PAGE_HTML } from "./refundPage.server";
import { landingHostResponse } from "./hostRouting.server";
import { buildLandingHtml } from "@/components/landing/buildLanding";

const appLink = (p: string) => `https://web.ceyo.si${p}`;

describe("/refund root fix", () => {
  it("serves the full policy as static HTML with canonical", async () => {
    const res = refundPageResponse("/refund", "");
    expect(res?.status).toBe(200);
    const html = await res!.text();
    expect(html).toContain("<h1>Refund Policy</h1>");
    expect(html).toContain("no automatic refund and no in-app refund button");
    expect(html).toContain('<link rel="canonical" href="https://ceyo.si/refund">');
    expect(html).not.toContain("Something went wrong");
  });
  it("301s /refund-policy to /refund keeping the query", () => {
    const res = refundPageResponse("/refund-policy", "?a=1");
    expect(res?.status).toBe(301);
    expect(res?.headers.get("location")).toBe("https://ceyo.si/refund?a=1");
  });
  it("has zero imports, so no broken chain can 500 it", () => {
    const src = readFileSync("src/lib/seo/refundPage.server.ts", "utf8");
    expect(src).not.toMatch(/^\s*import\s/m);
    expect(REFUND_PAGE_HTML.length).toBeGreaterThan(1000);
  });
  it.each(["https://ceyo.si/refund", "https://web.ceyo.si/refund", "https://ceyo.vercel.app/refund"])(
    "host routing serves %s before the app router",
    async (url) => {
      const res = await landingHostResponse(new Request(url));
      expect(res?.status).toBe(200);
      expect(await res!.text()).toContain("Refund Policy");
    },
  );
});

describe("Vodafone Cash on pricing", () => {
  it("English pricing page names Vodafone Cash with Egypt prices", () => {
    const html = buildLandingHtml({ lang: "en", appLink, mode: "pricing" });
    expect(html).toContain("Vodafone Cash");
    expect(html).toContain("EGP 350");
    expect(html).toContain("EGP 1050");
    expect(html).toContain("EGP 2100");
  });
  it("Arabic pricing page names فودافون كاش", () => {
    const html = buildLandingHtml({ lang: "ar", appLink, mode: "pricing" });
    expect(html).toContain("فودافون كاش");
  });
  it("home page names Vodafone Cash too", () => {
    expect(buildLandingHtml({ lang: "en", appLink })).toContain("Vodafone Cash");
    expect(buildLandingHtml({ lang: "ar", appLink })).toContain("فودافون كاش");
  });
});
