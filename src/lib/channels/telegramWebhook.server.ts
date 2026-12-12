import { equalSecret, webhookSecret } from "./security";

/** Shared @Ceyoai webhook handler for /api/telegram/webhook (canonical,
 *  telegram.ceyo.si) and the legacy /api/public/channels/telegram path. */
export async function handleTelegramWebhook(request: Request) {
  const { telegramBotToken } = await import("./credentials.server");
  const token = await telegramBotToken().catch(() => null);
  if (!token) return new Response("Channel unavailable", { status: 503 });
  if (!equalSecret(request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "", await webhookSecret(token)))
    return new Response("Unauthorized", { status: 401 });
  const body = await request.text();
  if (body.length > 100000) return new Response("Update too large", { status: 413 });
  let update: unknown;
  try { update = JSON.parse(body); } catch { return new Response("Invalid update", { status: 400 }); }
  const { receiveTelegram } = await import("./telegram.server");
  return receiveTelegram(update, token, new URL(request.url).origin);
}
