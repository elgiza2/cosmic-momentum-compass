import { createFileRoute } from "@tanstack/react-router";

/** Canonical @Ceyoai webhook: https://telegram.ceyo.si/api/telegram/webhook */
export const Route = createFileRoute("/api/telegram/webhook")({ server: { handlers: {
  POST: async ({ request }) => {
    const { handleTelegramWebhook } = await import("@/lib/channels/telegramWebhook.server");
    return handleTelegramWebhook(request);
  },
} } });
