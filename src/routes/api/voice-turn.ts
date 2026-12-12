import { createFileRoute } from "@tanstack/react-router";

/**
 * Signed voice-turn endpoint: the LiveKit worker posts each spoken turn
 * here (HMAC, see src/lib/livekit/voiceTurn.server.ts). Not a browser API —
 * unsigned or forged-identity requests are rejected.
 */
export const Route = createFileRoute("/api/voice-turn")({ server: { handlers: {
  POST: async ({ request }) => {
    const { handleVoiceTurn } = await import("@/lib/livekit/voiceTurn.server");
    return handleVoiceTurn(request);
  },
} } });
