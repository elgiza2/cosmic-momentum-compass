/**
 * Server-only LiveKit Cloud credentials.
 *
 * Env only — the `provider_api_keys` pool stores one key string per provider,
 * but LiveKit needs a key+secret pair, and adding pool columns needs a DB
 * migration (Lovable-owned). The browser never sees these values; it only ever
 * receives a short-lived access token minted by `token.server.ts`.
 */
export type LivekitCredentials = { url: string; apiKey: string; apiSecret: string };

export const LIVEKIT_NOT_CONFIGURED = "LiveKit voice is not connected";

function readEnv(env: NodeJS.ProcessEnv): LivekitCredentials | null {
  const url = (env.LIVEKIT_URL || "").trim();
  const apiKey = (env.LIVEKIT_API_KEY || "").trim();
  const apiSecret = (env.LIVEKIT_API_SECRET || "").trim();
  if (!url || !apiKey || !apiSecret) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "wss:" && parsed.protocol !== "https:") return null;
  } catch {
    return null;
  }
  return { url, apiKey, apiSecret };
}

/** Returns the credentials, or null when any of the three env vars is missing/invalid. */
export function getLivekitCredentials(env: NodeJS.ProcessEnv = process.env): LivekitCredentials | null {
  return readEnv(env);
}

/** Returns the credentials, or throws a user-facing error when they are missing. */
export function requireLivekitCredentials(env: NodeJS.ProcessEnv = process.env): LivekitCredentials {
  const creds = readEnv(env);
  if (!creds) throw new Error(LIVEKIT_NOT_CONFIGURED);
  return creds;
}

/** Parse a pool-stored LiveKit credential bundle: JSON {url,apiKey,apiSecret}. */
export function parseLivekitPoolValue(raw: string | null | undefined): LivekitCredentials | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    const url = String(v.url || "").trim();
    const apiKey = String(v.apiKey || v.api_key || "").trim();
    const apiSecret = String(v.apiSecret || v.api_secret || "").trim();
    if (!url || !apiKey || !apiSecret) return null;
    const parsed = new URL(url);
    if (parsed.protocol !== "wss:" && parsed.protocol !== "https:") return null;
    return { url, apiKey, apiSecret };
  } catch { return null; }
}

let poolCache: { at: number; creds: LivekitCredentials | null } | null = null;

/**
 * Env first; otherwise the provider_api_keys pool (provider "livekit", JSON
 * bundle). Lovable secrets do not transfer between projects, but the pool
 * lives in Supabase and survives re-publishing from a new project.
 */
export async function getLivekitCredentialsAsync(env: NodeJS.ProcessEnv = process.env): Promise<LivekitCredentials | null> {
  const fromEnv = readEnv(env);
  if (fromEnv) return fromEnv;
  if (poolCache && Date.now() - poolCache.at < 60_000) return poolCache.creds;
  let creds: LivekitCredentials | null = null;
  try {
    const { getProviderKey } = await import("@/lib/keys/providerKey.server");
    creds = parseLivekitPoolValue(await getProviderKey("livekit"));
  } catch { creds = null; }
  poolCache = { at: Date.now(), creds };
  return creds;
}

export async function requireLivekitCredentialsAsync(env: NodeJS.ProcessEnv = process.env): Promise<LivekitCredentials> {
  const creds = await getLivekitCredentialsAsync(env);
  if (!creds) throw new Error(LIVEKIT_NOT_CONFIGURED);
  return creds;
}
