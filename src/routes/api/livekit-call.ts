import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const noStore = { "Cache-Control": "no-store" };

/**
 * LiveKit call token endpoint (Phase 4: server-verified identity).
 *
 * The client sends ONLY ids (botId / conversationId / groupId) plus an
 * optional reason/language hint. Persona, instructions and voice are
 * resolved server-side from the caller's own bot row — a client can never
 * impose another bot's persona or voice. The dispatch metadata carries
 * identity only; each spoken turn goes to the signed /api/voice-turn
 * endpoint, which runs the shared chat-turn builder in the same
 * conversation. One live call per user, short-lived token, max duration.
 */
async function handle(request: Request) {
  const sloStartedAt = Date.now();
  const { authenticate } = await import("@/lib/ceyo/auth.server");
  const auth = await authenticate(request).catch(() => null);
  if (!auth) return Response.json({ error: "Please sign in" }, { status: 401, headers: noStore });
  const { db, userId } = auth;
  // Phase 7 kill switch (default ON): voice can be paused server-side during
  // an incident without touching chat. Honest plain error, no token minted.
  const { featureEnabled } = await import("@/lib/ceyo/featureFlags.server");
  if (!featureEnabled("voice")) return Response.json({ error: "Voice calls are paused right now. Chat still works — please type instead." }, { status: 503, headers: noStore });

  const parsed = z.object({
    botId: z.string().uuid().optional(),
    conversationId: z.string().uuid().nullable().optional(),
    groupId: z.string().uuid().nullable().optional(),
    reason: z.string().max(2000).default(""),
    languageHint: z.string().max(20).default(""),
    native: z.boolean().default(false),
    // Legacy fields from older clients are accepted and IGNORED: persona
    // and voice now come from the server-verified bot row only.
    agentName: z.string().max(120).optional(),
    agentPrompt: z.string().max(6000).optional(),
    voiceId: z.string().max(120).optional(),
    language: z.string().max(20).optional(),
  }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid voice request" }, { status: 400, headers: noStore });
  const b = parsed.data;

  const { checkUsageAvailable, usageFailure } = await import("@/lib/ceyo/usage.server");
  const { callLanguage } = await import("@/lib/calls/callLanguage.server");
  const { requireLivekitCredentialsAsync, LIVEKIT_NOT_CONFIGURED } = await import("@/lib/livekit/credentials.server");
  // Usage gate, call language and credentials in parallel (fast call start).
  const [usage, language, creds] = await Promise.all([
    checkUsageAvailable(db).then(() => null, (error) => error),
    callLanguage(db, userId, b.languageHint || b.language || ""),
    requireLivekitCredentialsAsync().catch(() => null),
  ]);
  if (usage) return usageFailure(usage);
  if (!creds) return Response.json({ error: LIVEKIT_NOT_CONFIGURED }, { status: 503, headers: noStore });

  // Resolve the conversation + bot from verified ownership.
  let conv: { id: string; bot_id: string | null; group_id: string | null } | null = null;
  let botId = b.botId || "";
  if (b.conversationId) {
    const { data } = await db.from("conversations").select("id,bot_id,group_id")
      .eq("id", b.conversationId).eq("user_id", userId).maybeSingle();
    if (!data) return Response.json({ error: "Conversation not found" }, { status: 404, headers: noStore });
    conv = data;
    if (b.groupId && conv.group_id !== b.groupId) return Response.json({ error: "Group mismatch" }, { status: 403, headers: noStore });
    if (botId && conv.bot_id && botId !== conv.bot_id && !conv.group_id) {
      return Response.json({ error: "Bot does not belong to this conversation" }, { status: 403, headers: noStore });
    }
    botId = botId || conv.bot_id || "";
  }
  // Phase 5 group call: dispatch carries the group identity and every
  // member's own voice. The coordinator (a real member; legacy ghost
  // coordinators fall back to the first member) opens the call.
  const groupId = conv?.group_id || b.groupId || null;
  let groupMembers: { id: string; name: string; look: unknown }[] = [];
  let groupName = "";
  if (groupId) {
    const { data: grp } = await db.from("bot_groups").select("name,coordinator_id,bot_group_members(bot_id,position)")
      .eq("id", groupId).eq("owner_id", userId).maybeSingle();
    if (!grp) return Response.json({ error: "Group not found" }, { status: 404, headers: noStore });
    groupName = grp.name;
    const ids = ((grp.bot_group_members || []) as { bot_id: string; position: number }[])
      .sort((a, b2) => a.position - b2.position).map((m) => m.bot_id);
    const { data: bots } = ids.length
      ? await db.from("bots").select("id,name,look").in("id", ids).eq("owner_id", userId)
      : { data: [] };
    groupMembers = ids.map((id) => (bots || []).find((x: { id: string }) => x.id === id)).filter(Boolean) as typeof groupMembers;
    if (!groupMembers.length) return Response.json({ error: "This group has no members yet" }, { status: 409, headers: noStore });
    const coordinator = groupMembers.find((m) => m.id === grp.coordinator_id) || groupMembers[0];
    if (botId && !groupMembers.some((m) => m.id === botId) && botId !== grp.coordinator_id) {
      return Response.json({ error: "Bot is not in this group" }, { status: 403, headers: noStore });
    }
    botId = groupMembers.some((m) => m.id === botId) ? botId : coordinator.id;
    if (!conv) {
      const { data: latest } = await db.from("conversations").select("id,bot_id,group_id")
        .eq("group_id", groupId).eq("user_id", userId)
        .order("updated_at", { ascending: false }).limit(1).maybeSingle();
      if (latest) conv = latest;
      else {
        const id = crypto.randomUUID();
        const { error } = await db.from("conversations").insert({ id, user_id: userId, bot_id: coordinator.id, group_id: groupId, title: `${groupName} · Call` });
        if (error) return Response.json({ error: "Could not open chat" }, { status: 500, headers: noStore });
        conv = { id, bot_id: coordinator.id, group_id: groupId };
      }
    }
  }
  if (!botId || (b.native && !groupId)) {
    const { data: profile } = await db.from("profiles").select("primary_bot_id").eq("id", userId).maybeSingle();
    if (!profile?.primary_bot_id) return Response.json({ error: "Set up your primary bot in Ceyo first" }, { status: 409, headers: noStore });
    botId = profile.primary_bot_id;
  }
  const { data: bot } = await db.from("bots").select("id,name,look")
    .eq("id", botId).eq("owner_id", userId).maybeSingle();
  if (!bot) return Response.json({ error: "Bot unavailable" }, { status: 404, headers: noStore });
  if (!conv) {
    // Continue the bot's existing chat when there is one; else open it now
    // so the call transcript has a home from the first word.
    const { data: latest } = await db.from("conversations").select("id,bot_id,group_id")
      .eq("bot_id", botId).eq("user_id", userId).is("group_id", null)
      .order("updated_at", { ascending: false }).limit(1).maybeSingle();
    if (latest) conv = latest;
    else {
      const id = crypto.randomUUID();
      const { error } = await db.from("conversations").insert({ id, user_id: userId, bot_id: botId, title: `${bot.name} · Call` });
      if (error) return Response.json({ error: "Could not open chat" }, { status: 500, headers: noStore });
      conv = { id, bot_id: botId, group_id: null };
    }
  }

  // One live call per user (checked against LiveKit rooms; a failed check
  // is logged and does not block calls forever).
  const { mintLivekitCallToken, callRoomName, countActiveCallRooms } = await import("@/lib/livekit/token.server");
  const { MAX_CALL_SECONDS, MAX_CONCURRENT_CALLS_PER_USER } = await import("@/lib/livekit/session");
  const active = await countActiveCallRooms(creds, userId);
  if (active === null) console.warn("[livekit-call] concurrency check unavailable; allowing call");
  else if (active >= MAX_CONCURRENT_CALLS_PER_USER) {
    return Response.json({ error: "You're already in a call" }, { status: 409, headers: noStore });
  }

  // Voice from the bot's own stored settings + the call language: stored
  // voice honoured only for its own language, else the native default.
  const settings = (bot.look as { voiceSettings?: { voice?: string; autoVoiceId?: string; language?: string } } | null)?.voiceSettings;
  const { resolveCallVoice } = await import("@/lib/livekit/catalogue");
  const voice = resolveCallVoice({
    language,
    storedVoiceId: settings?.voice && settings.voice !== "Not set" ? settings.voice : settings?.autoVoiceId,
    storedLanguage: settings?.language && settings.language !== "Auto" ? settings.language : language,
  });

  const memberVoices = groupMembers.map((m) => {
    const st = (m.look as { voiceSettings?: { voice?: string; autoVoiceId?: string; language?: string } } | null)?.voiceSettings;
    const v = resolveCallVoice({
      language,
      storedVoiceId: st?.voice && st.voice !== "Not set" ? st.voice : st?.autoVoiceId,
      storedLanguage: st?.language && st.language !== "Auto" ? st.language : language,
    });
    return { botId: m.id, name: m.name, voiceId: v.voiceId, ttsModel: v.ttsModel };
  });
  const callId = crypto.randomUUID();
  const room = callRoomName(userId, callId);
  const appOrigin = (process.env.CEYO_APP_ORIGIN || new URL(request.url).origin).replace(/\/$/, "");
  const token = await mintLivekitCallToken(creds, {
    room,
    identity: `user-${userId}`,
    name: bot.name,
    metadata: {
      v: 2,
      userId,
      botId,
      conversationId: conv.id,
      groupId: conv.group_id || "",
      callId,
      agentName: bot.name,
      reason: b.reason.slice(0, 2000),
      voiceId: voice.voiceId,
      ttsModel: voice.ttsModel,
      language: voice.language,
      turnUrl: `${appOrigin}/api/voice-turn`,
      maxSeconds: MAX_CALL_SECONDS,
      agentPrompt: "",
      members: memberVoices,
    },
  });
  const { recordSlo } = await import("@/lib/ceyo/slo.server");
  recordSlo(db as never, { userId, event: "call_start", startedAtMs: sloStartedAt, ok: true, meta: { group: Boolean(conv.group_id) } });
  return Response.json({
    ...token,
    callId,
    conversationId: conv.id,
    botId,
    groupId: conv.group_id,
    groupName: groupName || undefined,
    members: memberVoices.map((m) => ({ botId: m.botId, name: m.name })),
    agentName: bot.name,
    language: voice.language,
    voiceId: voice.voiceId,
    maxSeconds: MAX_CALL_SECONDS,
  }, { headers: noStore });
}

export const Route = createFileRoute("/api/livekit-call")({ server: { handlers: {
  POST: ({ request }) => handle(request),
} } });
