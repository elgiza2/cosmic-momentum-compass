/**
 * provider_api_keys plaintext -> AES-256-GCM migration helpers (server-only).
 *
 * Today provider_api_keys.api_key is PLAINTEXT and read directly by many
 * server modules (providerKey.server, cerebrasKey, secrets.server,
 * gateway.server, telegram-keys route, ...). service_keys is already
 * encrypted for edge functions under a different secret (KEY_VAULT_SECRET,
 * SHA-256-derived); this file encrypts the Node-side pool under
 * CEYO_VAULT_KEY with the same v2 envelope as user Vault secrets.
 *
 * Migration phases (see README):
 *  1. Apply 01_vault_encrypted_secrets.sql (adds api_key_ciphertext/last4).
 *  2. Readers dual-read via resolveProviderKey() below.
 *  3. backfillProviderKeyCiphertexts() encrypts every plaintext row.
 *  4. Verify counts (02_verify.sql), watch a full rotation cycle.
 *  5. Later migration: null then drop api_key; remove plaintext fallback.
 * Never log key values; functions return counts/ids only.
 */
import { decryptVaultSecret, encryptVaultSecret } from "@/lib/ceyo/vaultCrypto.server";

export type ProviderKeyRow = {
  id: string;
  provider: string;
  api_key?: string | null;
  api_key_ciphertext?: string | null;
};

const aad = (row: ProviderKeyRow) => `provider:${row.provider}:${row.id}`;

/**
 * Dual-read: prefer ciphertext, fall back to legacy plaintext only while
 * migration is in flight. Returns null (fail-soft, like existing pools)
 * when neither yields a key. Callers must not log the return value.
 */
export async function resolveProviderKey(row: ProviderKeyRow): Promise<string | null> {
  if (row.api_key_ciphertext) {
    const plain = await decryptVaultSecret(row.api_key_ciphertext, aad(row));
    if (plain) return plain;
    // Ciphertext present but undecryptable (wrong key/tamper): do NOT fall
    // back to plaintext silently — that would mask a key-config incident.
    // Return null so rotation moves to the next key and the failure is seen.
    return null;
  }
  return row.api_key?.trim() ? row.api_key : null;
}

/** Encrypt one row's plaintext for storage. Null = encryption unconfigured. */
export async function encryptProviderKey(
  row: ProviderKeyRow,
): Promise<{ api_key_ciphertext: string; api_key_last4: string } | null> {
  const plain = row.api_key?.trim();
  if (!plain) return null;
  const cipher = await encryptVaultSecret(plain, aad(row));
  if (!cipher) return null;
  return { api_key_ciphertext: cipher, api_key_last4: plain.slice(-4) };
}

/**
 * Backfill every provider_api_keys row that has plaintext but no ciphertext.
 * Dry-run by default: reports how many rows WOULD change, writes nothing.
 * Run from a one-off server script / admin route with service role; never
 * expose as a public endpoint. Plaintext column is left untouched here —
 * dropping it is phase 5, after dual-read is live everywhere.
 */
export async function backfillProviderKeyCiphertexts(
  opts: { dryRun?: boolean } = {},
): Promise<{ scanned: number; encrypted: number; skipped: number; dryRun: boolean }> {
  const dryRun = opts.dryRun !== false;
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const { data, error } = await (db as any)
    .from("provider_api_keys")
    .select("id,provider,api_key,api_key_ciphertext")
    .is("api_key_ciphertext", null)
    .not("api_key", "is", null)
    .limit(1000);
  if (error) throw new Error("provider key backfill scan failed");
  const rows = (data || []) as ProviderKeyRow[];
  let encrypted = 0;
  let skipped = 0;
  for (const row of rows) {
    const enc = await encryptProviderKey(row);
    if (!enc) {
      skipped += 1; // unconfigured key or empty value: fail closed, no write
      continue;
    }
    if (!dryRun) {
      const { error: updateError } = await (db as any)
        .from("provider_api_keys")
        .update(enc)
        .eq("id", row.id)
        .is("api_key_ciphertext", null);
      if (updateError) {
        skipped += 1;
        continue;
      }
    }
    encrypted += 1;
  }
  return { scanned: rows.length, encrypted, skipped, dryRun };
}
