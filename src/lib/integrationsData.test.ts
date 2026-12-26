import { describe, expect, it } from "vitest";
import { integrations } from "./integrationsData";
import { canonicalAppSlug } from "./ceyo/toolkitSlug";

describe("static integrations catalogue", () => {
  it("lists each brand once (no slack_v2 / zoom_admin style duplicates)", () => {
    const names = integrations.map((i) => i.name.trim().toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    const slugs = integrations.map((i) => canonicalAppSlug(i.app));
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const brand of ["Slack", "Zoom", "Telegram", "Vercel", "Calendly", "Help Scout", "Lemon Squeezy"]) {
      expect(integrations.filter((i) => i.name === brand)).toHaveLength(1);
    }
  });

  it("keeps the curated row when a generated variant exists", () => {
    expect(integrations.find((i) => i.name === "Slack")?.app).toBe("slack");
    expect(integrations.find((i) => i.name === "Vercel")?.app).toBe("vercel");
  });
});
