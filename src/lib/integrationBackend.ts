import { supabase } from "@/integrations/supabase/client";
import type { Integration } from "./integrationsData";
import { integrationAccounts, integrationConnect, integrationConnectOAuthApp, integrationDisconnect, integrationPermissions, integrationPermissionSet, integrationToolkits } from "./ceyo/integrations.functions";

export type ToolkitInfo = { slug: string; name: string; description: string; logo?: string; categories: string[]; available?: boolean; authType?: Integration["authType"]; docsUrl?: string; domain?: string };
export type NeedsOAuthApp = { slug: string; scheme: string; fields: { name: string; label: string; secret?: boolean }[]; docsUrl?: string };

/** Map one Composio toolkit onto the catalogue row shape, enriching from the
 *  static catalogue (nicer description/category/domain) when slugs match. */
export function toolkitToIntegration(toolkit: ToolkitInfo, enrichment?: Integration): Integration {
  return {
    id: toolkit.slug,
    name: toolkit.name || enrichment?.name || toolkit.slug,
    description: enrichment?.description || toolkit.description || `Connect ${toolkit.name} and let your bots work in it.`,
    category: toolkit.categories[0] || enrichment?.category || "Apps",
    categories: toolkit.categories,
    app: toolkit.slug,
    type: "oauth",
    domain: toolkit.domain || enrichment?.domain,
    logoUrl: toolkit.logo || `https://logos.composio.dev/api/${toolkit.slug}`,
    available: toolkit.available !== false,
    authType: toolkit.authType,
    docsUrl: toolkit.docsUrl,
  };
}

/** Every Composio toolkit (2259 live-verified Dec 11, 2026), live from the
 *  provider catalog — the live catalog is the source of truth, so static
 *  entries whose slug no longer exists live (646 of 1033) never render once
 *  this loads; static data only enriches matching live rows. Throws on
 *  provider/config errors so callers can fall back to the static catalogue. */
export async function loadToolkitCatalog(staticCatalog: Integration[]): Promise<Integration[]> {
  const { toolkits } = await integrationToolkits();
  if (!toolkits.length) throw new Error("Toolkit catalog is empty");
  const bySlug = new Map<string, Integration>();
  for (const item of staticCatalog) {
    bySlug.set(integrationSlug(item.app), item);
    bySlug.set(integrationSlug(item.app).replace(/_/g, ""), item);
  }
  return toolkits.map((toolkit) => toolkitToIntegration(toolkit,
    bySlug.get(toolkit.slug) || bySlug.get(toolkit.slug.replace(/_/g, ""))));
}

export type IntegrationMeta = Record<string, any>;
export type IntegrationAccount = { id: string; app: string; label: string; status: string };
export interface IntegrationConnectionSnapshot {
  connectedApps: Record<string, boolean>;
  appMeta: Record<string, IntegrationMeta>;
  accounts: IntegrationAccount[];
  providerWarning?: string | null;
}
import { toolkitSlug } from "./ceyo/toolkitSlug";
export const integrationSlug = toolkitSlug;
/** Server messages that mean "connections are unavailable", not a user error. */
const UNAVAILABLE = /not configured|valid project API key/i;
export async function requireSignedInUser() {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new Error("Please sign in first");
  return data.user;
}
export async function loadIntegrationConnections(catalog: Integration[]): Promise<IntegrationConnectionSnapshot> {
  let accounts: IntegrationAccount[];
  try {
    accounts = (await integrationAccounts()).accounts;
  } catch (error) {
    // Missing/invalid provider key: show the catalogue with a plain warning
    // instead of failing the whole page with a raw server error.
    if (error instanceof Error && UNAVAILABLE.test(error.message)) {
      return { connectedApps: {}, appMeta: {}, accounts: [], providerWarning: "App connections are not available right now. Try again later." };
    }
    throw error;
  }
  const connectedApps: Record<string, boolean> = {};
  const appMeta: Record<string, IntegrationMeta> = {};
  // Index accounts once (catalogue is 2,259 rows; per-row filter was O(n·m)).
  const bySlug = new Map<string, IntegrationAccount[]>();
  for (const account of accounts) {
    if (account.status !== "ACTIVE") continue;
    const list = bySlug.get(account.app) || [];
    list.push(account); bySlug.set(account.app, list);
  }
  for (const integration of catalog) {
    const matches = bySlug.get(integrationSlug(integration.app)) || [];
    connectedApps[integration.app] = matches.length > 0;
    if (matches.length) appMeta[integration.app] = { accounts: matches, account_name: matches.map((a) => a.label).join(", ") };
  }
  return { connectedApps, appMeta, accounts };
}
export async function startIntegrationConnection(integration: Integration) {
  const popup = window.open("about:blank", "ceyo-connect", "popup,width=720,height=820");
  if (!popup) throw new Error("Allow popups to authorize this account");
  try {
    const result = await integrationConnect({ data: { app: integration.app } });
    if ("needsOAuthApp" in result && result.needsOAuthApp) {
      popup.close();
      return { mode: "needs_oauth_app" as const, popup: null, needsOAuthApp: result.needsOAuthApp as NeedsOAuthApp };
    }
    popup.location.href = (result as { url: string }).url;
    return { mode: "oauth" as const, popup };
  } catch (error) { popup.close(); throw error; }
}
/** OAuth-only toolkit: submit the user's own developer-app credentials.
 *  They go straight to the server function (then Composio); never stored. */
export async function startOAuthAppConnection(integration: Integration, clientId: string, clientSecret: string) {
  const popup = window.open("about:blank", "ceyo-connect", "popup,width=720,height=820");
  if (!popup) throw new Error("Allow popups to authorize this account");
  try {
    const result = await integrationConnectOAuthApp({ data: { app: integration.app, clientId, clientSecret } });
    popup.location.href = result.url;
    return { mode: "oauth" as const, popup };
  } catch (error) { popup.close(); throw error; }
}
export async function disconnectIntegration(integration: Integration, accountId?: string) {
  if (!accountId) throw new Error(`Choose the ${integration.name} account to disconnect`);
  await integrationDisconnect({ data: { accountId } });
}
export async function waitForConnectionRefresh(refresh: () => Promise<boolean>, popup?: Window | null) {
  // Fast path: the /connected callback page postMessages the opener when the
  // OAuth window finishes; polling below remains the fallback.
  let signaled: boolean | null = null;
  const onMessage = (event: MessageEvent) => {
    if (event.origin !== window.location.origin) return;
    const data = event.data as { type?: string; ok?: boolean } | null;
    if (data?.type === "ceyo-connected") signaled = data.ok !== false;
  };
  window.addEventListener("message", onMessage);
  try {
    for (let attempt = 0; attempt < 72; attempt++) {
      await new Promise((resolve) => window.setTimeout(resolve, 2500));
      if (signaled === false) throw new Error("Authorization was not completed");
      if (await refresh()) return;
      if (signaled && attempt > 4) throw new Error("Authorization finished but the account is not active yet. Try refreshing your accounts.");
      if (popup?.closed && attempt > 12) throw new Error("Authorization was not completed");
    }
    throw new Error("Authorization is still pending. Try refreshing your accounts.");
  } finally {
    window.removeEventListener("message", onMessage);
  }
}
export type { AppPermissions, IntegrationPermissions, PermissionMode } from "./ceyo/integrationPermissions";
export { resolvePermissions } from "./ceyo/integrationPermissions";
export async function loadIntegrationPermissions() { return integrationPermissions(); }
export async function setIntegrationPermission(app: string, kind: "read" | "write" | "background", mode: "allow" | "ask" | "deny") {
  await integrationPermissionSet({ data: { app: integrationSlug(app), kind, mode } });
}
