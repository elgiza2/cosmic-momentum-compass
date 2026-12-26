import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const noStore = { "Cache-Control": "no-store" };

/**
 * Phase 6 bot profile: safe approvals projection + automatic-memory toggle.
 * POST { botId } -> { approvals, autoExtract }
 * POST { botId, action: "autoExtract", enabled } -> { autoExtract }
 * Approval payloads (agent_action_requests.arguments/result) are read here
 * and projected server-side; they never reach the browser.
 */
export const Route = createFileRoute("/api/bot-profile")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { authenticate } = await import("@/lib/ceyo/auth.server");
        const auth = await authenticate(request).catch(() => null);
        if (!auth) return Response.json({ error: "Please sign in" }, { status: 401, headers: noStore });
        const parsed = z.object({
          botId: z.string().uuid(),
          action: z.enum(["autoExtract", "morningRecord", "morningTest"]).optional(),
          enabled: z.boolean().optional(),
          morning: z.object({
            enabled: z.boolean(),
            localTime: z.string().max(5),
            timeZone: z.string().max(64),
            sources: z.object({
              calendar: z.boolean(), tasks: z.boolean(), email: z.boolean(),
              news: z.boolean(), weather: z.boolean(),
            }),
            city: z.string().max(80).optional(),
            newsQuery: z.string().max(80).optional(),
            language: z.string().max(12).optional(),
          }).optional(),
        }).safeParse(await request.json().catch(() => null));
        if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400, headers: noStore });
        const { botId } = parsed.data;
        // Ownership first: another user's bot is indistinguishable from missing.
        const { data: bot } = await auth.db.from("bots").select("id,name,look").eq("id", botId).eq("owner_id", auth.userId).maybeSingle();
        if (!bot) return Response.json({ error: "Not found" }, { status: 404, headers: noStore });

        if (parsed.data.action === "autoExtract") {
          if (typeof parsed.data.enabled !== "boolean") {
            return Response.json({ error: "Invalid request" }, { status: 400, headers: noStore });
          }
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: me } = await supabaseAdmin.auth.admin.getUserById(auth.userId).catch(() => ({ data: { user: null } }));
          // A failed read must not overwrite app_metadata (wallet/permissions).
          if (!me?.user) return Response.json({ error: "Could not save" }, { status: 500, headers: noStore });
          const { error } = await supabaseAdmin.auth.admin.updateUserById(auth.userId, {
            app_metadata: { ...(me.user.app_metadata || {}), memory_auto_extract: parsed.data.enabled },
          });
          if (error) return Response.json({ error: "Could not save" }, { status: 500, headers: noStore });
          return Response.json({ autoExtract: parsed.data.enabled }, { headers: noStore });
        }

        if (parsed.data.action === "morningRecord" || parsed.data.action === "morningTest") {
          const { normalizeMorningSettings, morningSettingsFromLook, morningLastDeliveryFromLook } =
            await import("@/lib/ceyo/morningRecord");
          const look = ((bot as { look?: unknown }).look ?? {}) as Record<string, unknown>;
          if (parsed.data.action === "morningRecord") {
            const settings = normalizeMorningSettings(parsed.data.morning);
            if (!settings) return Response.json({ error: "Invalid request" }, { status: 400, headers: noStore });
            // Explicit opt-in only: this save is the one place the record
            // can be enabled, and disabling here stops the next morning.
            const previous = (look.morningRecord ?? {}) as Record<string, unknown>;
            const nextLook = {
              ...look,
              morningRecord: {
                ...settings, updatedAt: new Date().toISOString(),
                ...(previous.lastDelivery ? { lastDelivery: previous.lastDelivery } : {}),
              },
            };
            const { error: saveError } = await auth.db.from("bots")
              .update({ look: nextLook } as never).eq("id", botId).eq("owner_id", auth.userId);
            if (saveError) return Response.json({ error: "Could not save" }, { status: 500, headers: noStore });
            return Response.json({ morning: { settings, lastDelivery: morningLastDeliveryFromLook(nextLook) } }, { headers: noStore });
          }
          // morningTest: one explicit test record for today (own idempotency
          // key; never blocks or duplicates the scheduled one).
          if (!morningSettingsFromLook(look)) {
            return Response.json({ error: "Save the morning record settings first" }, { status: 400, headers: noStore });
          }
          const { sendMorningTest } = await import("@/lib/ceyo/morningRecord.server");
          const outcome = await sendMorningTest({
            id: botId, owner_id: auth.userId,
            name: String((bot as { name?: unknown }).name || "Ceyo"), look,
          });
          return Response.json({ morningTest: outcome }, { headers: noStore });
        }

        const [{ data: conversations }, { data: requests, error }] = await Promise.all([
          auth.db.from("conversations").select("id").eq("bot_id", botId).eq("user_id", auth.userId).limit(300),
          auth.db.from("agent_action_requests")
            .select("id,tool_slug,status,conversation_id,arguments,created_at,updated_at")
            .eq("user_id", auth.userId)
            .order("created_at", { ascending: false })
            .limit(120),
        ]);
        if (error) return Response.json({ error: "Approvals unavailable" }, { status: 500, headers: noStore });
        const { projectApprovals } = await import("@/lib/ceyo/botProfile.server");
        const approvals = projectApprovals(
          (requests ?? []) as Record<string, unknown>[],
          botId,
          new Set((conversations ?? []).map((c: { id: string }) => c.id)),
        );
        // Live browser session: agent_browser_contexts is service-only.
        // Ownership was verified above, so the owner may see their own
        // session's live-view URL (the same URL chat computer cards show
        // them); connect/lease credentials never leave the server.
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: session } = await supabaseAdmin.from("agent_browser_contexts")
          .select("bot_id,session_id,session_live_url,session_expires_at,lease_until,updated_at")
          .eq("bot_id", botId).eq("user_id", auth.userId).maybeSingle()
          .then((r) => r, () => ({ data: null }));
        const { browserFromSession } = await import("@/pages/agent/hub/botProfileData");
        const browserSession = browserFromSession(
          session ? { ...session, session_id: session.session_id ? "live" : null } : null,
          botId,
        );
        const computerLive = browserSession.length > 0;
        const computer = {
          live: computerLive,
          // Only while the session is actually live, https only.
          liveUrl: computerLive && typeof session?.session_live_url === "string" && session.session_live_url.startsWith("https://")
            ? session.session_live_url : null,
          expiresAt: computerLive ? (session?.session_expires_at ?? null) : null,
        };
        const { morningSettingsFromLook, morningLastDeliveryFromLook } =
          await import("@/lib/ceyo/morningRecord");
        const { morningSourceAvailability } = await import("@/lib/ceyo/morningSources.server");
        const botLook = (bot as { look?: unknown }).look;
        return Response.json(
          {
            approvals, browserSession, computer,
            autoExtract: auth.appMetadata.memory_auto_extract !== false,
            morning: {
              settings: morningSettingsFromLook(botLook),
              lastDelivery: morningLastDeliveryFromLook(botLook),
              availability: await morningSourceAvailability(auth.userId),
            },
          },
          { headers: noStore },
        );
      },
    },
  },
});
