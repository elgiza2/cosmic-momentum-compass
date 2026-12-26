import { supabase } from "@/integrations/supabase/client";
import type { Integration } from "./integrationsData";
import { getUserLang } from "./authI18n";
import { isHttpsUrl, openExternalBrowser, shouldUseExternalBrowser } from "./native/externalBrowser";
import { integrationAccounts, integrationConnect, integrationConnectOAuthApp, integrationDisconnect, integrationPermissions, integrationPermissionSet, integrationToolkits } from "./ceyo/integrations.functions";

export type ToolkitInfo = { slug: string; name: string; description: string; logo?: string; categories: string[]; available?: boolean; authType?: Integration["authType"]; docsUrl?: string; domain?: string };
export type NeedsOAuthApp = { slug: string; scheme: string; fields: { name: string; label: string; secret?: boolean }[]; docsUrl?: string };

/** Map one Composio toolkit onto the catalogue row shape, enriching from the
 *  static catalogue (nicer description/category/domain) when slugs match. */
export function toolkitToIntegration(toolkit: ToolkitInfo, enrichment?: Integration): Integration {
  return {
    id: toolkit.slug,
    name: enrichment && toolkit.slug.endsWith("_mcp") ? enrichment.name : toolkit.name || enrichment?.name || toolkit.slug,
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
  const mapped = toolkits.map((toolkit) => toolkitToIntegration(toolkit,
    bySlug.get(toolkit.slug) || bySlug.get(toolkit.slug.replace(/_/g, "")) ||
    (toolkit.slug === "vercel_mcp" ? bySlug.get("vercel") : undefined)));
  // One row per brand: Composio lists some brands under several toolkit
  // slugs (vercel_mcp + vercel_token_auth both rendered as "Vercel", and
  // connecting one never marked the other connected). Prefer the row that
  // connects without the user's own developer app, then the plain slug.
  const rank = (i: Integration) => (i.authType === "oauth_app" ? 2 : 0) + (i.app.endsWith("_mcp") ? 1 : 0);
  // Brand variants also arrive under unrelated slugs with the same display
  // name (slack_v2, zoom_admin…), so identity is canonical slug OR brand
  // name — otherwise the directory shows the same app twice and any count
  // derived from it is wrong.
  const brandKey = (i: Integration) => `name:${i.name.trim().toLowerCase().replace(/\s+/g, " ")}`;
  const deduped = new Map<string, Integration>();
  for (const row of mapped) {
    const keys = [canonicalAppSlug(row.app), brandKey(row)];
    const prev = keys.map((k) => deduped.get(k)).find(Boolean);
    if (!prev || rank(row) < rank(prev)) {
      if (prev) for (const [k, v] of deduped) if (v === prev) deduped.delete(k);
      for (const k of keys) deduped.set(k, row);
    }
  }
  const rows = [...new Set(deduped.values())];
  // Vercel must always be listed/searchable even if the live catalog only
  // returns it under a variant slug or drops it between pages.
  if (!rows.some((r) => /vercel/i.test(`${r.id} ${r.name}`))) {
    const vercel = staticCatalog.find((i) => integrationSlug(i.app) === "vercel");
    if (vercel) rows.push({ ...vercel, app: "vercel", available: true });
  }
  return rows;
}

export type IntegrationMeta = Record<string, any>;
export type IntegrationAccount = { id: string; app: string; label: string; status: string };
export interface IntegrationConnectionSnapshot {
  connectedApps: Record<string, boolean>;
  appMeta: Record<string, IntegrationMeta>;
  accounts: IntegrationAccount[];
  providerWarning?: string | null;
}
import { canonicalAppSlug, sameApp, toolkitSlug } from "./ceyo/toolkitSlug";
export const integrationSlug = toolkitSlug;
export { canonicalAppSlug, sameApp };

/** Directory search: every word must match somewhere (name, description,
 *  slug, categories, domain), ignoring spaces/underscores/hyphens, so
 *  "google sheets", "sheets google" and "googlesheets" all find it. The old
 *  whole-phrase includes() missed reordered/multi-word queries entirely. */
export function integrationMatchesQuery(item: Integration, query: string): boolean {
  const norm = (v: string) => v.toLowerCase().replace(/[\s_-]+/g, "");
  const haystack = norm([item.name, item.description, item.app, item.id, item.category, ...(item.categories || []), item.domain || ""].join(" "));
  const words = query.toLowerCase().split(/[\s_-]+/).filter(Boolean);
  return words.every((w) => haystack.includes(norm(w)));
}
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
    const key = canonicalAppSlug(account.app);
    const list = bySlug.get(key) || [];
    list.push(account); bySlug.set(key, list);
  }
  for (const integration of catalog) {
    const matches = bySlug.get(canonicalAppSlug(integration.app)) || [];
    // Key by both the catalogue app id and the canonical slug: the static
    // catalogue (google_sheets / vercel) is swapped for the live one
    // (googlesheets / vercel_mcp) seconds after paint, and keying only by
    // the row id made every connected badge vanish on the swap.
    connectedApps[integration.app] = matches.length > 0;
    connectedApps[canonicalAppSlug(integration.app)] = matches.length > 0;
    if (matches.length) appMeta[integration.app] = { accounts: matches, account_name: matches.map((a) => a.label).join(", ") };
  }
  return { connectedApps, appMeta, accounts };
}
export async function startIntegrationConnection(integration: Integration, preopened?: Window | null) {
  // Android app: NEVER pre-open about:blank. The WebView shell hands
  // window.open() to Chrome as a separate tab that the returned handle
  // cannot navigate, stranding the user on a blank page. Get the real
  // connect URL first, then open it in the external browser/Custom Tab
  // (Google/provider OAuth breaks inside the in-app WebView anyway).
  // /connected returns via intent deep link into the app.
  if (shouldUseExternalBrowser()) {
    preopened?.close();
    const result = await integrationConnect({ data: { app: integration.app, lang: getUserLang() } });
    if ("needsOAuthApp" in result && result.needsOAuthApp) {
      return { mode: "needs_oauth_app" as const, popup: null, needsOAuthApp: result.needsOAuthApp as NeedsOAuthApp };
    }
    const url = (result as { url?: string }).url;
    if (!isHttpsUrl(url)) throw new Error("Connection link is unavailable. Try again.");
    const mode = await openExternalBrowser(url);
    return { mode, popup: null };
  }
  // Web callers that must await anything first (chat connect card) open the
  // popup synchronously inside the tap and pass it in: opening it after an
  // await loses the user gesture and the browser blocks it as a popup.
  const popup = preopened !== undefined ? preopened : window.open("about:blank", "ceyo-connect", "popup,width=720,height=820");
  try {
    const result = await integrationConnect({ data: { app: integration.app, lang: getUserLang() } });
    if ("needsOAuthApp" in result && result.needsOAuthApp) {
      popup?.close();
      return { mode: "needs_oauth_app" as const, popup: null, needsOAuthApp: result.needsOAuthApp as NeedsOAuthApp };
    }
    const url = (result as { url?: string }).url;
    if (!isHttpsUrl(url)) { popup?.close(); throw new Error("Connection link is unavailable. Try again."); }
    if (!popup) {
      // Popup blocked: go in this tab instead of dead-ending on
      // "Allow popups". /connected returns to Settings on web.
      window.location.assign(url);
      return { mode: "redirect" as const, popup: null };
    }
    popup.location.href = url;
    return { mode: "oauth" as const, popup };
  } catch (error) { popup?.close(); throw error; }
}
/** OAuth-only toolkit: submit the user's own developer-app credentials.
 *  They go straight to the server function (then Composio); never stored. */
export async function startOAuthAppConnection(integration: Integration, clientId: string, clientSecret: string) {
  if (shouldUseExternalBrowser()) {
    const result = await integrationConnectOAuthApp({ data: { app: integration.app, lang: getUserLang(), clientId, clientSecret } });
    if (!isHttpsUrl(result.url)) throw new Error("Connection link is unavailable. Try again.");
    const mode = await openExternalBrowser(result.url);
    return { mode, popup: null };
  }
  const popup = window.open("about:blank", "ceyo-connect", "popup,width=720,height=820");
  try {
    const result = await integrationConnectOAuthApp({ data: { app: integration.app, lang: getUserLang(), clientId, clientSecret } });
    if (!isHttpsUrl(result.url)) { popup?.close(); throw new Error("Connection link is unavailable. Try again."); }
    if (!popup) { window.location.assign(result.url); return { mode: "redirect" as const, popup: null }; }
    popup.location.href = result.url;
    return { mode: "oauth" as const, popup };
  } catch (error) { popup?.close(); throw error; }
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
      // A transient network error while polling must not abort the wait:
      // the account may already be connected on the provider side.
      let done = false;
      try { done = await refresh(); } catch { /* keep polling */ }
      if (done) return;
      if (signaled && attempt > 20) throw new Error("Authorization finished but the account is not active yet. Try refreshing your accounts.");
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
  await integrationPermissionSet({ data: { app: canonicalAppSlug(app), kind, mode } });
}
