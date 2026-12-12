import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

/**
 * Private morning-record audio. The WAV lives in the agent-artifacts
 * bucket under the owner's prefix; this route streams it only to the
 * signed-in owner of the message that references it. No public or
 * signed URL is ever handed out.
 */
export const Route = createFileRoute("/api/morning-record-audio")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { authenticate } = await import("@/lib/ceyo/auth.server");
        const auth = await authenticate(request).catch(() => null);
        if (!auth) return Response.json({ error: "Please sign in" }, { status: 401, headers: { "Cache-Control": "no-store" } });
        const parsed = z.object({ messageId: z.string().uuid() })
          .safeParse(await request.json().catch(() => null));
        if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400, headers: { "Cache-Control": "no-store" } });

        const { data: message } = await auth.db.from("messages")
          .select("id,user_id,metadata")
          .eq("id", parsed.data.messageId).eq("user_id", auth.userId).maybeSingle();
        const meta = (message?.metadata ?? {}) as Record<string, unknown>;
        const mr = (meta.morningRecord ?? {}) as Record<string, unknown>;
        const audioPath = typeof mr.audioPath === "string" ? mr.audioPath : "";
        // Owner prefix check: a tampered metadata path can never read
        // another user's recording.
        if (!message || !audioPath.startsWith(`${auth.userId}/morning/`)) {
          return Response.json({ error: "Not found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
        }
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: blob, error } = await supabaseAdmin.storage.from("agent-artifacts").download(audioPath);
        if (error || !blob) {
          return Response.json({ error: "Audio unavailable" }, { status: 404, headers: { "Cache-Control": "no-store" } });
        }
        return new Response(blob, {
          headers: {
            "Content-Type": "audio/wav",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
          },
        });
      },
    },
  },
});
