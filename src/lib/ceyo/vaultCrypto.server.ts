/**
 * AES-256-GCM encryption for Vault secrets (hardened replacement for the
 * existing src/lib/ceyo/vaultCrypto.server.ts — drop-in, same exports).
 *
 * Key material (server env only, NEVER VITE_*, never in DB, never logged):
 *   CEYO_VAULT_KEY            base64-encoded 32 random bytes (current key)
 *   CEYO_VAULT_KEY_PREVIOUS   optional, same format; decrypt-only, for rotation
 * Generate with:  openssl rand -base64 32
 *
 * Formats:
 *   v1:<iv b64>:<tag b64>:<ciphertext b64>          (legacy, no AAD)
 *   v2:<iv b64>:<tag b64>:<ciphertext b64>          (AAD = caller context)
 * New encryptions are v2 when a context is supplied, else v1, so existing
 * callers (secureLogin.functions, vaultFill.server) keep working unchanged.
 * Pass context = `${userId}:${itemId}` (or `${userId}:${kind}:${title}`) so a
 * ciphertext copied to another user's row / another item fails authentication
 * instead of decrypting. Decrypt MUST be given the same context for v2.
 *
 * Fail-closed: missing/malformed key returns null; callers must refuse to
 * store rather than fall back to plaintext (secureLogin.functions already
 * does this). Plaintext is never logged and never returned to the client.
 */

function keyBytes(envName: string): Buffer | null {
  const raw = process.env[envName]?.trim();
  if (!raw) return null;
  try {
    const bytes = Buffer.from(raw, "base64");
    // Reject non-canonical base64 too: re-encoding must round-trip, so a
    // truncated/pasted-wrong value fails closed instead of silently
    // becoming a different 32-byte key.
    if (bytes.length !== 32 || bytes.toString("base64") !== raw.replace(/\s+/g, "")) return null;
    return bytes;
  } catch {
    return null;
  }
}

/** True when encryption is configured. Use for honest UI/readiness states. */
export function isVaultEncryptionConfigured(): boolean {
  return keyBytes("CEYO_VAULT_KEY") !== null;
}

export async function encryptVaultSecret(
  plaintext: string,
  context?: string,
): Promise<string | null> {
  const key = keyBytes("CEYO_VAULT_KEY");
  if (!key || !plaintext) return null;
  try {
    const { createCipheriv, randomBytes } = await import("node:crypto");
    const iv = randomBytes(12); // 96-bit IV, the GCM standard size
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    if (context) cipher.setAAD(Buffer.from(context, "utf8"));
    const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    return [
      context ? "v2" : "v1",
      iv.toString("base64"),
      cipher.getAuthTag().toString("base64"),
      enc.toString("base64"),
    ].join(":");
  } catch {
    return null;
  }
}

/**
 * Server-only decrypt (browser fill_vault / provider-key use). The result
 * must never be returned to the client, the model, chat, or logs.
 * Tries the current key, then CEYO_VAULT_KEY_PREVIOUS (rotation window).
 */
export async function decryptVaultSecret(
  ciphertext: string,
  context?: string,
): Promise<string | null> {
  const [v, iv, tag, enc] = String(ciphertext || "").split(":");
  if ((v !== "v1" && v !== "v2") || !iv || !tag || !enc) return null;
  if (v === "v2" && !context) return null; // AAD-bound: refuse unbound decrypt
  const { createDecipheriv } = await import("node:crypto");
  for (const envName of ["CEYO_VAULT_KEY", "CEYO_VAULT_KEY_PREVIOUS"] as const) {
    const key = keyBytes(envName);
    if (!key) continue;
    try {
      const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
      if (v === "v2") decipher.setAAD(Buffer.from(context as string, "utf8"));
      decipher.setAuthTag(Buffer.from(tag, "base64"));
      return Buffer.concat([
        decipher.update(Buffer.from(enc, "base64")),
        decipher.final(),
      ]).toString("utf8");
    } catch {
      // Wrong key / tampered / wrong context: try previous key, else null.
    }
  }
  return null;
}

/** Masked display value; the only secret-derived string a client may see. */
export function maskSecret(secret: string): string {
  const s = String(secret || "");
  return s.length >= 4 ? `••••${s.slice(-4)}` : "••••";
}
