/** Server-only key pool for `provider_api_keys`. Spreads load across every
 *  usable key (health-ordered: healthy first, then half-open probes,
 *  least-recently-used inside each bucket), and `markProviderKeyFailed`
 *  opens a per-key circuit breaker (cooldown in the pool columns) so the
 *  next call switches to another key automatically. Env vars are the
 *  fallback; a cooling pool key is probed only when nothing ready exists. */
import { createClient } from "@supabase/supabase-js";
import { compareCandidateHealth, cooldownMsForStatus, healthBucket } from "../ceyo/providerFailover";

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
type PoolRow = { id: string; api_key: string; cooldown_until: string | null; failure_count?: number | null; last_used_at?: string | null };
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
        .select("id,api_key,cooldown_until,failure_count,last_used_at")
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
    const now = Date.now();
    // Health order: healthy keys first, half-open probes (cooldown expired
    // after failures) next, cooling keys last (soonest expiry first);
    // fewer failures then least-recently-used inside each bucket.
    const candidates = (data ?? [])
      .map((r) => ({ ...r, api_key: typeof r.api_key === "string" ? r.api_key.trim() : r.api_key }))
      .filter((r) => r.api_key && !excluded.has(r.api_key))
      .sort((a, b) => compareCandidateHealth(a, b, now));
    const usable = candidates.filter((r) => healthBucket(r, now) < 2);
    // Spread load randomly among the three healthiest ready keys.
    const pool = usable.slice(0, 3);
    const row = usable.find((r) => preferredIds.includes(r.id)) ?? pool[Math.floor(Math.random() * pool.length)];
    // Nothing ready: fall through to the env fallback below; if that is
    // empty too, the soonest-expiring cooling key is probed (half-open)
    // instead of the call dying while a key exists.
    if (!row?.api_key) {
      const envReady = envKeyChoice(provider, exclude);
      if (envReady) return envReady;
      const probe = candidates.find((r) => healthBucket(r, now) === 2);
      if (probe?.api_key) return { id: probe.id, key: probe.api_key };
      return null;
    }
    if (row?.api_key) {
      if (Date.now() - (lastUsedWritten.get(row.id) ?? 0) > 60_000) {
        lastUsedWritten.set(row.id, Date.now());
        void Promise.resolve(db.from("provider_api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", row.id)).catch(() => {});
      }
      return { id: row.id, key: row.api_key };
    }
  }
  return envKeyChoice(provider, exclude);
}

function envKeyChoice(provider: KeyProvider, exclude: string[] = []): { id: string; key: string } | null {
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

/** Circuit breaker: 401/403/402 long cooldown (auth/billing cannot heal by
 *  retrying; auth also disables after 3 strikes), 429 medium, 5xx/network
 *  short — all escalating per consecutive failure with jitter. */
export async function markProviderKeyFailed(provider: KeyProvider, key: string, status: number, error = ""): Promise<void> {
  invalidateProviderKeyCache(provider);
  const db = adminDb();
  if (!db) return;
  const { data } = await db.from("provider_api_keys").select("id,failure_count").eq("provider", provider).eq("api_key", key).maybeSingle();
  if (!data) return;
  const failures = (data.failure_count ?? 0) + 1;
  const auth = status === 401 || status === 403;
  const cooldownMs = cooldownMsForStatus(status, failures);
  try {
    await db.from("provider_api_keys").update({
      failure_count: failures,
      // Provider error text can echo the credential back; never persist it.
      last_error: `${status} ${key ? error.split(key).join("[redacted]") : error}`.slice(0, 300),
      cooldown_until: new Date(Date.now() + cooldownMs).toISOString(),
      ...(auth && failures >= 3 ? { status: "disabled" } : {}),
    }).eq("id", data.id);
  } catch { /* fail-soft: bookkeeping never breaks the caller */ }
}

export async function markProviderKeyOk(provider: KeyProvider, key: string): Promise<void> {
  const db = adminDb();
  if (!db) return;
  try {
    await db.from("provider_api_keys").update({ failure_count: 0, last_error: null, cooldown_until: null }).eq("provider", provider).eq("api_key", key).gt("failure_count", 0);
  } catch { /* fail-soft */ }
}

/** True for statuses where another key may succeed. */
export const isKeyFailure = (status: number) => [0, 401, 402, 403, 408, 429].includes(status) || status >= 500;
