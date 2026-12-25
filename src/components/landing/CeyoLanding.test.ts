import { describe, expect, it } from "vitest";
import { landingAppLink, TOP_LINK_SCRIPT } from "./CeyoLanding";

// Regression (Dec 25, 2026): "Start with Ceyo" on ceyo.si opened
// web.ceyo.si inside the landing's srcdoc iframe, where the app's
// frame-ancestors CSP blocked it ("This content is blocked"). The click
// interceptor only routed same-origin links to the top frame, but Start
// points at web.ceyo.si — a different origin from ceyo.si.
describe("landing Start button navigation", () => {
  it("routes Ceyo subdomain links to the top frame, not the iframe", () => {
    expect(TOP_LINK_SCRIPT).toContain('host.endsWith(".ceyo.si")');
    expect(TOP_LINK_SCRIPT).toContain("window.top.location.href = u.href");
    expect(TOP_LINK_SCRIPT).toContain("e.preventDefault()");
  });

  it("keeps anchors and external links on default behaviour", () => {
    expect(TOP_LINK_SCRIPT).toContain('raw.charAt(0) === "#"');
    expect(TOP_LINK_SCRIPT).toContain("if (!own) return;");
  });

  it("preserves UTM/fbclid/ref through the Start link", () => {
    const url = landingAppLink(
      "ceyo.si",
      "https://ceyo.si",
      "?utm_source=facebook&utm_campaign=launch&fbclid=fb123&ref=hamza123&email=a@b.com",
      "/welcome",
    );
    expect(url.startsWith("https://web.ceyo.si/welcome?")).toBe(true);
    expect(url).toContain("utm_source=facebook");
    expect(url).toContain("utm_campaign=launch");
    expect(url).toContain("fbclid=fb123");
    expect(url).toContain("ref=hamza123");
    expect(url).not.toContain("a@b.com");
  });

  it("keeps plan params and appends attribution after them", () => {
    const url = landingAppLink("ceyo.si", "https://ceyo.si", "?fbclid=fb123", "/welcome?plan=plus&interval=monthly");
    expect(url).toBe("https://web.ceyo.si/welcome?plan=plus&interval=monthly&fbclid=fb123");
  });
});
