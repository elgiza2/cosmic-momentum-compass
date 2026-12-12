/** Telegram-only auto-registration: bot /start and Mini App initData create
 *  the Ceyo account automatically. Main site/app sign-up is untouched. */

export type TelegramUser = { id: number; first_name?: string; last_name?: string; username?: string; language_code?: string };

const enc = new TextEncoder();
async function hmac(key: BufferSource, data: string) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(data)));
}
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/** Verify Mini App initData per Telegram docs; returns the user or null. */
export async function verifyInitData(initData: string, botToken: string, maxAgeSeconds = 86400): Promise<TelegramUser | null> {
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    if (!hash) return null;
    params.delete("hash");
    const authDate = Number(params.get("auth_date") ?? 0);
    if (!authDate || Date.now() / 1000 - authDate > maxAgeSeconds) return null;
    const check = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join("\n");
    const secret = await hmac(enc.encode("WebAppData"), botToken);
    if (hex(await hmac(secret, check)) !== hash.toLowerCase()) return null;
    const user = JSON.parse(params.get("user") ?? "null");
    return user && typeof user.id === "number" && !user.is_bot ? user : null;
  } catch { return null; }
}

export const telegramEmail = (telegramId: number) => `tg${telegramId}@telegram.ceyo.si`;

type Db = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];

/** Idempotent: returns the linked identity, creating auth user + profile +
 *  primary bot + channel identity on first Telegram contact. */
export async function ensureTelegramAccount(db: Db, tg: TelegramUser) {
  const externalId = String(tg.id);
  const { data: existing } = await db.from("channel_identities").select("*").eq("platform", "telegram").eq("external_user_id", externalId).maybeSingle();
  if (existing) return { identity: existing, created: false };

  const email = telegramEmail(tg.id);
  const name = [tg.first_name, tg.last_name].filter(Boolean).join(" ") || tg.username || "صديقي";
  let userId: string | null = null;
  const created = await db.auth.admin.createUser({
    email, email_confirm: true,
    user_metadata: { telegram_id: tg.id, telegram_username: tg.username ?? null, display_name: name },
    app_metadata: { provider: "telegram", telegram_id: tg.id },
  });
  if (created.data?.user) userId = created.data.user.id;
  else {
    // Auth user may exist without an identity (partial earlier run): find by email.
    const { data: list } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
    userId = (list?.users as { id: string; email?: string }[] | undefined)?.find((u) => u.email === email)?.id ?? null;
  }
  if (!userId) throw new Error("Telegram account creation failed");

  const { data: bots } = await db.from("bots").select("id").eq("owner_id", userId).limit(1);
  let botId = bots?.[0]?.id as string | undefined;
  if (!botId) {
    const bot = await db.from("bots").insert({ owner_id: userId, name: "Ceyo", instructions: "", look: {} }).select("id").single();
    if (bot.error) throw new Error("Telegram bot creation failed");
    botId = bot.data.id;
  }
  await db.from("profiles").upsert({
    id: userId, display_name: name, username: tg.username ?? null,
    language: tg.language_code?.startsWith("ar") ? "ar" : "en",
    onboarding_completed: true, primary_bot_id: botId,
  }, { onConflict: "id" });
  const identity = await db.from("channel_identities")
    .insert({ platform: "telegram", external_user_id: externalId, user_id: userId, bot_id: botId })
    .select("*").single();
  if (identity.error) {
    const { data: raced } = await db.from("channel_identities").select("*").eq("platform", "telegram").eq("external_user_id", externalId).maybeSingle();
    if (raced) return { identity: raced, created: false };
    throw new Error("Telegram identity creation failed");
  }
  return { identity: identity.data, created: true };
}
