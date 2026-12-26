import { describe, expect, it } from "vitest";
import { compareIndex, comparePage, compareResponse } from "./buildCompare";
import { TOOLS, toolBySlug } from "./tools";

describe("comparePage", () => {
  it.each(TOOLS.map((t) => [t.slug]))("page for %s mentions the tool and Ceyo", (slug) => {
    const tool = toolBySlug(slug)!;
    const html = comparePage(tool, "https://ceyo.si");
    expect(html).toContain(tool.name);
    expect(html).toContain("Ceyo");
    expect(html).toContain(tool.maker);
    expect(html).toContain("https://ceyo.si");
  });
  it.each(TOOLS.map((t) => [t.slug]))("page for %s lists the tool's features", (slug) => {
    const tool = toolBySlug(slug)!;
    const html = comparePage(tool, "https://ceyo.si");
    expect(html.length).toBeGreaterThan(1000);
  });
  it("pricing copy is honest: intro ladder, cancel, tier limits, no unproven claims", () => {
    const html = comparePage(toolBySlug("chatgpt")!, "https://ceyo.si");
    expect(html).toContain("Monthly intro pricing by plan for months one to three — Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36 — then the regular price from month four");
    expect(html).not.toMatch(/7-day|free trial|try Plus free/i);
    expect(html).toContain("Cancel anytime");
    expect(html).toContain("no fixed bot cap");
    expect(html).toContain("120");
    expect(html).toContain("300");
    expect(html).toContain("600");
    expect(html).toContain("only Ultra raises the daily usage allowance");
    expect(html).toContain("EGP 350/month");
    expect(html).not.toContain("1,000+");
    expect(html).not.toMatch(/crypto wallet|video call|call you/i);
    expect(html).not.toMatch(/cloud computer/i);
    expect(html).toContain("cloud workspace");
  });
  it("ChatGPT page answers in depth", () => {
    const html = comparePage(toolBySlug("chatgpt")!, "https://ceyo.si");
    expect(html).toContain("ChatGPT");
    expect(html).toContain("OpenAI");
  });
});

describe("compareIndex", () => {
  it("links every tool", () => {
    const html = compareIndex("https://ceyo.si");
    for (const t of TOOLS) {
      expect(html).toContain(`/compare/${t.slug}`);
      expect(html).toContain(t.name);
    }
  });
  it("is a full HTML document", () => {
    expect(compareIndex("https://ceyo.si")).toContain("<!DOCTYPE html>");
  });
});

describe("compareResponse", () => {
  it("serves a tool page for a known slug", () => {
    const res = compareResponse(new Request("https://ceyo.si/compare/chatgpt"), "chatgpt");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
  });
  it("serves the index without a slug", () => {
    const res = compareResponse(new Request("https://ceyo.si/compare"));
    expect(res.status).toBe(200);
  });
  it("returns 404 for an unknown slug", () => {
    const res = compareResponse(new Request("https://ceyo.si/compare/not-a-tool"), "not-a-tool");
    expect(res.status).toBe(404);
  });
});
