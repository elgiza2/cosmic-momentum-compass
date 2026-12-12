/** Server-only key pool for `provider_api_keys`. Spreads load across every
 *  usable key (random pick among the least-recently-used), and
 *  `markProviderKeyFailed` puts a rejected key on cooldown so the next call
 *  switches to another key automatically. Env vars are the last fallback. */
import { createClient } from "@supabase/supabase-js";

export type KeyProvider = "apify" | "cerebras" | "browserbase" | "browser_use" | "hyperbrowser" | "composio" | "anam" | "telnyx" | "kashier_merchant_id" | "kashier_api_key" | "e2b" | "pexels" | "pixabay" | "nimble" | "livekit";

const ENV: Record<KeyProvider, string> = {
  apify: "APIFY_API_KEY",
  cerebras: "CEREBRAS_API_KEY",
  browserbase: "BROWSERBASE_API_KEY",
  browser_use: "BROWSER_USE_API_KEY",
  hyperbrowser: "HYPERBROWSER_API_KEY",
  composio: "COMPOSIO_API_KEY",
  anam: "ANAM_API_KEY",
  telnyx: "TELNYX_API_KEY",
  kashier_merchant_id: "KASHIER_MERCHANT_ID",
  kashier_api_key: "KASHIER_API_KEY",
  e2b: "E2B_API_KEY",
  pexels: "PEXELS_API_KEY",
  pixabay: "PIXABAY_API_KEY",
  nimble: "NIMBLE_API_KEY",
  livekit: "LIVEKIT_POOL_JSON",
};

function adminDb() {
  const url = (process.env.SUPABASE_URL || process.env.CEYO_SUPABASE_URL) || process.env.VITE_SUPABASE_URL || "https://kcrssdgsefhpzoidlhhm.supabase.co";
  const service = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.CEYO_SERVICE_ROLE_KEY);
  return url && service ? createClient(url, service, { auth: { persistSession: false } }) : null;
}

// Hot-path cache: the pool was re-queried (and last_used_at rewritten and
// awaited) on every model step. Rows are cached 10s per provider and
// invalidated the moment a key fails; last_used_at is throttled + unawaited.
type PoolRow = { id: string; api_key: string; cooldown_until: string | null };
const poolCache = new Map<KeyProvider, { at: number; rows: PoolRow[] }>();
const lastUsedWritten = new Map<string, number>();
export function invalidateProviderKeyCache(provider?: KeyProvider) {
  if (provider) poolCache.delete(provider); else poolCache.clear();
}

/** Picks one usable key; `exclude` skips keys that already failed in this request. */
export async function getProviderKey(provider: KeyProvider, exclude: string[] = []): Promise<string | null> {
  return (await getProviderKeyChoice(provider, exclude))?.key ?? null;
}

/** The row id is a non-secret account binding; never persist key material in session rows. */
export async function getProviderKeyChoice(provider: KeyProvider, exclude: string[] = [], preferredIds: string[] = []): Promise<{ id: string; key: string } | null> {
  const db = adminDb();
  if (db) {
    const cached = poolCache.get(provider);
    let data: PoolRow[] | null = cached && Date.now() - cached.at < 10_000 ? cached.rows : null;
    if (!data) {
      const res = await db
        .from("provider_api_keys")
        .select("id,api_key,cooldown_until")
        .eq("provider", provider)
        .eq("status", "active")
        .order("last_used_at", { ascending: true, nullsFirst: true })
        // Wide window: filtering cooldown/excluded after a limit(10) hid every
        // ready key beyond the first ten least-recently-used rows.
        .limit(100);
      data = (res.data ?? []) as PoolRow[];
      if (!res.error) poolCache.set(provider, { at: Date.now(), rows: data });
    }
    const excluded = new Set(exclude.map((k) => k.trim()));
    const usable = (data ?? [])
      .map((r) => ({ ...r, api_key: typeof r.api_key === "string" ? r.api_key.trim() : r.api_key }))
      .filter(
        (r) => r.api_key && !excluded.has(r.api_key) && (!r.cooldown_until || new Date(r.cooldown_until).getTime() <= Date.now()),
      );
    const pool = usable.slice(0, 3);
    const row = usable.find((r) => preferredIds.includes(r.id)) ?? pool[Math.floor(Math.random() * pool.length)];
    if (row?.api_key) {
      if (Date.now() - (lastUsedWritten.get(row.id) ?? 0) > 60_000) {
        lastUsedWritten.set(row.id, Date.now());
        void Promise.resolve(db.from("provider_api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", row.id)).catch(() => {});
      }
      return { id: row.id, key: row.api_key };
    }
  }
  // Env vars may hold several keys, comma separated; never send "k1,k2" as
  // one. (livekit's env value is a JSON document, commas and all.)
  const envParts = provider === "livekit"
    ? [(process.env[ENV[provider]] || "").trim()].filter(Boolean)
    : (process.env[ENV[provider]] || "").split(",").map((k) => k.trim()).filter(Boolean);
  const env = envParts
    .find((k) => !exclude.map((e) => e.trim()).includes(k)) || null;
  return env ? { id: "env", key: env } : null;
}

export async function getProviderKeyById(provider: KeyProvider, id: string): Promise<string | null> {
  if (id === "env") return provider === "livekit"
    ? (process.env[ENV[provider]] || "").trim() || null
    : (process.env[ENV[provider]] || "").split(",").map((k) => k.trim()).filter(Boolean)[0] || null;
  const db = adminDb();
  if (!db) return null;
  const { data } = await db.from("provider_api_keys").select("api_key").eq("id", id).eq("provider", provider).eq("status", "active").maybeSingle();
  return typeof data?.api_key === "string" ? data.api_key.trim() || null : null;
}

/** 401/403 = key disabled after 3 strikes; 402/429/5xx = short cooldown. */
export async function markProviderKeyFailed(provider: KeyProvider, key: string, status: number, error = ""): Promise<void> {
  invalidateProviderKeyCache(provider);
  const db = adminDb();
  if (!db) return;
  const { data } = await db.from("provider_api_keys").select("id,failure_count").eq("provider", provider).eq("api_key", key).maybeSingle();
  if (!data) return;
  const failures = (data.failure_count ?? 0) + 1;
  const auth = status === 401 || status === 403;
  const minutes = status === 402 ? 60 : auth ? 30 : 2;
  await db.from("provider_api_keys").update({
    failure_count: failures,
    // Provider error text can echo the credential back; never persist it.
    last_error: `${status} ${key ? error.split(key).join("[redacted]") : error}`.slice(0, 300),
    cooldown_until: new Date(Date.now() + minutes * 60_000).toISOString(),
    ...(auth && failures >= 3 ? { status: "disabled" } : {}),
  }).eq("id", data.id);
}

export async function markProviderKeyOk(provider: KeyProvider, key: string): Promise<void> {
  const db = adminDb();
  if (!db) return;
  await db.from("provider_api_keys").update({ failure_count: 0, last_error: null }).eq("provider", provider).eq("api_key", key).gt("failure_count", 0);
}

/** True for statuses where another key may succeed. */
export const isKeyFailure = (status: number) => [401, 402, 403, 429].includes(status) || status >= 500;
