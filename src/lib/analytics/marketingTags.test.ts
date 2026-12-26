import { describe, expect, it } from "vitest";
import { marketingTagsScript, withMarketingTags } from "./marketingTags";

describe("marketing cookie banner (unified with the app banner)", () => {
  const script = marketingTagsScript();

  it("uses the app banner copy, Reject before Accept, no orange Accept-first variant", () => {
    expect(script).toContain("We use essential storage to keep you signed in.");
    expect(script).toContain("Cookies & Local Storage");
    expect(script).not.toContain("We use optional cookies for analytics and ads measurement");
    expect(script).not.toContain("#ff5a2a");
    expect(script.indexOf('id="ceyo-cookie-reject"')).toBeLessThan(script.indexOf('id="ceyo-cookie-accept"'));
  });

  it("reserves its height so content is not hidden underneath", () => {
    expect(script).toContain("--ceyo-cookie-banner-h");
    expect(script).toContain("body{padding-bottom:var(--ceyo-cookie-banner-h,0px)}");
  });

  it("injects once before </body>", () => {
    const html = withMarketingTags("<html><body>hi</body></html>");
    expect(html).toContain("ceyo-cookie-banner");
    expect(withMarketingTags(html)).toBe(html);
  });
});
