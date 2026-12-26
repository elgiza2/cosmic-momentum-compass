import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

/**
 * Encrypted Vault secret storage for the surfaces that today keep only a
 * label/last4 (PreviewShell `saveSecret`) or plaintext on-device
 * (CeyoSettings Vault_ login password in localStorage).
 *
 * Flow: browser -> this server function -> AES-256-GCM (CEYO_VAULT_KEY,
 * server env) -> vault_items.secret_ciphertext via service role.
 * The client only ever receives masked metadata (title/detail/••••last4).
 * Plaintext never returns to the client, model, chat, memory, or logs.
 * Decryption happens only server-side for fill_vault / key use
 * (vaultFill.server.ts), bound to the item via AAD context.
 *
 * Mirrors the proven secureLogin.functions.ts pattern (authenticate +
 * encrypt-or-refuse + supabaseAdmin upsert).
 */

const saveInput = z.object({
  kind: z.enum(["login", "api_key"]),
  /** login: site/host label. api_key: human name, e.g. "OpenAI". */
  title: z.string().trim().min(1).max(100),
  /** login: username/email. api_key: ignored (masked value is stored). */
  detail: z.string().trim().max(160).default(""),
  secret: z.string().min(1).max(2000),
});

export const saveVaultSecret = createServerFn({ method: "POST" })
  .inputValidator(saveInput)
  .handler(async ({ data }) => {
    const { authenticate } = await import("@/lib/ceyo/auth.server");
    const auth = await authenticate(getRequest());
    if (data.kind === "login" && !data.detail) {
      throw new Error("Enter the email or username.");
    }
    const { encryptVaultSecret, maskSecret } = await import("./vaultCrypto.server");
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");

    // Reuse the existing row for the same item so re-saving rotates the
    // secret in place instead of piling up duplicates. For api_key the
    // detail column holds only the masked value, so identity is the title.
    const detail = data.kind === "api_key" ? maskSecret(data.secret) : data.detail;
    const { data: existing } = await (db as any)
      .from("vault_items")
      .select("id")
      .eq("user_id", auth.userId)
      .eq("kind", data.kind)
      .eq("title", data.title)
      .eq("detail", detail)
      .maybeSingle();
    const id: string = existing?.id || crypto.randomUUID();

    // AAD binds the ciphertext to this user + item: copying the ciphertext
    // into another row makes GCM authentication fail on decrypt.
    const cipher = await encryptVaultSecret(data.secret, `${auth.userId}:${id}`);
    if (!cipher) {
      // Fail closed: never store plaintext or a label pretending to be a save.
      throw new Error(
        "Secure vault encryption is not configured yet, so nothing was saved. Try again later.",
      );
    }
    const row = {
      id,
      user_id: auth.userId,
      kind: data.kind,
      title: data.title,
      detail,
      secret_ciphertext: cipher,
      secret_last4: data.secret.slice(-4),
      secret_updated_at: new Date().toISOString(),
    };
    let { error } = await (db as any).from("vault_items").upsert(row);
    if (error && /secret_last4|secret_updated_at/.test(String(error.message || ""))) {
      // Dec 26 vault SQL not applied yet: secret_ciphertext already exists,
      // so store the encrypted secret without the new metadata columns
      // rather than refusing a real save. Masked display resumes post-SQL.
      const { secret_last4: _l4, secret_updated_at: _at, ...legacyRow } = row;
      ({ error } = await (db as any).from("vault_items").upsert(legacyRow));
    }
    if (error) throw new Error("Could not save to the secure vault. Nothing was saved; try again.");
    // Masked only — plaintext/ciphertext never leave the server.
    return { saved: true, id, kind: data.kind, title: data.title, masked: maskSecret(data.secret) };
  });

/** Masked list for Vault UI. Selects metadata columns only — never ciphertext. */
export const listVaultSecrets = createServerFn({ method: "GET" }).handler(async () => {
  const { authenticate } = await import("@/lib/ceyo/auth.server");
  const auth = await authenticate(getRequest());
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  let { data, error } = await (db as any)
    .from("vault_items")
    .select("id,kind,title,detail,holder,expiry,ai_usage,secret_last4,secret_updated_at,created_at")
    .eq("user_id", auth.userId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error && /secret_last4|secret_updated_at/.test(String(error.message || ""))) {
    // Pre-SQL column set: metadata still loads; masked/hasSecret unknown.
    ({ data, error } = await (db as any)
      .from("vault_items")
      .select("id,kind,title,detail,holder,expiry,ai_usage,created_at")
      .eq("user_id", auth.userId)
      .order("created_at", { ascending: false })
      .limit(100));
  }
  if (error) throw new Error("Could not load your vault.");
  return {
    items: (data || []).map((r: any) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      detail: r.detail,
      holder: r.holder,
      expiry: r.expiry,
      aiUsage: r.ai_usage,
      masked: r.secret_last4 ? `••••${r.secret_last4}` : null,
      hasSecret: Boolean(r.secret_updated_at),
    })),
  };
});

/** Delete one of the caller's own vault items (secret included). */
export const deleteVaultSecret = createServerFn({ method: "POST" })
  .inputValidator(z.object({ id: z.string().min(1).max(100) }))
  .handler(async ({ data }) => {
    const { authenticate } = await import("@/lib/ceyo/auth.server");
    const auth = await authenticate(getRequest());
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { error } = await (db as any)
      .from("vault_items")
      .delete()
      .eq("id", data.id)
      .eq("user_id", auth.userId);
    if (error) throw new Error("Could not delete that vault item.");
    return { deleted: true };
  });
