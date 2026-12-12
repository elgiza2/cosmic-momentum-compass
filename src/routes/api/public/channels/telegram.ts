import { createFileRoute } from "@tanstack/react-router";

/** Legacy alias of /api/telegram/webhook. */
export const Route = createFileRoute("/api/public/channels/telegram")({ server: { handlers: {
  POST: async ({ request }) => {
    const { handleTelegramWebhook } = await import("@/lib/channels/telegramWebhook.server");
    return handleTelegramWebhook(request);
  },
} } });
