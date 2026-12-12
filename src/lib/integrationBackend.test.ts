import { describe, expect, it, vi } from "vitest";
import { integrationSlug, loadIntegrationConnections, loadToolkitCatalog, toolkitToIntegration } from "./integrationBackend";
import type { Integration } from "./integrationsData";

const accountsFn = vi.hoisted(() => vi.fn());
const toolkitsFn = vi.hoisted(() => vi.fn());
vi.mock("./ceyo/integrations.functions", () => ({
  integrationAccounts: accountsFn,
  integrationConnect: vi.fn(),
  integrationDisconnect: vi.fn(),
  integrationToolkits: toolkitsFn,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getUser: vi.fn() } } }));

const gmail = { id: "gmail", name: "Gmail", description: "", category: "Communication", app: "gmail", type: "oauth" } as Integration;
const outlook = { ...gmail, id: "microsoft_outlook", name: "Outlook", app: "microsoft_outlook" } as Integration;

describe("integrationSlug", () => {
  it("matches the server toolkit slug for catalogue ids", () => {
    expect(integrationSlug("microsoft_outlook")).toBe("outlook");
    expect(integrationSlug("google_sheets")).toBe("googlesheets");
    expect(integrationSlug("airtable_oauth")).toBe("airtable");
  });
});

describe("loadIntegrationConnections", () => {
  it("maps active accounts onto catalogue apps via the shared slug", async () => {
    accountsFn.mockResolvedValueOnce({ accounts: [{ id: "a1", app: "outlook", label: "me@x.com", status: "ACTIVE" }] });
    const state = await loadIntegrationConnections([gmail, outlook]);
    expect(state.connectedApps.microsoft_outlook).toBe(true);
    expect(state.connectedApps.gmail).toBe(false);
    expect(state.providerWarning).toBeUndefined();
  });

  it("degrades to a plain warning when the provider key is missing", async () => {
    accountsFn.mockRejectedValueOnce(new Error("Composio is not configured"));
    const state = await loadIntegrationConnections([gmail]);
    expect(state.accounts).toEqual([]);
    expect(state.providerWarning).toMatch(/not available right now/);
  });

  it("degrades to a plain warning when the provider key is invalid", async () => {
    accountsFn.mockRejectedValueOnce(new Error("Composio needs a valid project API key"));
    const state = await loadIntegrationConnections([gmail]);
    expect(state.providerWarning).toMatch(/not available right now/);
  });

  it("rethrows unrelated errors", async () => {
    accountsFn.mockRejectedValueOnce(new Error("network down"));
    await expect(loadIntegrationConnections([gmail])).rejects.toThrow("network down");
  });
});

describe("toolkit catalog", () => {
  it("maps a toolkit row with enrichment and unavailable state", () => {
    const row = toolkitToIntegration(
      { slug: "outlook", name: "Outlook", description: "Mail", logo: "https://logo.example.com/o.png", categories: ["Communication"], available: false },
      outlook,
    );
    expect(row).toMatchObject({ app: "outlook", available: false, logoUrl: "https://logo.example.com/o.png", category: "Communication" });
  });

  it("loads every toolkit from the provider catalog", async () => {
    toolkitsFn.mockResolvedValueOnce({ toolkits: [
      { slug: "gmail", name: "Gmail", description: "", logo: "", categories: [], available: true, authType: "managed" },
      { slug: "some_new_app", name: "Some New App", description: "New", logo: "", categories: ["AI"], available: true, authType: "own_credentials", domain: "somenewapp.example.com" },
    ] });
    const catalog = await loadToolkitCatalog([gmail]);
    expect(catalog.map((i) => i.app)).toEqual(["gmail", "some_new_app"]);
    expect(catalog[1].category).toBe("AI");
    expect(catalog[1]).toMatchObject({ available: true, authType: "own_credentials", domain: "somenewapp.example.com" });
  });

  it("never renders static entries whose slug is not in the live catalog", async () => {
    const dead = { ...gmail, id: "evernote", name: "Evernote", app: "evernote" } as Integration;
    toolkitsFn.mockResolvedValueOnce({ toolkits: [
      { slug: "gmail", name: "Gmail", description: "", logo: "", categories: [], available: true, authType: "managed" },
    ] });
    const catalog = await loadToolkitCatalog([gmail, dead]);
    expect(catalog.map((i) => i.app)).toEqual(["gmail"]);
  });

  it("throws on an empty catalog so the UI keeps the static fallback", async () => {
    toolkitsFn.mockResolvedValueOnce({ toolkits: [] });
    await expect(loadToolkitCatalog([gmail])).rejects.toThrow("empty");
  });
});
