import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { disabledTools } from "@/lib/ceyo/botSkills";
import { chatFailure } from "@/lib/ceyo/chatFailure";
import { normalizeChatHistory } from "@/lib/ceyo/chatHistory";
import { hasInteractiveHandoff, needsBrowserLogin } from "@/lib/ceyo/taskOutcome";
import { promiseTimeout } from "@/lib/ceyo/promiseTimeout";
import { chatDiag } from "@/lib/ceyo/chatDiag";

/**
 * Text chat turn. Context/tools/group/finalize come from the shared chat
 * turn builder (`chatTurn.server.ts`) — the same builder the signed
 * voice-turn endpoint uses, so voice and text share one brain.
 */
export const Route = createFileRoute("/api/ceyo-chat")({ server: { handlers: {
  POST: async ({ request }) => {
    const { authenticate } = await import("@/lib/ceyo/auth.server");
    const auth = await authenticate(request).catch(() => null);
    if (!auth) return new Response("Unauthorized", { status: 401 });
    const input = z.object({ conversationId: z.string().uuid(), timeZone: z.string().max(64).optional() }).safeParse(await request.json().catch(() => null));
    if (!input.success) return new Response("Invalid conversation", { status: 400 });
    const { db, userId, appMetadata } = auth;
    const { data: conv } = await db.from("conversations").select("id,bot_id,group_id").eq("id", input.data.conversationId).eq("user_id", userId).maybeSingle();
    if (!conv) return new Response("Not found", { status: 404 });
    let status: import("@/lib/ceyo/usage.server").UsageStatus;
    try { status = await (await import("@/lib/ceyo/usage.server")).getUsageStatus(db); }
    catch (error) { return chatFailure(`${error instanceof Error ? error.message : "Could not check usage"} ${chatDiag(error)}`, "usage_unavailable"); }
    if (!status.hasAccess) return (await import("@/lib/ceyo/subscribeGate.server")).subscribeGateReply(db, userId, conv, status);
    const { loadChatTurnContext, buildChatTools, registerChatTurnTask, runGroupChatTurn, finalizeChatTurn, MemoryUnavailableError } = await import("@/lib/ceyo/chatTurn.server");
    let ctx: Awaited<ReturnType<typeof loadChatTurnContext>>;
    try {
      ctx = await loadChatTurnContext(db, { userId, conv, timeZone: input.data.timeZone });
    } catch (error) {
      if (error instanceof MemoryUnavailableError) return chatFailure(`Could not load saved memory. Your message is saved; please try again later. ${chatDiag(error)}`, "memory_unavailable");
      throw error;
    }
    const { bot, cursor, history, contextCheckpoint, primary, latestUser, system } = ctx;
    // The reply keeps running when the user leaves the chat or the connection drops;
    // it stops only when the user presses stop (conversations.stop_requested_at).
    const runCtl = new AbortController();
    const runSignal = runCtl.signal;
    const startedAt = new Date().toISOString();
    const checkStop = async () => {
      const { data: c } = await db.from("conversations").select("stop_requested_at").eq("id", conv.id).maybeSingle();
      const at = (c as { stop_requested_at?: string | null } | null)?.stop_requested_at;
      if (at && at > startedAt) runCtl.abort();
    };
    let lastSeen = cursor;
    let onSteer: ((event: import("@/lib/ceyo/agentLoop.server").LoopEvent) => void) | undefined;
    const poll = async () => {
      // Steering is best-effort: a stalled DB read must not hang the reply.
      await promiseTimeout(checkStop(), 10_000, "stop check timed out").catch(() => undefined);
      const polled = await promiseTimeout(
        (async () => db.from("messages").select("id,content,created_at,metadata").eq("conversation_id", conv.id).eq("role", "user").gt("created_at", lastSeen).order("created_at").limit(50))(),
        20_000,
        "steering check timed out",
      ).catch((e) => (/timed out/.test((e as Error)?.message || "") ? null : Promise.reject(e)));
      if (!polled) return [];
      const { data, error } = polled;
      if (error) throw new Error(error.message);
      if (data?.length) lastSeen = data[data.length - 1].created_at;
      // Steering (item 2): a message sent while work runs — the client
      // marks it queued:true — steers the RUNNING work instead of waiting
      // for its own turn. Consume it (queued:false, steered:true) so the
      // queue loop below does not answer it a second time; a message that
      // arrives after the last poll stays queued and gets its own turn.
      const steerTexts: string[] = [];
      for (const message of data || []) {
        const metadata = message.metadata as Record<string, unknown> | null;
        if (metadata?.queued === true) {
          const consumed = await promiseTimeout(
            (async () => db.from("messages").update({ metadata: { ...metadata, queued: false, steered: true } as never }).eq("id", message.id).eq("user_id", userId))(),
            10_000,
            "steer consume timed out",
          ).catch(() => null);
          if (!consumed || consumed.error) console.warn("[ceyo-chat] could not mark steered message consumed; queue loop may re-answer it", message.id);
        }
        if (metadata?.deleted_at) continue;
        onSteer?.({ id: message.id, type: "user.message", internal: metadata?.internal === true, voiceOrigin: metadata?.voiceOrigin === "recording" ? "recording" : undefined, recordingId: typeof metadata?.recordingId === "string" ? metadata.recordingId : undefined, at: message.created_at, content: [{ type: "text", text: message.content }] });
        steerTexts.push(message.content);
      }
      return steerTexts;
    };
    const { runAgentLoop } = await import("@/lib/ceyo/agentLoop.server");
    if (ctx.alreadyRunning) {
      const attach = new TextEncoder();
      return new Response(new ReadableStream({ start(controller) {
        controller.enqueue(attach.encode(`data: ${JSON.stringify({ id: crypto.randomUUID(), type: "session.reconnecting" })}\n\n`));
        controller.enqueue(attach.encode(`data: ${JSON.stringify({ id: crypto.randomUUID(), type: "session.status_idle", stop_reason: { type: "end_turn" } })}\n\n`));
        controller.close();
      } }), { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
    }
    const encoder = new TextEncoder();
    const sloStartedAt = Date.now();
    let sloRecorded = false;
    const stream = new ReadableStream({ async start(controller) {
      let rid = "";
      let events: import("@/lib/ceyo/agentLoop.server").LoopEvent[] = [];
      let failed = false;
      let turnHistory = history;
      let turnCursor = cursor;
      const emit = (e: import("@/lib/ceyo/agentLoop.server").LoopEvent) => {
        if (!sloRecorded && (e.type === "agent.message" || e.type === "agent.tool_result")) {
          sloRecorded = true;
          void import("@/lib/ceyo/slo.server").then(({ recordSlo }) => recordSlo(db as never, { userId, event: "chat_first_reply", startedAtMs: sloStartedAt, ok: true, meta: { group: Boolean(conv.group_id) } })).catch(() => undefined);
        }
        if (e.type !== "agent.reasoning") events.push(e);
        try { controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`)); } catch { /* closed */ }
      };
      // The in-progress reply is saved server-side so a reloaded page can resume it.
      let progressId = "";
      let inflight: Promise<unknown> = Promise.resolve();
      const saveProgress = async () => {
        const id = progressId;
        if (!id) return;
        await db.from("messages").update({ metadata: { in_progress: true, heartbeat: new Date().toISOString(), transcript: events } as never }).eq("id", id).eq("user_id", userId).contains("metadata", { in_progress: true });
      };
      const progress = setInterval(() => { inflight = saveProgress().catch(() => undefined); void checkStop().catch(() => undefined); }, 5000);
      const endProgress = async () => { progressId = ""; await inflight; };
      onSteer = emit;
      // Keep-alive: long tool runs send no bytes, and idle connections get cut by proxies/mobile browsers.
      const beat = setInterval(() => { try { controller.enqueue(encoder.encode(": ping\n\n")); } catch { clearInterval(beat); } }, 15000);
      // Hard ceiling: the loop's soft deadline (40 min) asks for a final answer; this one guarantees the run ends with a reply.
      let timedOut = false;
      const hardStop = setTimeout(() => { timedOut = true; runCtl.abort(); }, 46 * 60_000);
      // Belt and braces: the 46-minute stop only aborts the signal, and an
      // await that ignores it (a stalled poll, a hung teardown) would still
      // hold the reply open. This race guarantees the turn ends with a real
      // error + Retry instead of spinning forever.
      const RUN_HARD_TIMEOUT_MS = 44 * 60_000;
      const runWithTimeout = <T>(run: Promise<T>): Promise<T> => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => { timedOut = true; runCtl.abort(); reject(new Error("The task hit the time limit (about 45 minutes) before finishing.")); }, RUN_HARD_TIMEOUT_MS);
        });
        return Promise.race([run, timeout]).finally(() => clearTimeout(timer));
      };
      runSignal.addEventListener("abort", () => { clearTimeout(hardStop); clearInterval(beat); clearInterval(progress); });
      for (let turn = 0; turn < 6; turn++) {
      rid = crypto.randomUUID();
      events = [];
      failed = false;
      { const { error: placeholderError } = await db.from("messages").insert({ id: rid, conversation_id: conv.id, user_id: userId, bot_id: conv.bot_id, role: "assistant", content: "", metadata: { in_progress: true, heartbeat: new Date().toISOString(), transcript: [] } as never });
        if (placeholderError) console.error("Could not save reply placeholder", placeholderError.message); else progressId = rid; }
      emit({ id: `${rid}-run`, type: "session.status_running" });
      // Phase 2 task reliability: the SERVER records every action request
      // before the model runs (not a model decision), and cancel/resume/
      // answer control messages move waiting tasks deterministically.
      const turnUserText = (() => {
        const last = [...turnHistory].reverse().find((m) => m.role === "user") as { content?: unknown } | undefined;
        return typeof last?.content === "string" ? last.content : Array.isArray(last?.content) ? last.content.map((part: any) => part?.text ?? "").join(" ") : "";
      })();
      const { registry, control, trackedTask } = await registerChatTurnTask({
        db, userId, conv, turnUserText, turnCursor,
        origin: new URL(request.url).origin,
        source: conv.group_id ? "group" : "chat",
      });
      const turnSystem = system + (control.note ? `\n${control.note}` : "");
      try {
        const tools = await buildChatTools({
          db, userId, conv, bot, primary, emit, signal: runSignal, poll,
          origin: new URL(request.url).origin,
          ...(input.data.timeZone ? { timeZone: input.data.timeZone } : {}),
          turnSystem, turnCursor,
        });
        let text: string;
        let turnProvider: { provider: string; model: string } | undefined;
        let memberProviders: { bot_id: string; provider: string; model: string }[] = [];
        if (conv.group_id) {
          const group = await runGroupChatTurn({
            db, userId, conv, ctx, rid, turnHistory, emit, signal: runSignal, poll, checkStop,
            origin: new URL(request.url).origin,
            ...(input.data.timeZone ? { timeZone: input.data.timeZone } : {}),
            controlNote: control.note, runWithTimeout,
          });
          text = group.text;
          turnProvider = group.turnProvider;
          memberProviders = group.memberProviders;
        } else {
          text = await runWithTimeout(runAgentLoop(turnSystem, turnHistory, emit, runSignal, poll, { usageOwner: userId, botId: conv.bot_id, conversationId: conv.id, disabledTools: disabledTools(bot?.look), deadlineMs: 40 * 60_000, chatModel: true, extras: tools, maxSteps: 80, planDb: db, contextCheckpoint, onProvider: (info) => { turnProvider = info; } }));
        }
        if (!text.trim() && !hasInteractiveHandoff(events)) throw new Error("No answer was completed. Please try again.");
        await endProgress();
        await finalizeChatTurn({
          db, userId, conv, bot, rid, text, events, turnProvider, memberProviders,
          registry, trackedTask, turnHistory, appMetadata, notify: true,
        });
      } catch (error) {
        failed = true;
        if (!sloRecorded) { sloRecorded = true; void import("@/lib/ceyo/slo.server").then(({ recordSlo }) => recordSlo(db as never, { userId, event: "chat_first_reply", startedAtMs: sloStartedAt, ok: false })).catch(() => undefined); }
        await endProgress();
        // Always leave a final reply that says what went wrong (a user-pressed stop leaves nothing to explain).
        const userStopped = runSignal.aborted && !timedOut;
        // Raw provider/technical errors never reach the user; only known plain messages pass.
        if (error instanceof Error) console.error("[ceyo-chat] reply failed:", error.name, error.message.slice(0, 500), "events:", events.length, "tools:", events.filter((e) => e.type === "agent.tool_result").length, (error.stack || "").split("\n").slice(0, 4).join(" | "));
        const plain = error instanceof Error && /^(I\'m a bit overloaded|The connection dropped|Something went wrong and I couldn\'t finish|No answer was completed)/.test(error.message) ? error.message.replace(/\s*\[provider[^\]]*\]\s*$/, "") : null;
        const reason = timedOut ? "The task hit the time limit (about 45 minutes) before finishing." : plain ?? "Something went wrong and I couldn\'t finish.";
        // Arabic users get an Arabic, specific note — not a generic English one.
        const arabicUser = /[؀-ۿ]/.test(latestUser?.content || "");
        const detail = error instanceof Error ? error.message : "";
        const arReason = timedOut ? "المهمة خدت وقت طويل أوي ووقفت قبل ما تخلص."
          : /quota|insufficient|provider 402|AI is not configured/i.test(detail) ? "رصيد مزود الذكاء الاصطناعي خلص أو المفاتيح مش متاحة دلوقتي، جرّب تاني بعد شوية."
          : /overloaded|429/.test(detail) ? "الخدمة مضغوطة دلوقتي، استنى دقيقة وابعت تاني."
          : /connection dropped|fetch failed|network/i.test(detail) ? "الاتصال وقع لحظة، ابعت تاني وهكمل من حيث وقفت."
          : /provider (400|413|422)/.test(detail) ? "المحادثة دي بقت طويلة أوي على النموذج، جرّب تبعت تاني أو ابدأ محادثة جديدة."
          : "حصلت مشكلة عندي ومقدرتش أكمل الرد ده.";
        // Temporary safe diagnostic (code + redacted detail, no secrets) so a
        // broken reply shows its real cause in-chat instead of a generic note.
        const diag = chatDiag(error);
        const note = arabicUser ? `${arReason} تقدمك محفوظ — قول «كمل» وهكمل من حيث وقفت. ${diag}` : `${reason} Progress is saved — say "continue" and I'll pick up where I stopped. ${diag}`;
        if (userStopped && !events.some(e => e.type === "agent.message" || e.type === "agent.tool_result")) await db.from("messages").delete().eq("id", rid).eq("user_id", userId);
        else {
          const final = { id: `${rid}-incomplete`, type: "agent.message", parts: [{ type: "text", text: (events.some((e) => e.type === "agent.message") ? "\n\n" : "") + note, stream_id: `${rid}-incomplete` }] };
          if (!userStopped) { try { controller.enqueue(encoder.encode(`data: ${JSON.stringify(final)}\n\n`)); } catch { /* closed */ } }
          await db.from("messages").upsert({ id: rid, conversation_id: conv.id, user_id: userId, bot_id: conv.bot_id, role: "assistant", content: note, metadata: { incomplete: true, error: reason, error_detail: error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 500) : String(error).slice(0, 500), transcript: [...events, final] } as never }, { onConflict: "id" });
        }
        // Phase 2: the tracked record fails explicitly too, and the user
        // gets a push — a failed task is never silent.
        if (registry && trackedTask.registered && !userStopped) {
          const { toolLedgerFromEvents } = await import("@/lib/ceyo/taskReliability");
          await registry.updateTrackedTask(db, trackedTask, {
            status: "failed", error: reason, result: note,
            toolLog: toolLedgerFromEvents(events as never),
            progress: { phase: "failed", finishedAt: new Date().toISOString() },
          }).catch(() => false);
          await (await import("@/lib/ceyo/phonePush.server")).sendPhonePush(userId, { kind: "message", id: rid, botName: bot?.name || "Ceyo", text: note.slice(0, 600), path: "/?chat=" + encodeURIComponent(conv.group_id ? "group:" + conv.group_id : "bot:" + (conv.bot_id || "")) }).catch(() => undefined);
        } else if (registry && trackedTask.registered && userStopped) {
          await registry.updateTrackedTask(db, trackedTask, { status: "cancelled", progress: { phase: "cancelled", finishedAt: new Date().toISOString() } }).catch(() => false);
        }
        if (!runSignal.aborted) emit({ id: `${rid}-error`, type: "session.error", message: `${error instanceof Error ? (/^(fetch failed|network|terminated)/i.test(error.message) ? "The connection dropped for a moment. Send it again and I'll pick up where I left off." : /[a-z]{4}/i.test(error.message) ? "Something went wrong and I couldn't finish. Please send it again." : error.message) : "I couldn't finish. Please send it again."} ${diag}` });
      }
      if (failed || runSignal.aborted || needsBrowserLogin(events)) break;
      // Queue: messages sent while this reply ran each get their own answer, in order.
      const { data: waiting } = await db.from("messages").select("id").eq("conversation_id", conv.id).eq("role", "user").gt("created_at", turnCursor).contains("metadata", { queued: true }).limit(1);
      if (!waiting?.length) break;
      const { data: fresh } = await db.from("messages").select("role,content,created_at,metadata").eq("conversation_id", conv.id).order("created_at", { ascending: false }).limit(80);
      turnHistory = normalizeChatHistory(fresh || [], { speakerLabels: Boolean(conv.group_id) });
      turnCursor = fresh?.[0]?.created_at || turnCursor;
      lastSeen = turnCursor > lastSeen ? turnCursor : lastSeen;
      }
      clearInterval(progress);
      clearTimeout(hardStop);
      emit({ id: `${rid}-idle`, type: "session.status_idle", stop_reason: { type: runSignal.aborted ? "interrupted" : failed ? "error" : "end_turn" } });
      clearInterval(beat);

      try { controller.close(); } catch { /* closed */ }
    } });
    return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
  },
} } });
