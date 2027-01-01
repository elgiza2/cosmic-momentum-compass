import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
const read=(p:string)=>readFileSync(p,"utf8");
describe("P10",()=>{
 it("docs dark vars beat light theme",()=>{expect(read("src/styles/ceyo-light.css")).toContain("--st-bg:#1c1c1e");expect(read("src/pages/docs/DocsPage.tsx")).toContain('colorScheme:"dark"')});
 it("terms Kashier only",()=>{const t=read("src/content/subscription-terms.md");expect(t).not.toMatch(/Google Play|crypto|Stripe/i);expect(t).toContain("Kashier in Arab countries")});
 it("annual links + EGP separators",()=>{const t=read("src/components/landing/buildLanding.ts");expect(t).toContain("interval=yearly");expect(t).toContain("egp(eg.monthly)")});
 it("subscriptions redirect",()=>{expect(read("src/routes/subscriptions.tsx")).toContain("/pricing")});
 it("homepage trial: page not drawer, no integrations capsule",()=>{const t=read("src/pages/agent/AgentHubPage.tsx");expect(t).toContain("hub-homepage-root");expect(t).not.toContain("hub-integrations-pill");expect(t).toContain("hub-user-avatar");expect(t).toContain("hub-primary-button");expect(t).toContain("hub-search-trigger")});
});
