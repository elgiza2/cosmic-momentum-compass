import type { SupabaseClient } from "@supabase/supabase-js";
import { redactSecrets } from "@/lib/secrets";

type Identity = { id: string; user_id: string; bot_id: string; conversation_id: string | null };

/** Runs the owner-bound agent for a verified channel identity and saves both sides of the exchange. */
export async function agentReply(db: SupabaseClient, identity: Identity, input: string, messageId: string, platform: "xchat" | "telegram") {
  const label = platform === "xchat" ? "X" : "Telegram";
  const { data: bot, error } = await db.from("bots").select("id,name,instructions").eq("id", identity.bot_id).eq("owner_id", identity.user_id).maybeSingle();
  if (error || !bot) throw new Error("Bot unavailable");
  let conversationId = identity.conversation_id;
  if (conversationId) {
    const owned = await db.from("conversations").select("id").eq("id", conversationId).eq("user_id", identity.user_id).eq("bot_id", bot.id).maybeSingle();
    if (owned.error || !owned.data) conversationId = null;
  }
  if (!conversationId) {
    const c = await db.from("conversations").insert({ user_id: identity.user_id, bot_id: bot.id, title: `${label} · ${bot.name}` }).select("id").single();
    if (c.error) throw new Error("Conversation unavailable");
    conversationId = c.data.id as string;
    await db.from("channel_identities").update({ conversation_id: conversationId }).eq("id", identity.id).eq("user_id", identity.user_id);
  }
  const saved = await db.from("messages").insert({ id: messageId, user_id: identity.user_id, bot_id: bot.id, conversation_id: conversationId, role: "user", content: redactSecrets(input).text, metadata: { channel: platform } });
  if (saved.error) throw new Error("Message unavailable");
  const { loadMemories } = await import("@/lib/ceyo/memoryRecall");
  const [history, memory] = await Promise.all([
    db.from("messages").select("role,content,created_at,metadata").eq("conversation_id", conversationId).eq("user_id", identity.user_id).order("created_at", { ascending: false }).limit(80),
    loadMemories(db, { userId: identity.user_id, botId: bot.id, query: input }),
  ]);
  if (history.error || memory.error) throw new Error("Context unavailable");
  const [{ runAgentLoop }, { agentPrompt }, { normalizeChatHistory }, { channelMemoryTools }] = await Promise.all([
    import("@/lib/ceyo/agentLoop.server"), import("@/lib/ceyo/prompt"), import("@/lib/ceyo/chatHistory"),
    import("@/lib/ceyo/workspaceTools.server"),
  ]);
  // Phase 2: server-side task registration before the model runs.
  const registry = await import("@/lib/ceyo/taskRegistry.server").catch(() => null);
  const trackedTask = registry
    ? await registry.registerActionTask(db, { userId: identity.user_id, botId: bot.id, conversationId, text: input, source: platform }).catch(() => ({ registered: false } as const))
    : { registered: false } as const;
  const channelEvents: Record<string, unknown>[] = [];
  const channelSignal = AbortSignal.timeout(50_000);
  let providerInfo: { provider: string; model: string } | undefined;
  // Only the memory-only subset goes to X/Telegram: the full workspaceTools
  // list needs the caller's RLS session and the in-app approval gate, which
  // these channels do not have (see channelMemoryTools + channels/AGENTS.md).
  let text: string;
  try {
    text = await runAgentLoop(
    agentPrompt(bot.name, bot.instructions || "", false) + memory.block + `\nThis is ${label} direct messages. Reply in plain text in the user's language. Account-changing integrations and approval cards must be completed inside the app. The signed-in browser is locked on this surface: if the task needs a website sign-in or browser action, tell the user to open the Ceyo app and ask in the one-to-one chat there; do not claim access to unavailable tools. You can save facts the user asks you to remember (remember) and recall saved facts (list_memories).`,
    normalizeChatHistory(history.data), (event) => { channelEvents.push(event as never); }, channelSignal, async () => [],
    { usageOwner: identity.user_id, botId: bot.id, chatModel: true, maxSteps: 8, onProvider: (info) => { providerInfo = info; }, disabledTools: new Set(["browser"]), extras: channelMemoryTools({ db, userId: identity.user_id, botId: bot.id, conversationId, primary: false, emit: () => undefined, signal: channelSignal, poll: async () => [] }) },
    );
  } catch (error) {
    if (registry && trackedTask.registered) {
      await registry.updateTrackedTask(db, trackedTask, { status: "failed", error: error instanceof Error ? error.message : "Reply failed" }).catch(() => false);
    }
    throw error;
  }
  if (!text.trim()) {
    if (registry && trackedTask.registered) await registry.updateTrackedTask(db, trackedTask, { status: "failed", error: "No reply completed" }).catch(() => false);
    throw new Error("No reply completed");
  }
  if (registry && trackedTask.registered) {
    const [{ toolLedgerFromEvents }, { hasInteractiveHandoff }] = await Promise.all([import("@/lib/ceyo/taskReliability"), import("@/lib/ceyo/taskOutcome")]);
    const waiting = hasInteractiveHandoff(channelEvents);
    await registry.updateTrackedTask(db, trackedTask, {
      status: waiting ? "waiting_user" : "completed",
      result: text,
      waitingDetail: waiting ? "approval" : "",
      toolLog: toolLedgerFromEvents(channelEvents),
      progress: { phase: waiting ? "waiting_user" : "completed", finishedAt: new Date().toISOString() },
    }).catch(() => false);
  }
  const reply = await db.from("messages").insert({ user_id: identity.user_id, bot_id: bot.id, conversation_id: conversationId, role: "assistant", content: text, metadata: { channel: platform, ...(providerInfo ? { provider: providerInfo.provider, model: providerInfo.model } : {}) } });
  if (reply.error) throw new Error("Reply unavailable");
  await db.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId).eq("user_id", identity.user_id);
  return text;
}
