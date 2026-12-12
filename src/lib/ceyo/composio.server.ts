import { getProviderKey } from "@/lib/keys/providerKey.server";
import { z } from "zod";
import { actionInput } from "./toolSchemas";
const BASE = "https://backend.composio.dev/api/v3.1";
import { toolkitSlug } from "./toolkitSlug";
export { toolkitSlug };

export async function composio(path: string, method = "GET", body?: unknown) {
  const key = await getProviderKey("composio");
  if (!key) throw new Error("Composio is not configured");
  const response = await fetch(`${BASE}${path}`, { method, headers: { "x-api-key": key, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!response.ok) {
    await response.text();
    console.error(`Composio request failed [${response.status}]`);
    throw new Error(response.status === 401 ? "Composio needs a valid project API key" : response.status === 429 ? "Too many requests right now. Wait a minute and try again." : `Composio request failed (${response.status})`);
  }
  return response.status === 204 ? {} : response.json();
}
export type ToolkitAuthType = "managed" | "no_auth" | "own_credentials" | "oauth_app";
export type ToolkitInfo = { slug: string; name: string; description: string; logo?: string; categories: string[]; available: boolean; authType: ToolkitAuthType; docsUrl?: string; domain?: string };

const OAUTH_SCHEMES = ["OAUTH1", "OAUTH2"];
/** True when the only ways in are OAuth and Composio holds no managed app:
 *  the user must supply their own developer app's client id/secret
 *  (542 of 2259 toolkits; empty-credential custom configs fail live with
 *  400 code 301 "Missing required field Client id"). */
export function isOAuthOnly(schemes: string[], managed: string[] | null): boolean {
  const upper = schemes.map((s) => s.toUpperCase());
  return upper.length > 0 && upper.every((s) => OAUTH_SCHEMES.includes(s)) && !(managed && managed.length > 0);
}
/** Official website domain from Composio catalogue metadata (meta.app_url,
 *  e.g. github -> https://github.com). This is the ONLY trustworthy source
 *  for favicon fetching: guessing a domain from the app name gives wrong
 *  icons, and without it most of the 2,259 apps had no favicon at all
 *  (owner Dec 12 03:38). Docs/auth URLs are never used — they point at
 *  developer portals, not the product site. */
export function domainOf(t: any): string | undefined {
  const meta = t?.meta || {};
  for (const candidate of [meta.app_url, meta.appUrl, meta.website_url, meta.website, meta.homepage, t?.app_url, t?.appUrl]) {
    if (typeof candidate !== "string") continue;
    try {
      const host = new URL(candidate).hostname.toLowerCase().replace(/^www\./, "");
      if (host.includes(".") && host !== "composio.dev" && !host.endsWith(".composio.dev")) return host;
    } catch { /* not a URL */ }
  }
  return undefined;
}
function docsUrlOf(t: any): string | undefined {
  const meta = t?.meta || {};
  for (const candidate of [meta.docs_url, meta.documentation_url, meta.docs, t?.docs_url, t?.documentation_url]) {
    if (typeof candidate === "string" && candidate.startsWith("https://")) return candidate;
  }
  return undefined;
}

function mapToolkit(t: any): ToolkitInfo | null {
  const slug = String(t?.slug || "").trim().toLowerCase();
  if (!slug) return null;
  const meta = t.meta || {};
  const schemes: string[] = Array.isArray(t.auth_schemes) ? t.auth_schemes.map(String) : [];
  const managed: string[] | null = Array.isArray(t.composio_managed_auth_schemes) ? t.composio_managed_auth_schemes.map(String) : null;
  // Every toolkit is connectable: managed-auth ones via Composio-hosted
  // OAuth, no-auth ones directly, own-key ones via a custom auth config
  // whose hosted page lets the user enter their own key, and OAuth-only
  // ones via a per-user auth config built from the user's own developer
  // app credentials (verified live Dec 11, 2026: 158 managed / 39 no-auth /
  // 1520 own-key / 542 OAuth-only of 2259). Only a toolkit reporting no
  // schemes at all stays unavailable.
  const authType: ToolkitAuthType = t.no_auth === true ? "no_auth" : managed && managed.length > 0 ? "managed" : isOAuthOnly(schemes, managed) ? "oauth_app" : "own_credentials";
  const available = authType === "managed" || authType === "no_auth" || schemes.length > 0 || (t.auth_schemes === undefined && t.composio_managed_auth_schemes === undefined);
  return {
    slug,
    name: String(t.name || slug),
    // Slim wire payload (2,259 rows): short description, max 3 categories,
    // and the standard Composio logo URL is omitted — the client rebuilds
    // it from the slug. Full payload measured ~844KB before this.
    description: String(meta.description || t.description || "").slice(0, 110),
    logo: typeof meta.logo === "string" && meta.logo.startsWith("https://") && meta.logo !== `https://logos.composio.dev/api/${slug}` ? meta.logo : undefined,
    categories: (Array.isArray(meta.categories) ? meta.categories : []).map((c: any) => String(c?.name || c || "")).filter(Boolean).slice(0, 3),
    available,
    authType,
    docsUrl: docsUrlOf(t),
    domain: domainOf(t),
  };
}

let toolkitCache: { at: number; items: ToolkitInfo[] } | null = null;
const TOOLKIT_CACHE_MS = 6 * 60 * 60 * 1000;

/** The full Composio toolkit catalog (1000+), paginated and cached in memory. */
export async function listToolkits(now = Date.now()): Promise<ToolkitInfo[]> {
  if (toolkitCache && now - toolkitCache.at < TOOLKIT_CACHE_MS) return toolkitCache.items;
  const bySlug = new Map<string, ToolkitInfo>();
  let cursor = "";
  for (let page = 0; page < 30; page++) {
    const result = await composio(`/toolkits?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    for (const raw of result.items || []) {
      const item = mapToolkit(raw);
      if (item && !bySlug.has(item.slug)) bySlug.set(item.slug, item);
    }
    cursor = String(result.next_cursor || "");
    if (!cursor) break;
  }
  const items = [...bySlug.values()].sort((a, b) => a.name.localeCompare(b.name));
  if (items.length) toolkitCache = { at: now, items };
  return items;
}

export type ConnectedAccount = { id: string; app: string; label: string; status: string };
export async function accounts(userId: string): Promise<ConnectedAccount[]> {
  const result = await composio(`/connected_accounts?user_ids=${encodeURIComponent(userId)}&limit=100`);
  // Strict owner match: an account is only ever shown/used when Composio
  // says it belongs to this exact user (no inferred/fake connections).
  return (result.items || [])
    .filter((a: any) => (a.user_id || a.userId || a.entity_id) === userId)
    .map((a: any) => ({
      id: String(a.id),
      app: toolkitSlug(String(a.toolkit?.slug || a.toolkit_slug || a.appName || "")),
      label: String(a.data?.email || a.data?.name || a.alias || a.name || a.id),
      status: String(a.status || "").toUpperCase(),
    }))
    .filter((a: ConnectedAccount) => a.id && a.app);
}
export async function ownedAccount(userId: string, accountId: string) {
  const account = (await accounts(userId)).find((a) => a.id === accountId);
  if (!account) throw new Error("Account not found");
  return account;
}
const KEY_ERROR = /not configured|valid project API key/;
function schemeNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((s: any) => String(typeof s === "string" ? s : s?.name || s?.type || s?.auth_scheme || "")).filter(Boolean);
}
export type OAuthAppField = { name: string; label: string; secret?: boolean };
export type NeedsOAuthApp = { slug: string; scheme: string; fields: OAuthAppField[]; docsUrl?: string };
export type ConnectResult = { url: string } | { needsOAuthApp: NeedsOAuthApp };
/** Where the per-user OAuth auth-config id mapping lives (config id + slug
 *  only, never the secret). Implemented over server-written app_metadata in
 *  integrations.functions.ts; injectable for tests. */
export type OAuthConfigStore = {
  get: (slug: string) => Promise<string | null>;
  set: (slug: string, configId: string) => Promise<void>;
};

type ToolkitDetail = { schemes: string[]; managedSchemes: string[] | null; fields: OAuthAppField[]; docsUrl?: string };
const DEFAULT_OAUTH_FIELDS: OAuthAppField[] = [
  { name: "client_id", label: "Client ID" },
  { name: "client_secret", label: "Client Secret", secret: true },
];
function oauthFieldsOf(t: any): OAuthAppField[] {
  const raw = t?.auth_config_fields || t?.credential_fields || t?.fields;
  if (Array.isArray(raw)) {
    const fields = raw
      .map((f: any) => {
        const name = String(typeof f === "string" ? f : f?.name || f?.key || "").trim();
        if (!name) return null;
        return { name, label: String(f?.label || f?.display_name || name), secret: /secret|password|token/i.test(name) || undefined } as OAuthAppField;
      })
      .filter(Boolean) as OAuthAppField[];
    if (fields.length) return fields;
  }
  return DEFAULT_OAUTH_FIELDS;
}
async function toolkitDetail(slug: string): Promise<ToolkitDetail> {
  const detail = await composio(`/toolkits/${encodeURIComponent(slug)}`);
  const t = detail?.toolkit || detail || {};
  return {
    schemes: schemeNames(t.auth_schemes),
    managedSchemes: Array.isArray(t.composio_managed_auth_schemes) ? schemeNames(t.composio_managed_auth_schemes) : null,
    fields: oauthFieldsOf(t),
    docsUrl: docsUrlOf(t),
  };
}
async function tryCreateConfig(slug: string, auth_config: Record<string, unknown>) {
  const created = await composio("/auth_configs", "POST", { toolkit: { slug }, auth_config });
  return created.auth_config?.id ? created.auth_config : null;
}
/** Create a shared auth config for a toolkit with no reusable one. Managed
 *  auth first; bring-your-own-key toolkits reject it, so fall back to a
 *  custom auth config — its hosted connect page lets the user enter their
 *  own API key. OAuth-only toolkits never reach here (per-user flow). */
async function createAuthConfig(slug: string, detail: ToolkitDetail | null) {
  const schemes = detail?.schemes || [];
  const managedSchemes = detail?.managedSchemes ?? null;
  // Skip the doomed managed attempt when the toolkit reports no managed schemes.
  if (!managedSchemes || managedSchemes.length > 0) {
    try {
      const config = await tryCreateConfig(slug, { type: "use_composio_managed_auth", credentials: {}, restrict_to_following_tools: [] });
      if (config) return config;
    } catch (error) {
      if (error instanceof Error && KEY_ERROR.test(error.message)) throw error;
    }
  }
  const scheme = ["API_KEY", "BEARER_TOKEN"].find((s) => schemes.includes(s)) || schemes.find((s) => !OAUTH_SCHEMES.includes(s.toUpperCase()));
  if (scheme) {
    try {
      const config = await tryCreateConfig(slug, { type: "use_custom_auth", authScheme: scheme, credentials: {}, restrict_to_following_tools: [] });
      if (config) return config;
    } catch (error) {
      if (error instanceof Error && KEY_ERROR.test(error.message)) throw error;
    }
  }
  return null;
}
async function linkAccount(userId: string, slug: string, configId: string, callback: string): Promise<string> {
  const result = await composio("/connected_accounts/link", "POST", { auth_config_id: configId, user_id: userId, alias: `${slug}-${crypto.randomUUID().slice(0, 8)}`, callback_url: callback });
  const url = result.link || result.redirect_url;
  if (typeof url !== "string" || !url.startsWith("https://")) throw new Error("Authorization link unavailable");
  return url;
}
async function userHash(userId: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(userId));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 12);
}
export async function connectAccount(userId: string, app: string, callback: string, store?: OAuthConfigStore): Promise<ConnectResult> {
  const slug = toolkitSlug(z.string().min(1).max(100).parse(app));
  let detail: ToolkitDetail | null = null;
  try {
    detail = await toolkitDetail(slug);
  } catch (error) {
    if (error instanceof Error && KEY_ERROR.test(error.message)) throw error;
    // Detail lookup only routes OAuth-only toolkits; shared flow still decides.
  }
  if (detail && isOAuthOnly(detail.schemes, detail.managedSchemes)) {
    // OAuth-only: never reuse another user's developer-app config. Reuse
    // only this user's own stored config; otherwise ask the UI to collect
    // their client id/secret.
    const ownConfigId = store ? await store.get(slug).catch(() => null) : null;
    if (ownConfigId) {
      try {
        return { url: await linkAccount(userId, slug, ownConfigId, callback) };
      } catch (error) {
        if (error instanceof Error && KEY_ERROR.test(error.message)) throw error;
        // Stored config may be gone/disabled: fall through to re-collect.
      }
    }
    const scheme = detail.schemes.map((s) => s.toUpperCase()).includes("OAUTH2") ? "OAUTH2" : detail.schemes[0].toUpperCase();
    return { needsOAuthApp: { slug, scheme, fields: detail.fields, docsUrl: detail.docsUrl } };
  }
  const configs = await composio(`/auth_configs?toolkit_slug=${encodeURIComponent(slug)}`);
  // Reuse an existing shared config of either type (managed or custom key),
  // but never a per-user OAuth config (named ceyo-u-<hash>-<slug>).
  let config = configs.items?.find((c: any) => c.toolkit?.slug === slug && c.status !== "DISABLED" && !String(c.name || "").startsWith("ceyo-u-"));
  if (!config) config = await createAuthConfig(slug, detail);
  if (!config?.id) throw new Error("This app can't be connected yet");
  return { url: await linkAccount(userId, slug, config.id, callback) };
}

// Friendly per-user throttle on OAuth-app submissions (each creates a config).
const oauthSubmits = new Map<string, number[]>();
function throttleOAuthSubmit(userId: string, now = Date.now()) {
  const recent = (oauthSubmits.get(userId) || []).filter((at) => now - at < 60_000);
  if (recent.length >= 5) throw new Error("Too many attempts. Wait a minute and try again.");
  recent.push(now);
  oauthSubmits.set(userId, recent);
}
/** Connect an OAuth-only toolkit with the user's own developer app. The
 *  client secret transits only to Composio over HTTPS: never logged, never
 *  stored in Ceyo's DB, never returned. Only the created config id + slug
 *  are kept (via store) so the same user reuses their config next time. */
export async function connectWithOAuthApp(
  userId: string,
  app: string,
  clientId: string,
  clientSecret: string,
  callback: string,
  store?: OAuthConfigStore,
): Promise<{ url: string }> {
  const slug = toolkitSlug(z.string().min(1).max(100).parse(app));
  const id = z.string().trim().min(1).max(500).parse(clientId);
  const secret = z.string().trim().min(1).max(1000).parse(clientSecret);
  throttleOAuthSubmit(userId);
  let scheme = "OAUTH2";
  try {
    const detail = await toolkitDetail(slug);
    const upper = detail.schemes.map((s) => s.toUpperCase());
    scheme = upper.includes("OAUTH2") ? "OAUTH2" : upper.find((s) => OAUTH_SCHEMES.includes(s)) || scheme;
  } catch (error) {
    if (error instanceof Error && KEY_ERROR.test(error.message)) throw error;
  }
  const name = `ceyo-u-${await userHash(userId)}-${slug}`;
  const base = { type: "use_custom_auth", authScheme: scheme, credentials: { client_id: id, client_secret: secret }, restrict_to_following_tools: [] };
  let config: any = null;
  try {
    config = await tryCreateConfig(slug, { ...base, name });
  } catch (error) {
    if (error instanceof Error && KEY_ERROR.test(error.message)) throw error;
    // Older API shapes may reject the name field; retry once without it.
    config = await tryCreateConfig(slug, base).catch((retryError) => {
      if (retryError instanceof Error && KEY_ERROR.test(retryError.message)) throw retryError;
      return null;
    });
  }
  if (!config?.id) throw new Error("Could not create the connection with those credentials. Check the Client ID and Client Secret and try again.");
  if (store) await store.set(slug, String(config.id)).catch(() => { /* reuse is best-effort */ });
  return { url: await linkAccount(userId, slug, String(config.id), callback) };
}
export async function findTools(app: string, search = "") {
  const result = await composio(`/tools?toolkit_slug=${toolkitSlug(app)}&search=${encodeURIComponent(search)}&limit=20`);
  return (result.items || []).map((t: any) => ({ slug: t.slug, name: t.name, description: t.description, input_parameters: t.input_parameters }));
}
export async function executeAction(userId: string, input: unknown) {
  const data = actionInput.parse(input);
  const account = await ownedAccount(userId, data.account_id);
  if (account.status !== "ACTIVE") throw new Error("Account is not active");
  const metadata = await composio(`/tools/${encodeURIComponent(data.tool_slug)}`);
  if (toolkitSlug(metadata.toolkit?.slug || "") !== account.app) throw new Error("Tool does not belong to this account's app");
  const result = await composio(`/tools/execute/${encodeURIComponent(data.tool_slug)}`, "POST", { connected_account_id: account.id, user_id: userId, arguments: data.arguments });
  if (result.successful === false) throw new Error(String(result.error || "Action failed"));
  return result;
}