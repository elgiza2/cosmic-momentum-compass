import { describe, expect, it } from "vitest";
import { sectionOf, sortConnectors } from "./connectorCategories";
import type { Integration } from "@/lib/integrationsData";

const app = (slug: string, categories: string[], category = "Apps"): Integration => ({
  id: slug, name: slug, description: "", category, categories, app: slug, type: "oauth",
});

describe("connector sections", () => {
  it("maps raw Composio tags into clean sections", () => {
    expect(sectionOf(app("gmail", ["email"])).name).toBe("Productivity");
    expect(sectionOf(app("instagram", ["social media accounts"])).name).toBe("Social");
    expect(sectionOf(app("github", ["developer tools"])).name).toBe("Developer");
    expect(sectionOf(app("stripe", ["payment processing"])).name).toBe("Finance");
    expect(sectionOf(app("spotify", ["video & audio"])).name).toBe("Media");
    expect(sectionOf(app("hubspot", ["crm", "marketing automation"])).name).toBe("Marketing");
    expect(sectionOf(app("fitbit", ["fitness"])).name).toBe("Health");
    expect(sectionOf(app("mystery", ["tag1"])).name).toBe("Business");
  });
  it("orders connected, then popular, then A-Z", () => {
    const items = [app("zzz", []), app("notion", []), app("gmail", []), app("aaa", [])];
    const sorted = sortConnectors(items, (i) => i.app === "zzz");
    expect(sorted.map((i) => i.app)).toEqual(["zzz", "gmail", "notion", "aaa"]);
  });
});
