import { pairingCode, pairingHash, shortCode, privateSender, telegramUpdate } from "./security";
import { botsKeyboard, chunkText, helpText, mainKeyboard, parseCommand, welcomeText, APP_URL } from "./telegramBot";
import { telegramRequest } from "@/lib/keys/telegram.server";
import { redactSecrets } from "@/lib/secrets";
import { parseStarsPayload, plansKeyboard, plansText, starsInvoice, starsOf, TIER_LABEL } from "./telegramStars";
import { ensureTelegramAccount } from "./telegramAccount.server";

type Db = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];
type Identity = { id: string; user_id: string; bot_id: string; conversation_id: string | null };

async function loadIdentity(db: Db, externalId: string) {
  const { data, error } = await db.from("channel_identities").select("*").eq("platform", "telegram").eq("external_user_id", externalId).maybeSingle();
  if (error) throw new Error("Connection unavailable");
  return data as Identity | null;
}

/** Voice note -> text via a Gemini pool key (audio inline). Null when unavailable. */
async function transcribeVoice(token: string, fileId: string, mime: string): Promise<string | null> {
  try {
    const file = await telegramRequest(token, "getFile", { file_id: fileId });
    const path = file.result?.file_path;
    if (typeof path !== "string" || !path) return null;
    const audio = await fetch(`https://api.telegram.org/file/bot${token}/${path}`);
    if (!audio.ok) return null;
    const bytes = new Uint8Array(await audio.arrayBuffer());
    if (!bytes.length || bytes.length > 15 * 1024 * 1024) return null;
    const { getFreeProviderKeys } = await import("@/lib/keys/cerebrasKey");
    const key = (await getFreeProviderKeys()).find((k) => k.name === "gemini");
    if (!key) return null;
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key.api_key },
      body: JSON.stringify({ contents: [{ parts: [
        { text: "Transcribe this voice note exactly, in its original language. Output only the transcript." },
        { inline_data: { mime_type: mime || "audio/ogg", data: btoa(binary) } },
      ] }] }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    const text = json?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("").trim();
    return text || null;
  } catch { return null; }
}

/** Called only after the route verifies Telegram's secret. No identity supplied by message text is trusted. */
export async function receiveTelegram(raw: unknown, token: string, origin: string) {
  void origin;
  const parsed = telegramUpdate.safeParse(raw);
  if (!parsed.success) return new Response("Invalid update", { status: 400 });
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");

  // ---- Telegram Stars checkout (Telegram surface only) ----
  const preCheckout = parsed.data.pre_checkout_query;
  if (preCheckout) {
    const payload = parseStarsPayload(preCheckout.invoice_payload);
    // The payer must be the account the invoice was issued for: approving a
    // forwarded invoice would take Stars that successful_payment then cannot
    // activate (identity mismatch), with no refund path.
    const payer = payload && !preCheckout.from.is_bot
      ? await loadIdentity(db, String(preCheckout.from.id)).catch(() => null)
      : null;
    const ok = Boolean(payload) && payer?.user_id === payload!.userId && preCheckout.currency === "XTR"
      && preCheckout.total_amount === starsOf(payload!.tier, payload!.interval);
    await telegramRequest(token, "answerPreCheckoutQuery", ok
      ? { pre_checkout_query_id: preCheckout.id, ok: true }
      : { pre_checkout_query_id: preCheckout.id, ok: false, error_message: "الخطة دي مش متاحة دلوقتي." }).catch(() => undefined);
    return Response.json({ ok: true });
  }

  // ---- Inline buttons ----
  const callback = parsed.data.callback_query;
  if (callback?.message && callback.message.chat.type === "private" && callback.message.chat.id === callback.from.id && !callback.from.is_bot) {
    const chatId = callback.message.chat.id;
    const answer = (text?: string) => telegramRequest(token, "answerCallbackQuery", { callback_query_id: callback.id, ...(text ? { text } : {}) }).catch(() => undefined);
    const send = (text: string, reply_markup?: unknown) => telegramRequest(token, "sendMessage", { chat_id: chatId, text, ...(reply_markup ? { reply_markup } : {}) }).catch(() => undefined);
    const data = callback.data ?? "";
    try {
      const identity = await loadIdentity(db, String(callback.from.id));
      if (!identity) { await answer(); await send(welcomeText(false), mainKeyboard(false)); return Response.json({ ok: true }); }
      if (data.startsWith("pay:")) {
        const [, tier, interval] = data.split(":");
        const invoice = starsInvoice(chatId, identity.user_id, tier as never, (interval || "monthly") as never);
        await answer();
        if (invoice) await telegramRequest(token, "sendInvoice", invoice).catch(() => send("مقدرتش أفتح الدفع دلوقتي، جرّب تاني."));
        else await send("الخطة دي مش متاحة دلوقتي.");
      }
      else if (data === "subscribe") { await answer(); await send(plansText(), plansKeyboard()); }
      else if (data === "help") { await answer(); await send(helpText(), mainKeyboard(true)); }
      else if (data === "new") {
        await db.from("channel_identities").update({ conversation_id: null }).eq("id", identity.id).eq("user_id", identity.user_id);
        await answer("محادثة جديدة ✨"); await send("بدأنا محادثة جديدة ✨ كلمني.", mainKeyboard(true));
      } else if (data === "bots" || data.startsWith("bot:")) {
        if (data.startsWith("bot:")) {
          const botId = data.slice(4);
          const { data: bot } = await db.from("bots").select("id,name").eq("id", botId).eq("owner_id", identity.user_id).maybeSingle();
          if (!bot) { await answer("البوت ده مش متاح"); return Response.json({ ok: true }); }
          await db.from("channel_identities").update({ bot_id: bot.id, conversation_id: null }).eq("id", identity.id).eq("user_id", identity.user_id);
          await answer(`دلوقتي بتكلم ${bot.name}`);
          await send(`تمام ✅ دلوقتي بتكلم ${bot.name}. كلمني عادي.`, mainKeyboard(true));
          return Response.json({ ok: true });
        }
        const { data: bots } = await db.from("bots").select("id,name").eq("owner_id", identity.user_id).limit(20);
        await answer();
        await send("اختار البوت اللي عايز تكلمه 👇", bots?.length ? botsKeyboard(bots, identity.bot_id) : mainKeyboard(true));
      } else await answer();
    } catch { await answer("حصلت مشكلة، جرّب تاني"); }
    return Response.json({ ok: true });
  }

  const message = parsed.data.message;
  if (!message || !privateSender(message)) return Response.json({ ok: true });
  const externalId = String(message.from.id);
  const send = (text: string, reply_markup?: unknown) => telegramRequest(token, "sendMessage", { chat_id: message.chat.id, text, ...(reply_markup ? { reply_markup } : {}) });
  const notify = (text: string, reply_markup?: unknown) => send(text, reply_markup).catch(() => undefined);

  // ---- Stars payment received: activate plan (idempotent on charge id) ----
  const payment = message.successful_payment;
  if (payment) {
    const payload = parseStarsPayload(payment.invoice_payload);
    if (payload && payment.currency === "XTR" && payment.total_amount === starsOf(payload.tier, payload.interval)) {
      const eventId = `stars:${payment.telegram_payment_charge_id}`;
      const { data: prior } = await db.from("channel_deliveries").select("status").eq("platform", "telegram").eq("event_id", eventId).maybeSingle();
      if (!prior) {
        const identity = await loadIdentity(db, externalId).catch(() => null);
        if (identity && identity.user_id === payload.userId) {
          const orderId = `ceyo_stars_${payment.telegram_payment_charge_id}`.slice(0, 120);
          // Checked, idempotent writes, delivery marked completed LAST: marking
          // it first meant a failed subscription write left the user paid with
          // no plan and every webhook retry skipped as already-processed.
          // On failure return 503 so Telegram redelivers and this re-runs.
          const order = await db.from("payment_orders").upsert({
            id: orderId, user_id: payload.userId, tier: payload.tier, interval: payload.interval,
            amount: payment.total_amount, currency: "XTR", usd_amount: null, discount_percent: 0,
            provider: "telegram_stars", method: "telegram_stars", purpose: "subscription",
            status: "paid", provider_ref: payment.telegram_payment_charge_id,
          }, { onConflict: "id", ignoreDuplicates: true });
          if (order.error) return new Response("Payment activation unavailable", { status: 503 });
          const periodEnd = payment.subscription_expiration_date
            ? new Date(payment.subscription_expiration_date * 1000)
            : new Date(Date.now() + (payload.interval === "yearly" ? 365 : 30) * 86400_000);
          const sub = await db.from("subscriptions").upsert({
            user_id: payload.userId, plan: payload.tier, interval: payload.interval,
            provider: "telegram_stars", current_period_end: periodEnd.toISOString(),
            last_order_id: orderId, updated_at: new Date().toISOString(),
          }, { onConflict: "user_id" });
          if (sub.error) return new Response("Payment activation unavailable", { status: 503 });
          const done = await db.from("channel_deliveries").insert({ platform: "telegram", event_id: eventId, identity_id: identity.id, status: "completed" });
          if (done.error) return new Response("Payment activation unavailable", { status: 503 });
          await notify(`تم الاشتراك ✅ أهلًا بيك في Ceyo ${TIER_LABEL[payload.tier]} ⭐`, mainKeyboard(true));
        }
      }
    }
    return Response.json({ ok: true });
  }

  // Voice/audio note -> transcript becomes the message text.
  let text = message.text ?? message.caption ?? "";
  const voice = message.voice ?? message.audio;
  if (!text && voice) {
    if ((voice.file_size ?? 0) > 15 * 1024 * 1024 || (voice.duration ?? 0) > 600) {
      await notify("الفويس طويل أوي 🎙️ ابعت فويس أقصر من 10 دقايق.");
      return Response.json({ ok: true });
    }
    await telegramRequest(token, "sendChatAction", { chat_id: message.chat.id, action: "typing" }).catch(() => undefined);
    const transcript = await transcribeVoice(token, voice.file_id, voice.mime_type ?? "audio/ogg");
    if (!transcript) {
      await notify("مقدرتش أسمع الفويس دلوقتي 🎙️ جرّب تاني أو اكتبلي.");
      return Response.json({ ok: true });
    }
    text = transcript;
  }
  if (!text) return Response.json({ ok: true });

  // ---- Account linking (deep-link payload or short code) ----
  const code = pairingCode(text);
  if (code) {
    const result = await db.rpc("consume_channel_pairing", { p_platform: "telegram", p_external_user: externalId, p_token_hash: await pairingHash(code) });
    if (result.error) return new Response("Connection unavailable", { status: 503 });
    await notify(result.data ? welcomeText(true) : "الرابط انتهى أو مش متاح. اطلب رابط جديد من وكيلك داخل التطبيق.", mainKeyboard(Boolean(result.data)));
    return Response.json({ ok: true });
  }
  const short = shortCode(text);
  if (short) {
    const result = await db.rpc("consume_channel_pairing", { p_platform: "telegram", p_external_user: externalId, p_token_hash: await pairingHash(`telegram:${short}`) });
    if (result.error) return new Response("Connection unavailable", { status: 503 });
    if (result.data) {
      await notify(welcomeText(true), mainKeyboard(true));
      return Response.json({ ok: true });
    }
  }

  let identity: Identity | null;
  try { identity = await loadIdentity(db, externalId); } catch { return new Response("Connection unavailable", { status: 503 }); }
  // Telegram-only auto-registration: first /start (or /subscribe) creates the account.
  const earlyCmd = parseCommand(text);
  if (!identity && (earlyCmd?.command === "start" || earlyCmd?.command === "subscribe")) {
    try {
      const ensured = await ensureTelegramAccount(db, { ...message.from, id: message.from.id });
      identity = ensured.identity as Identity;
      if (ensured.created) await notify("اتعمل حسابك تلقائيًا ✅ أهلًا بيك في Ceyo 👋");
    } catch { /* fall through to linking prompt */ }
  }

  // ---- Commands ----
  const cmd = parseCommand(text);
  if (cmd) {
    if (cmd.command === "help") { await notify(helpText(), mainKeyboard(Boolean(identity))); return Response.json({ ok: true }); }
    if (cmd.command === "subscribe") { await notify(plansText(), plansKeyboard()); return Response.json({ ok: true }); }
    if (cmd.command === "app") { await notify("افتح تطبيق Ceyo من الزرار 👇", mainKeyboard(Boolean(identity))); return Response.json({ ok: true }); }
    if (cmd.command === "start") {
      let botName: string | undefined;
      if (identity) {
        const { data: bot } = await db.from("bots").select("name").eq("id", identity.bot_id).eq("owner_id", identity.user_id).maybeSingle();
        botName = bot?.name;
      }
      await notify(welcomeText(Boolean(identity), botName), mainKeyboard(Boolean(identity)));
      return Response.json({ ok: true });
    }
    if (!identity) { await notify(welcomeText(false), mainKeyboard(false)); return Response.json({ ok: true }); }
    if (cmd.command === "bots") {
      const { data: bots } = await db.from("bots").select("id,name").eq("owner_id", identity.user_id).limit(20);
      await notify(bots?.length ? "اختار البوت اللي عايز تكلمه 👇" : "معندكش بوتات لسه — اعمل واحد من التطبيق.", bots?.length ? botsKeyboard(bots, identity.bot_id) : mainKeyboard(true));
      return Response.json({ ok: true });
    }
    if (cmd.command === "new") {
      await db.from("channel_identities").update({ conversation_id: null }).eq("id", identity.id).eq("user_id", identity.user_id);
      await notify("بدأنا محادثة جديدة ✨ كلمني.", mainKeyboard(true));
      return Response.json({ ok: true });
    }
    if (cmd.command === "unlink") {
      await db.from("channel_identities").delete().eq("id", identity.id).eq("user_id", identity.user_id);
      await notify(`اتلغى الربط 👋 تقدر تربط تاني في أي وقت من التطبيق: ${APP_URL}`, mainKeyboard(false));
      return Response.json({ ok: true });
    }
  }

  if (!identity) {
    await notify(welcomeText(false), mainKeyboard(false));
    return Response.json({ ok: true });
  }
  const eventId = String(parsed.data.update_id);
  const prior = await db.from("channel_deliveries").select("status").eq("platform", "telegram").eq("event_id", eventId).maybeSingle();
  if (prior.error) return new Response("Receipt unavailable", { status: 503 });
  if (prior.data) return Response.json({ ok: true, duplicate: true });
  const claim = await db.from("channel_deliveries").insert({ platform: "telegram", event_id: eventId, identity_id: identity.id }).select("id").single();
  if (claim.error) return new Response("Conversation busy", { status: 503 });
  const deliveryId = claim.data.id;
  let trackedTask: import("@/lib/ceyo/taskRegistry.server").TrackedTask = { registered: false };
  let taskRegistry: typeof import("@/lib/ceyo/taskRegistry.server") | null = null;
  try {
    const { data: bot, error: botError } = await db.from("bots").select("id,name,instructions").eq("id", identity.bot_id).eq("owner_id", identity.user_id).maybeSingle();
    if (botError || !bot) throw new Error("Bot unavailable");
    let conversationId = identity.conversation_id;
    if (conversationId) {
      const owned = await db.from("conversations").select("id").eq("id", conversationId).eq("user_id", identity.user_id).eq("bot_id", bot.id).maybeSingle();
      if (owned.error || !owned.data) throw new Error("Conversation unavailable");
    } else {
      const conversation = await db.from("conversations").insert({ user_id: identity.user_id, bot_id: bot.id, title: `Telegram · ${bot.name}` }).select("id").single();
      if (conversation.error) throw new Error("Conversation unavailable");
      conversationId = conversation.data.id;
      const update = await db.from("channel_identities").update({ conversation_id: conversationId }).eq("id", identity.id).eq("user_id", identity.user_id);
      if (update.error) throw new Error("Connection unavailable");
    }
    const saved = await db.from("messages").insert({ id: deliveryId, user_id: identity.user_id, bot_id: bot.id, conversation_id: conversationId, role: "user", content: redactSecrets(text).text, metadata: { channel: "telegram", ...(voice ? { voice: true } : {}) } });
    if (saved.error) throw new Error("Message unavailable");
    const { loadMemories } = await import("@/lib/ceyo/memoryRecall");
    const [history, memory] = await Promise.all([
      db.from("messages").select("role,content,created_at,metadata").eq("conversation_id", conversationId).eq("user_id", identity.user_id).order("created_at", { ascending: false }).limit(80),
      loadMemories(db, { userId: identity.user_id, botId: bot.id, query: text }),
    ]);
    if (history.error || memory.error) throw new Error("Context unavailable");
    await telegramRequest(token, "sendChatAction", { chat_id: message.chat.id, action: "typing" });
    // Phase 2: server-side task registration before the model runs.
    taskRegistry = await import("@/lib/ceyo/taskRegistry.server").catch(() => null);
    if (taskRegistry) {
      trackedTask = await taskRegistry.registerActionTask(db, { userId: identity.user_id, botId: bot.id, conversationId, text, source: "telegram" }).catch(() => ({ registered: false } as const));
    }
    const channelEvents: Record<string, unknown>[] = [];
    const [{ runAgentLoop }, { agentPrompt }, { normalizeChatHistory }, { channelMemoryTools }] = await Promise.all([
      import("@/lib/ceyo/agentLoop.server"), import("@/lib/ceyo/prompt"), import("@/lib/ceyo/chatHistory"),
      import("@/lib/ceyo/workspaceTools.server"),
    ]);
    const channelSignal = AbortSignal.timeout(240_000);
    let providerInfo: { provider: string; model: string } | undefined;
    // Only the memory-only subset goes to Telegram: the full workspaceTools
    // list needs the caller's RLS session and the in-app approval gate, which
    // this channel does not have (see channelMemoryTools + channels/AGENTS.md).
    const replyText = await runAgentLoop(
      agentPrompt(bot.name, bot.instructions || "", false) + memory.block + `\nThis is Telegram. Reply in plain text in the user's language. Account-changing integrations and approval cards must be completed inside the app. The signed-in browser is locked on this surface: if the task needs a website sign-in or browser action, tell the user to open the Ceyo app and ask in the one-to-one chat there; do not claim access to unavailable tools. You can save facts the user asks you to remember (remember) and recall saved facts (list_memories).`,
      normalizeChatHistory(history.data), (event) => { channelEvents.push(event as never); }, channelSignal, async () => [],
      { usageOwner: identity.user_id, botId: bot.id, chatModel: true, maxSteps: 12, onProvider: (info) => { providerInfo = info; }, disabledTools: new Set(["browser"]), extras: channelMemoryTools({ db, userId: identity.user_id, botId: bot.id, conversationId, primary: false, emit: () => undefined, signal: channelSignal, poll: async () => [] }) },
    );
    if (!replyText.trim()) throw new Error("No reply completed");
    if (taskRegistry && trackedTask.registered) {
      const [{ toolLedgerFromEvents }, { hasInteractiveHandoff }] = await Promise.all([import("@/lib/ceyo/taskReliability"), import("@/lib/ceyo/taskOutcome")]);
      const waiting = hasInteractiveHandoff(channelEvents);
      await taskRegistry.updateTrackedTask(db, trackedTask, {
        status: waiting ? "waiting_user" : "completed",
        result: replyText,
        waitingDetail: waiting ? "approval" : "",
        toolLog: toolLedgerFromEvents(channelEvents),
        progress: { phase: waiting ? "waiting_user" : "completed", finishedAt: new Date().toISOString() },
      }).catch(() => false);
    }
    const reply = await db.from("messages").insert({ user_id: identity.user_id, bot_id: bot.id, conversation_id: conversationId, role: "assistant", content: replyText, metadata: { channel: "telegram", ...(providerInfo ? { provider: providerInfo.provider, model: providerInfo.model } : {}) } });
    if (reply.error) throw new Error("Reply unavailable");
    // Mark before the external send: ambiguous delivery is never automatically replayed.
    const pending = await db.from("channel_deliveries").update({ status: "sending" }).eq("id", deliveryId);
    if (pending.error) throw new Error("Receipt unavailable");
    for (const chunk of chunkText(replyText)) await send(chunk);
    await db.from("channel_deliveries").update({ status: "completed" }).eq("id", deliveryId);
    await db.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId).eq("user_id", identity.user_id);
  } catch (error) {
    // Explicit failure: tracked record + a plain message to the user.
    if (taskRegistry && trackedTask.registered) {
      await taskRegistry.updateTrackedTask(db, trackedTask, { status: "failed", error: error instanceof Error ? error.message : "Reply failed" }).catch(() => false);
    }
    await db.from("channel_deliveries").update({ status: "needs_review" }).eq("id", deliveryId);
    await send("حصلت مشكلة ومقدرتش أكمل الرد. رسالتك محفوظة في التطبيق؛ جرّب تبعتلي تاني.").catch(() => undefined);
  }
  return Response.json({ ok: true });
}
