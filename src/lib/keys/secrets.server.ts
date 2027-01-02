/** Server secrets live in Supabase `provider_api_keys` first (owner order
 *  2026-12-13: move all keys to Supabase, not Lovable). Env is only a
 *  bootstrap/fallback so existing deployments keep working until each row
 *  is inserted. Owner clarification 2026-12-18: publishing is on Lovable,
 *  but the database and keys live in Supabase, not Lovable — no Lovable
 *  secret (or Vercel env) is the primary store for any key below.
 *  Bootstrap exception: SUPABASE_URL / service-role key must stay in the
 *  Lovable/host env — they are how we reach the pool at all.
 *
 *  Provider naming: existing short provider where one exists
 *  (KEIKI_API_KEY -> "keiki", MEGSY_API_KEY -> "megsy"), otherwise the
 *  lowercase secret name (LOVABLE_API_KEY -> "lovable_api_key"). Both
 *  forms are checked, mapped name first. Values are cached briefly and
 *  every failure is fail-soft to env. Never log a value. */
import { createClient } from "@supabase/supabase-js";

export const SECRET_PROVIDER: Record<string, string> = {
  KEIKI_API_KEY: "keiki",
  KEIKI_WEBHOOK_SECRET: "keiki_webhook_secret",
  MEGSY_API_KEY: "megsy",
  TELEGRAM_BOT_TOKEN: "telegram",
  KASHIER_MERCHANT_ID: "kashier_merchant_id",
  // Dodo key is stored as provider "dodo" (owner Dec 29, 2026).
  DODO_PAYMENTS_API_KEY: "dodo",
  DODO_API_KEY: "dodo",
  DODO_PAYMENTS_WEBHOOK_KEY: "dodo_webhook_secret",
  DODO_WEBHOOK_SECRET: "dodo_webhook_secret",
  KASHIER_PAYMENT_API_KEY: "kashier_api_key",
  KASHIER_API_KEY: "kashier_api_key",
  LIVEKIT_URL: "livekit_url",
  LIVEKIT_API_KEY: "livekit_api_key",
  LIVEKIT_API_SECRET: "livekit_api_secret",
  CEYO_CLOUDFLARE_ACCOUNT_ID: "cloudflare_account_id",
  CLOUDFLARE_ACCOUNT_ID: "cloudflare_account_id",
  GITHUB_TOKEN: "github_token",
  GITHUB_API_KEY: "github_token",
  VOYAGE_API_KEY: "voyage",
  MONGODB_URI: "mongodb_uri",
  // Canonical pool providers (same names providerKey.server.ts reads):
  COMPOSIO_API_KEY: "composio",
  KEENABLE_API_KEY: "keenable",
  MURF_API_KEY: "murf",
  MURF_VOICE_ID: "murf_voice_id",
  FI_API_KEY: "futureagi",
  FI_SECRET_KEY: "futureagi_secret",
  FUTURE_AGI_ENABLED: "future_agi_enabled",
  LANGFUSE_PUBLIC_KEY: "langfuse_public",
  LANGFUSE_SECRET_KEY: "langfuse_secret",
  MIXPANEL_TOKEN: "mixpanel",
  CEYO_MASTER_API_KEY: "ceyo_master_api_key",
  HATCHET_CLIENT_TOKEN: "hatchet",
};

export function secretProviders(envName: string): string[] {
  const mapped = SECRET_PROVIDER[envName];
  const lower = envName.toLowerCase();
  return mapped && mapped !== lower ? [mapped, lower] : [lower];
}

const BOOTSTRAP = /^(CEYO_)?SUPABASE_|^VITE_SUPABASE_/;
export const isBootstrapSecret = (envName: string) => BOOTSTRAP.test(envName);

type CacheEntry = { at: number; value: string | null };
const cache = new Map<string, CacheEntry>();
const TTL_MS = 60_000;
const NEG_TTL_MS = 15_000;
export function invalidateSecretCache(envName?: string) {
  if (envName) cache.delete(envName); else cache.clear();
}

function adminDb() {
  const url = process.env.SUPABASE_URL || process.env.CEYO_SUPABASE_URL || process.env.VITE_SUPABASE_URL || "https://kcrssdgsefhpzoidlhhm.supabase.co";
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.CEYO_SERVICE_ROLE_KEY;
  return service ? createClient(url, service, { auth: { persistSession: false } }) : null;
}

/** Synchronous peek at the warmed cache (for sync sign/verify paths);
 *  async callers should warm it with poolSecret() first. Env fallback. */
export function cachedSecret(envName: string): string | null {
  return cache.get(envName)?.value ?? process.env[envName]?.trim() ?? null;
}

/** Pool-first secret read; env fallback. Returns null when neither exists. */
export async function poolSecret(envName: string): Promise<string | null> {
  const envValue = process.env[envName]?.trim() || null;
  if (isBootstrapSecret(envName)) return envValue;
  const hit = cache.get(envName);
  if (hit && Date.now() - hit.at < (hit.value ? TTL_MS : NEG_TTL_MS)) {
    return hit.value ?? envValue;
  }
  let value: string | null = null;
  try {
    const db = adminDb();
    if (db) {
      const providers = secretProviders(envName);
      const { data, error } = await db
        .from("provider_api_keys")
        .select("provider,api_key")
        .in("provider", providers)
        .eq("status", "active")
        .order("last_used_at", { ascending: true, nullsFirst: true })
        .limit(10);
      if (!error && data?.length) {
        for (const p of providers) {
          const row = data.find((r) => r.provider === p && typeof r.api_key === "string" && r.api_key.trim());
          if (row) { value = (row.api_key as string).trim(); break; }
        }
      }
    }
  } catch { /* fail-soft to env */ }
  cache.set(envName, { at: Date.now(), value });
  return value ?? envValue;
}
