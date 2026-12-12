/**
 * Signed voice-turn endpoint logic (Phase 4).
 *
 * The LiveKit worker posts each spoken turn here (HMAC-signed, see
 * voiceTurnSign.ts). The server verifies the dispatch identity against real
 * ownership, saves the user's words in the SAME conversation, runs the
 * shared chat-turn builder (same bot/persona/memory/model chain/tools/
 * permissions/cards/background tasks as text chat), saves the reply with
 * its cards in that conversation, and streams back cleaned sentences for
 * the worker to speak. Results therefore appear in chat during the call
 * and stay after it; typing after hang-up continues the same thread.
 *
 * Kinds: "turn" (NDJSON sentence stream), "greeting" (persist the ready-
 * made greeting), "task-poll" (bot task updates to speak/show mid-call),
 * "end" (call minutes + estimated cost metering, fail-soft).
 */
import { z } from "zod";
import { disabledTools } from "@/lib/ceyo/botSkills";
import { normalizeChatHistory } from "@/lib/ceyo/chatHistory";
import { hasInteractiveHandoff } from "@/lib/ceyo/taskOutcome";
import { promiseTimeout } from "@/lib/ceyo/promiseTimeout";
import { redactSecrets } from "@/lib/secrets";
import {
  SpeechSentenceStream,
  approvalSpokenLine,
  cleanForSpeech,
  detailsInChatLine,
  estimateVoiceCostUsd,
  splitSpeechSentences,
} from "./session";
import { deterministicUuid, verifyVoiceTurn, VOICE_TURN_SIGNATURE_HEADER, VOICE_TURN_TIMESTAMP_HEADER } from "./voiceTurnSign";

const identity = {
  callId: z.string().uuid(),
  userId: z.string().uuid(),
  botId: z.string().uuid(),
  conversationId: z.string().uuid(),
  groupId: z.string().uuid().nullable().optional(),
  language: z.string().max(20).default("en"),
};
const bodySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("turn"), ...identity, turnId: z.string().min(8).max(80), transcript: z.string().trim().min(1).max(4000), timeZone: z.string().max(64).optional() }),
  z.object({ kind: z.literal("greeting"), ...identity, text: z.string().trim().min(1).max(600) }),
  z.object({ kind: z.literal("task-poll"), ...identity, since: z.string().max(40) }),
  z.object({
    kind: z.literal("end"), ...identity,
    startedAt: z.string().max(40).optional(),
    durationSeconds: z.number().min(0).max(4 * 3600),
    turns: z.number().int().min(0).max(1000).default(0),
    ttsChars: z.number().int().min(0).max(1_000_000).default(0),
    sttSeconds: z.number().min(0).max(4 * 3600).default(0),
    usage: z.unknown().optional(),
  }),
]);
export type VoiceTurnBody = z.infer<typeof bodySchema>;

/** Spoken cap per turn: beyond this the rest lives in chat (said out loud). */
export const MAX_SPOKEN_CHARS_PER_TURN = 1400;
const TURN_DEADLINE_MS = 12 * 60_000;
const TURN_HARD_TIMEOUT_MS = 13 * 60_000;

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function signingSecret(): Promise<string> {
  const explicit = (process.env.CEYO_VOICE_TURN_SECRET || "").trim();
  if (explicit) return explicit;
  const { getLivekitCredentialsAsync } = await import("./credentials.server");
  const creds = await getLivekitCredentialsAsync().catch(() => null);
  return creds?.apiSecret || "";
}

/** Verify identity against ownership. Returns conv row or an error response. */
async function verifiedConversation(db: any, body: VoiceTurnBody) {
  const { data: conv } = await db.from("conversations").select("id,bot_id,group_id")
    .eq("id", body.conversationId).eq("user_id", body.userId).maybeSingle();
  if (!conv) return { error: json({ error: "Conversation not found for this user" }, 403) };
  if (body.groupId && conv.group_id !== body.groupId) return { error: json({ error: "Group mismatch" }, 403) };
  if (conv.bot_id === body.botId) return { conv };
  // Group call foundation: the speaking bot must be a member of the group.
  if (conv.group_id) {
    const { data: member } = await db.from("bot_group_members").select("bot_id")
      .eq("group_id", conv.group_id).eq("bot_id", body.botId).maybeSingle();
    const { data: grp } = await db.from("bot_groups").select("id,coordinator_id")
      .eq("id", conv.group_id).eq("owner_id", body.userId).maybeSingle();
    if (grp && (member || grp.coordinator_id === body.botId)) return { conv };
  }
  return { error: json({ error: "Bot does not belong to this conversation" }, 403) };
}

export async function handleVoiceTurn(request: Request): Promise<Response> {
  const raw = await request.text().catch(() => "");
  const secret = await signingSecret();
  if (!secret) return json({ error: "Voice turns are not configured" }, 503);
  const ok = verifyVoiceTurn(secret, raw, request.headers.get(VOICE_TURN_TIMESTAMP_HEADER), request.headers.get(VOICE_TURN_SIGNATURE_HEADER));
  if (!ok) return json({ error: "Bad signature" }, 401);
  let parsedJson: unknown = null;
  try { parsedJson = JSON.parse(raw); } catch { /* handled below */ }
  const parsed = bodySchema.safeParse(parsedJson);
  if (!parsed.success) return json({ error: "Invalid voice turn" }, 400);
  const body = parsed.data;
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const verified = await verifiedConversation(db, body);
  if (verified.error) return verified.error;
  const conv = verified.conv;
  const origin = new URL(request.url).origin;

  if (body.kind === "greeting") {
    const id = deterministicUuid(`${body.callId}:greeting`);
    const { error } = await db.from("messages").upsert({
      id, conversation_id: conv.id, user_id: body.userId, bot_id: conv.bot_id,
      role: "assistant", content: body.text,
      metadata: { voiceOrigin: "call", callId: body.callId, greeting: true },
    }, { onConflict: "id", ignoreDuplicates: true });
    if (error) return json({ error: "Could not save greeting" }, 500);
    await db.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", conv.id);
    return json({ ok: true, messageId: id });
  }

  if (body.kind === "task-poll") {
    const { data } = await db.from("messages").select("id,content,created_at,metadata")
      .eq("conversation_id", conv.id).eq("role", "assistant")
      .gt("created_at", body.since).order("created_at").limit(30);
    const updates = (data || [])
      .filter((m: any) => typeof m.metadata?.taskUpdate === "string" && m.content?.trim())
      .slice(-5)
      .map((m: any) => ({
        taskId: String(m.metadata.fromJob || m.id),
        kind: m.metadata.taskUpdate,
        text: String(m.content).slice(0, 600),
        speak: ["waiting", "failed", "completed", "cancelled"].includes(m.metadata.taskUpdate),
        at: m.created_at,
      }));
    return json({ ok: true, updates });
  }

  if (body.kind === "end") {
    const minutes = Math.round((body.durationSeconds / 60) * 100) / 100;
    const estCostUsd = estimateVoiceCostUsd(body.durationSeconds);
    let recorded = false;
    try {
      const { error } = await (db as any).from("voice_call_sessions").upsert({
        id: body.callId, user_id: body.userId, bot_id: body.botId,
        conversation_id: conv.id, group_id: conv.group_id,
        started_at: body.startedAt || null, ended_at: new Date().toISOString(),
        duration_seconds: Math.round(body.durationSeconds), turns: body.turns,
        tts_chars: body.ttsChars, stt_seconds: Math.round(body.sttSeconds),
        est_cost_usd: estCostUsd, language: body.language,
        metadata: { usage: body.usage ?? null, source: "worker" },
      }, { onConflict: "id" });
      recorded = !error;
      if (error) console.warn("[voice-turn] call metering not recorded (apply docs/sql/20261212-voice-phase4.sql):", error.message);
    } catch (error) {
      console.warn("[voice-turn] call metering failed; call unaffected", error);
    }
    return json({ ok: true, minutes, estCostUsd, recorded });
  }

  // ---- kind: turn (NDJSON sentence stream) ----
  const userMessageId = deterministicUuid(`${body.turnId}:user`);
  const assistantId = deterministicUuid(`${body.turnId}:assistant`);
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) => { try { controller.enqueue(encoder.encode(`${JSON.stringify(obj)}\n`)); } catch { /* worker gone; turn still saves */ } };
      let spokenChars = 0;
      let spokenAny = false;
      // Phase 5 group call: sentences carry their speaker so the worker
      // speaks each member in its own voice, one at a time.
      let currentSpeaker = "";
      const speak = (sentence: string, speaker = currentSpeaker) => {
        const clean = cleanForSpeech(sentence);
        if (!clean || spokenChars >= MAX_SPOKEN_CHARS_PER_TURN) return;
        spokenChars += clean.length;
        spokenAny = true;
        send({ type: "sentence", text: clean, ...(speaker ? { speaker } : {}) });
      };
      try {
        // Idempotent replay: this turn already answered (worker retry).
        const { data: existing } = await db.from("messages").select("id,content,metadata")
          .eq("id", assistantId).eq("conversation_id", conv.id).maybeSingle();
        if (existing?.content?.trim() && !(existing.metadata as any)?.in_progress) {
          for (const block of existing.content.split(/\n\n+/)) {
            const m = block.match(/^\[\[speaker:\s*([^\]]+)\]\]\s*/);
            const speaker = m ? m[1].trim() : "";
            for (const sentence of splitSpeechSentences(m ? block.slice(m[0].length) : block)) speak(sentence, speaker);
          }
          send({ type: "final", replay: true, conversationId: conv.id, messageId: assistantId, fullText: existing.content, waiting: false });
          controller.close();
          return;
        }
        // Save the user's spoken words in the same conversation first.
        const { error: userError } = await db.from("messages").upsert({
          id: userMessageId, conversation_id: conv.id, user_id: body.userId, bot_id: conv.bot_id,
          role: "user", content: body.transcript,
          metadata: { voiceOrigin: "call", callId: body.callId, turnId: body.turnId },
        }, { onConflict: "id", ignoreDuplicates: true });
        if (userError) throw new Error(userError.message);
        await db.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", conv.id);

        const { loadChatTurnContext, buildChatTools, registerChatTurnTask, runGroupChatTurn, finalizeChatTurn, VOICE_CALL_GUIDANCE, MemoryUnavailableError } =
          await import("@/lib/ceyo/chatTurn.server");
        let ctx: Awaited<ReturnType<typeof loadChatTurnContext>>;
        try {
          ctx = await loadChatTurnContext(db, { userId: body.userId, conv, timeZone: body.timeZone, extraGuidance: VOICE_CALL_GUIDANCE });
        } catch (error) {
          if (error instanceof MemoryUnavailableError) {
            const line = body.language.startsWith("ar") ? "معلش، مش قادر أوصل لذاكرتي دلوقتي. كلامك اتسجل في الشات، جرّب تاني بعد شوية." : "Sorry, I can't reach my memory right now. Your words are saved in the chat — try again in a bit.";
            speak(line);
            send({ type: "final", conversationId: conv.id, messageId: null, fullText: "", waiting: false, error: "memory_unavailable" });
            controller.close();
            return;
          }
          throw error;
        }
        if (ctx.alreadyRunning) {
          // A reply is already running in this chat: mark the spoken words
          // queued so that run's steering poll folds them into the work in
          // progress (and consumes them) instead of starting a second brain.
          await db.from("messages").update({ metadata: { voiceOrigin: "call", callId: body.callId, turnId: body.turnId, queued: true } })
            .eq("id", userMessageId).eq("user_id", body.userId);
          speak(body.language.startsWith("ar") ? "تمام، سمعتك — هظبط اللي بعمله على كلامك." : "Got it — I'll adjust what I'm doing.");
          send({ type: "final", conversationId: conv.id, messageId: null, fullText: "", waiting: true });
          controller.close();
          return;
        }

        const { runAgentLoop } = await import("@/lib/ceyo/agentLoop.server");
        let appMetadata: Record<string, unknown> = {};
        try {
          const { data: me } = await db.auth.admin.getUserById(body.userId);
          appMetadata = (me?.user?.app_metadata ?? {}) as Record<string, unknown>;
        } catch { /* fact extraction just uses defaults */ }

        const runCtl = new AbortController();
        const startedAt = new Date().toISOString();
        const checkStop = async () => {
          const { data: c } = await db.from("conversations").select("stop_requested_at").eq("id", conv.id).maybeSingle();
          const at = (c as { stop_requested_at?: string | null } | null)?.stop_requested_at;
          if (at && at > startedAt) runCtl.abort();
        };
        let lastSeen = ctx.cursor;
        const poll = async () => {
          await promiseTimeout(checkStop(), 10_000, "stop check timed out").catch(() => undefined);
          const polled = await promiseTimeout(
            (async () => db.from("messages").select("id,content,created_at,metadata").eq("conversation_id", conv.id).eq("role", "user").gt("created_at", lastSeen).order("created_at").limit(50))(),
            20_000, "steering check timed out",
          ).catch((e) => (/timed out/.test((e as Error)?.message || "") ? null : Promise.reject(e)));
          if (!polled) return [];
          const { data, error } = polled;
          if (error) throw new Error(error.message);
          if (data?.length) lastSeen = data[data.length - 1].created_at;
          // Steering (item 2), same as text chat: words sent/typed while
          // work runs (marked queued:true) steer the running work, and
          // are consumed so the queue loop does not answer them again.
          const steerTexts: string[] = [];
          for (const message of data || []) {
            const metadata = message.metadata as Record<string, unknown> | null;
            if (metadata?.queued === true) {
              const consumed = await promiseTimeout(
                (async () => db.from("messages").update({ metadata: { ...metadata, queued: false, steered: true } as never }).eq("id", message.id).eq("user_id", body.userId))(),
                10_000, "steer consume timed out",
              ).catch(() => null);
              if (!consumed || consumed.error) console.warn("[voice-turn] could not mark steered message consumed; queue loop may re-answer it", message.id);
            }
            if (metadata?.deleted_at) continue;
            steerTexts.push(message.content);
          }
          return steerTexts;
        };

        let turnHistory = ctx.history;
        let turnCursor = ctx.cursor;
        let finalText = "";
        let finalWaiting = false;
        let finalMessageId: string | null = null;

        for (let turn = 0; turn < 3; turn++) {
          const rid = turn === 0 ? assistantId : crypto.randomUUID();
          finalMessageId = rid;
          const events: any[] = [];
          const sentences = new SpeechSentenceStream();
          const emit = (e: any) => {
            if (e.type !== "agent.reasoning") events.push(e);
            if (e.type === "agent.message" && Array.isArray(e.parts)) {
              for (const part of e.parts) {
                // Verification drafts are never spoken (Phase 1 rule).
                if (typeof part?.stream_id === "string" && part.stream_id.endsWith("-verify-draft")) continue;
                if (typeof part?.text === "string") {
                  const marker = part.text.match(/\[\[speaker:\s*([^\]]+)\]\]/);
                  if (marker) currentSpeaker = marker[1].trim();
                  for (const sentence of sentences.push(part.text)) speak(sentence);
                }
              }
            }
          };
          await db.from("messages").upsert({
            id: rid, conversation_id: conv.id, user_id: body.userId, bot_id: conv.bot_id,
            role: "assistant", content: "",
            metadata: { in_progress: true, heartbeat: new Date().toISOString(), transcript: [], voiceOrigin: "call", callId: body.callId, turnId: body.turnId },
          }, { onConflict: "id", ignoreDuplicates: true });
          const heartbeat = setInterval(() => {
            void db.from("messages").update({ metadata: { in_progress: true, heartbeat: new Date().toISOString(), transcript: events, voiceOrigin: "call", callId: body.callId, turnId: body.turnId } })
              .eq("id", rid).eq("user_id", body.userId).contains("metadata", { in_progress: true })
              .then(() => undefined, () => undefined);
            void checkStop().catch(() => undefined);
          }, 5000);
          const turnUserText = (() => {
            const last = [...turnHistory].reverse().find((m) => m.role === "user") as { content?: unknown } | undefined;
            return typeof last?.content === "string" ? last.content : body.transcript;
          })();
          const { registry, control, trackedTask } = await registerChatTurnTask({
            db, userId: body.userId, conv, turnUserText, turnCursor, origin, source: "voice",
          });
          const turnSystem = ctx.system + (control.note ? `\n${control.note}` : "");
          let timedOut = false;
          const runWithTimeout = <T>(run: Promise<T>): Promise<T> => {
            let timer: ReturnType<typeof setTimeout> | undefined;
            const timeout = new Promise<never>((_, reject) => {
              timer = setTimeout(() => { timedOut = true; runCtl.abort(); reject(new Error("The task hit the time limit before finishing.")); }, TURN_HARD_TIMEOUT_MS);
            });
            return Promise.race([run, timeout]).finally(() => clearTimeout(timer));
          };
          try {
            const tools = await buildChatTools({
              db, userId: body.userId, conv, bot: ctx.bot, primary: ctx.primary, emit,
              signal: runCtl.signal, poll, origin,
              ...(body.timeZone ? { timeZone: body.timeZone } : {}),
              turnSystem, turnCursor,
            });
            let text: string;
            let turnProvider: { provider: string; model: string } | undefined;
            let memberProviders: { bot_id: string; provider: string; model: string }[] = [];
            if (conv.group_id) {
              const group = await runGroupChatTurn({
                db, userId: body.userId, conv, ctx, rid, turnHistory, emit,
                signal: runCtl.signal, poll, checkStop, origin,
                ...(body.timeZone ? { timeZone: body.timeZone } : {}),
                controlNote: control.note, runWithTimeout,
                deadlineMs: TURN_DEADLINE_MS, maxSteps: 40,
              });
              text = group.text;
              turnProvider = group.turnProvider;
              memberProviders = group.memberProviders;
            } else {
              text = await runWithTimeout(runAgentLoop(turnSystem, turnHistory, emit, runCtl.signal, poll, {
                usageOwner: body.userId, botId: conv.bot_id, conversationId: conv.id,
                disabledTools: disabledTools(ctx.bot?.look), deadlineMs: TURN_DEADLINE_MS,
                chatModel: true, extras: tools, maxSteps: 80, planDb: db,
                contextCheckpoint: ctx.contextCheckpoint,
                onProvider: (info) => { turnProvider = info; },
              }));
            }
            for (const s of sentences.flush()) speak(s);
            if (!text.trim() && !hasInteractiveHandoff(events)) throw new Error("No answer was completed. Please try again.");
            clearInterval(heartbeat);
            const done = await finalizeChatTurn({
              db, userId: body.userId, conv, bot: ctx.bot, rid, text, events,
              turnProvider, memberProviders, registry, trackedTask, turnHistory,
              appMetadata, notify: false,
              extraMetadata: { voiceOrigin: "call", callId: body.callId, turnId: body.turnId },
            });
            finalText = text.trim();
            finalWaiting = done.waiting;
            if (done.waiting && done.waitingDetail === "approval") speak(approvalSpokenLine(body.language));
            else if (!spokenAny) {
              for (const block of text.split(/\n\n+/)) {
                const m = block.match(/^\[\[speaker:\s*([^\]]+)\]\]\s*/);
                for (const sentence of splitSpeechSentences(m ? block.slice(m[0].length) : block)) speak(sentence, m ? m[1].trim() : "");
              }
            }
            const hasCards = events.some((e) => e.type.startsWith("agent.tool"));
            if (hasCards && spokenChars >= MAX_SPOKEN_CHARS_PER_TURN) speak(detailsInChatLine(body.language));
          } catch (error) {
            clearInterval(heartbeat);
            const arabic = /[؀-ۿ]/.test(body.transcript) || body.language.startsWith("ar");
            const note = timedOut
              ? (arabic ? "المهمة خدت وقت طويل أوي ووقفت قبل ما تخلص. تقدمك محفوظ في الشات — قول «كمل» وهكمل." : "That took too long and stopped before finishing. Progress is saved in the chat — say continue and I'll pick it up.")
              : (arabic ? "حصلت مشكلة عندي ومقدرتش أكمل الرد ده. كلامك محفوظ في الشات، جرّب تاني." : "Something went wrong and I couldn't finish that. Your words are saved in the chat — please try again.");
            console.error("[voice-turn] turn failed:", error instanceof Error ? error.message.slice(0, 300) : String(error));
            await db.from("messages").upsert({
              id: rid, conversation_id: conv.id, user_id: body.userId, bot_id: conv.bot_id,
              role: "assistant", content: note,
              metadata: { incomplete: true, transcript: events, voiceOrigin: "call", callId: body.callId, turnId: body.turnId },
            }, { onConflict: "id" }).then(() => undefined, () => undefined);
            if (registry && trackedTask.registered) {
              const { toolLedgerFromEvents } = await import("@/lib/ceyo/taskReliability");
              await registry.updateTrackedTask(db, trackedTask, {
                status: "failed", error: "voice turn failed", result: note,
                toolLog: toolLedgerFromEvents(events as never),
                progress: { phase: "failed", finishedAt: new Date().toISOString() },
              }).catch(() => false);
            }
            if (!spokenAny) speak(note);
            finalText = note;
            break;
          }
          // Messages typed (or queued spoken words) during the turn get
          // their own answer in order, exactly like the chat queue.
          const { data: waiting } = await db.from("messages").select("id").eq("conversation_id", conv.id)
            .eq("role", "user").gt("created_at", turnCursor).contains("metadata", { queued: true }).limit(1);
          if (!waiting?.length) break;
          const { data: fresh } = await db.from("messages").select("role,content,created_at,metadata")
            .eq("conversation_id", conv.id).order("created_at", { ascending: false }).limit(80);
          turnHistory = normalizeChatHistory(fresh || [], { speakerLabels: Boolean(conv.group_id) });
          turnCursor = fresh?.[0]?.created_at || turnCursor;
          lastSeen = turnCursor > lastSeen ? turnCursor : lastSeen;
        }
        send({
          type: "final", conversationId: conv.id, messageId: finalMessageId,
          fullText: redactSecrets(finalText).text, waiting: finalWaiting,
        });
      } catch (error) {
        console.error("[voice-turn] failed:", error instanceof Error ? error.message.slice(0, 300) : String(error));
        const line = body.language.startsWith("ar") ? "معلش، حصلت مشكلة. جرّب تقول تاني." : "Sorry, something went wrong. Please say that again.";
        if (!spokenAny) send({ type: "sentence", text: line });
        send({ type: "final", conversationId: conv.id, messageId: null, fullText: "", waiting: false, error: "turn_failed" });
      } finally {
        try { controller.close(); } catch { /* already closed */ }
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" } });
}
