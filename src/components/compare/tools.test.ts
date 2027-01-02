import { describe, expect, it } from "vitest";
import { CEYO_FEATURES, FEATURE_LABELS, TOOLS, toolBySlug } from "./tools";

describe("compare tools data", () => {
  it("has 37 tools", () => {
    expect(TOOLS).toHaveLength(37);
  });
  it("has unique slugs", () => {
    expect(new Set(TOOLS.map((t) => t.slug)).size).toBe(TOOLS.length);
  });
  it("has 9 features with labels", () => {
    expect(CEYO_FEATURES).toHaveLength(9);
    expect(Object.keys(FEATURE_LABELS)).toHaveLength(9);
    for (const f of CEYO_FEATURES) expect(FEATURE_LABELS[f].length).toBeGreaterThan(5);
  });
  it("labels cover every feature", () => {
    expect(FEATURE_LABELS.voice).toContain("voice");
    expect(Object.values(FEATURE_LABELS).join(" ")).not.toMatch(/wallet|1,000\+|phone call|video call/i);
    expect(FEATURE_LABELS.code).toContain("code");
    expect(FEATURE_LABELS.browser).toContain("websites");
  });
  it.each(TOOLS.map((t) => [t.slug, t.name, t.maker, t.kind, t.about, t.bestFor]))(
    "%s has complete copy",
    (_slug, name, maker, kind, about, bestFor) => {
      expect(name.trim().length).toBeGreaterThan(0);
      expect(maker.trim().length).toBeGreaterThan(0);
      expect(kind.trim().length).toBeGreaterThan(0);
      expect(about.trim().length).toBeGreaterThan(10);
      expect(bestFor.trim().length).toBeGreaterThan(5);
    },
  );
  it.each(TOOLS.map((t) => [t.slug, t.has]))(
    "%s only claims known features",
    (_slug, has) => {
      expect(has.length).toBeGreaterThan(0);
      for (const f of has as string[]) expect(CEYO_FEATURES).toContain(f);
      expect(new Set(has).size).toBe(has.length);
    },
  );
  it.each(TOOLS.map((t) => [t.slug]))("toolBySlug finds %s", (slug) => {
    expect(toolBySlug(slug)?.slug).toBe(slug);
  });
  it("toolBySlug returns undefined for unknown slugs", () => {
    expect(toolBySlug("not-a-tool")).toBeUndefined();
    expect(toolBySlug("")).toBeUndefined();
    expect(toolBySlug("CEYO")).toBeUndefined();
  });
  it("finds ChatGPT and Claude Code with expected makers", () => {
    expect(toolBySlug("chatgpt")).toMatchObject({ name: "ChatGPT", maker: "OpenAI" });
    expect(toolBySlug("claude-code")).toMatchObject({ name: "Claude Code", maker: "Anthropic" });
    expect(toolBySlug("gemini")).toMatchObject({ maker: "Google" });
  });
});
