/** Shared LiveKit voice-session facts: agent name, Inference models, dispatch metadata. */
import type { Voice } from "@/lib/audio/voiceSchema";

export const LIVEKIT_AGENT_NAME = "ceyo-voice-agent";

/**
 * LiveKit Inference models for the voice agent pipeline. No per-provider keys.
 * TTS is cartesia/sonic-3.6: the installed @livekit/agents SDK types it
 * (`CartesiaModels`) and LiveKit's TTS docs list it with Arabic + Urdu +
 * every product language except fa/sw (sonic-3.5 also lacks fr/it/ur).
 * fa/sw run on inworld/inworld-tts-2, whose docs list fa (fa-IR) and sw
 * (sw-KE) as Tier-2 cross-lingual synthesis — Cartesia's library has no
 * native fa/sw voice, so those two are honest cross-lingual, never a
 * different language's native voice pretending.
 */
export const LIVEKIT_STT_MODEL = "deepgram/nova-3";
export const LIVEKIT_STT_LANGUAGE = "multi";
export const LIVEKIT_LLM_MODEL = "openai/gpt-4o-mini";
export const LIVEKIT_LLM_FALLBACK_MODEL = "google/gemini-2.5-flash";
export const LIVEKIT_TTS_MODEL = "cartesia/sonic-3.6";
export const LIVEKIT_TTS_FALLBACK_MODEL = "inworld/inworld-tts-2";
/** Languages sonic-3.6 cannot speak; these use the Inworld model directly. */
export const LIVEKIT_TTS_INWORLD_LANGUAGES: ReadonlySet<string> = new Set(["fa", "sw"]);
/** The voice every bot falls back to when none is stored (same default as the old call path). */
export const LIVEKIT_DEFAULT_VOICE_ID = "a0e99841-438c-4a64-b679-ae501e7d6091";

/** One live call per user; the token endpoint refuses a second room. */
export const MAX_CONCURRENT_CALLS_PER_USER = 1;
/** Hard call-length ceiling (seconds). The worker says goodbye and hangs up. */
export const MAX_CALL_SECONDS = 30 * 60;
/** Join-token lifetime: long enough to join + reconnect once, never hours. */
export const CALL_TOKEN_TTL = "30m";

/**
 * Rough per-minute cost estimate for metering metadata ONLY (minutes are
 * measured exactly; money is an estimate to verify against LiveKit billing).
 * STT + TTS + agent minutes on LiveKit Inference, USD.
 */
export const VOICE_COST_ESTIMATE_USD_PER_MINUTE = 0.03;
export function estimateVoiceCostUsd(durationSeconds: number): number {
  const minutes = Math.max(0, durationSeconds) / 60;
  return Math.round(minutes * VOICE_COST_ESTIMATE_USD_PER_MINUTE * 10_000) / 10_000;
}

/**
 * Data the token endpoint embeds in the agent dispatch. Phase 4: identity
 * only — user/bot/conversation/group ids the SERVER verified against the
 * caller's ownership. Persona instructions and voice choice are resolved
 * server-side (chat turn builder / stored bot voice), never supplied by the
 * client. `agentName`/`reason` are display/greeting data only.
 */
export type LivekitCallMetadata = {
  v: 2;
  userId: string;
  botId: string;
  conversationId: string;
  groupId: string;
  callId: string;
  agentName: string;
  reason: string;
  voiceId: string;
  /** Inference TTS model for this call (sonic-3.6, or inworld-tts-2 for fa/sw). */
  ttsModel: string;
  language: string;
  /** Signed voice-turn endpoint the worker posts each turn to ("" = fallback). */
  turnUrl: string;
  maxSeconds: number;
  /** Legacy pre-phase-4 dispatch field; new dispatches never set it. */
  agentPrompt: string;
  /** Phase 5 group call: every member's own resolved voice, server-side.
   * Empty for one-to-one calls. The worker speaks each member's sentences
   * in that member's voice, one at a time. */
  members: { botId: string; name: string; voiceId: string; ttsModel: string }[];
};

export function parseDispatchMetadata(raw: string): LivekitCallMetadata {
  let parsed: unknown = null;
  try { parsed = JSON.parse(raw); } catch { /* fall through to defaults */ }
  const o = (parsed && typeof parsed === "object" ? parsed : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const language = str(o.language) || "en";
  const maxSeconds = typeof o.maxSeconds === "number" && o.maxSeconds > 0 ? Math.min(o.maxSeconds, MAX_CALL_SECONDS) : MAX_CALL_SECONDS;
  return {
    v: 2,
    userId: str(o.userId),
    botId: str(o.botId),
    conversationId: str(o.conversationId),
    groupId: str(o.groupId),
    callId: str(o.callId),
    agentName: str(o.agentName),
    reason: str(o.reason),
    voiceId: str(o.voiceId),
    ttsModel: str(o.ttsModel) || (LIVEKIT_TTS_INWORLD_LANGUAGES.has(language.slice(0, 2).toLowerCase()) ? LIVEKIT_TTS_FALLBACK_MODEL : LIVEKIT_TTS_MODEL),
    language,
    turnUrl: str(o.turnUrl),
    maxSeconds,
    agentPrompt: str(o.agentPrompt),
    members: Array.isArray(o.members)
      ? o.members.filter((m): m is Record<string, unknown> => Boolean(m) && typeof m === "object")
          .slice(0, 8)
          .map((m) => ({ botId: str(m.botId), name: str(m.name), voiceId: str(m.voiceId), ttsModel: str(m.ttsModel) }))
          .filter((m) => m.botId && m.name)
      : [],
  };
}

/** True when the dispatch carries a server-verified identity the turn endpoint can trust. */
export function hasCallIdentity(meta: LivekitCallMetadata): boolean {
  return Boolean(meta.userId && meta.botId && meta.conversationId && meta.callId);
}

/** LiveKit Inference TTS model string for a stored Cartesia voice id. */
export function ttsModelForVoice(voiceId: string): string {
  const id = voiceId.trim() || LIVEKIT_DEFAULT_VOICE_ID;
  return `${LIVEKIT_TTS_MODEL}:${id}`;
}

/**
 * Ready-made spoken greeting per product language — said instantly with
 * `session.say`, no LLM generation, so the bot speaks the moment it joins.
 * Friend tone, one short line. Unknown languages fall back to English only
 * when the call language itself is unknown (never for a known language).
 */
const GREETINGS: Record<string, string> = {
  ar: "أهلًا! أنا معاك، قولي أقدر أساعدك في إيه؟",
  en: "Hey! I'm here — what can I do for you?",
  fr: "Salut ! Je suis là, dis-moi ce que je peux faire pour toi.",
  de: "Hey! Ich bin da — was kann ich für dich tun?",
  es: "¡Hola! Aquí estoy, dime en qué te ayudo.",
  pt: "Oi! Estou aqui, me conta como posso ajudar.",
  it: "Ciao! Sono qui, dimmi come posso aiutarti.",
  nl: "Hoi! Ik ben er — waar kan ik je mee helpen?",
  pl: "Cześć! Jestem, powiedz, w czym mogę pomóc.",
  tr: "Selam! Buradayım, sana nasıl yardım edebilirim?",
  ru: "Привет! Я здесь, скажи, чем могу помочь.",
  uk: "Привіт! Я тут, скажи, чим можу допомогти.",
  hi: "हाय! मैं यहाँ हूँ, बताओ मैं तुम्हारी क्या मदद करूँ?",
  bn: "হাই! আমি আছি, বলো কীভাবে সাহায্য করতে পারি।",
  id: "Hai! Aku di sini, bilang aja mau dibantu apa.",
  ms: "Hai! Saya di sini, beritahu saya apa yang boleh saya bantu.",
  vi: "Chào bạn! Mình ở đây, bạn cần mình giúp gì?",
  th: "สวัสดี! ฉันอยู่ตรงนี้ บอกมาเลยว่าอยากให้ช่วยอะไร",
  ja: "やあ！ここにいるよ、何を手伝おうか？",
  ko: "안녕! 나 여기 있어, 뭘 도와줄까?",
  zh: "嗨！我在这儿，说吧，想让我帮你做什么？",
  fa: "سلام! من اینجام، بگو چطور می‌تونم کمکت کنم؟",
  ur: "ہیلو! میں یہاں ہوں، بتاؤ میں تمہاری کیا مدد کروں؟",
  sw: "Habari! Niko hapa, niambie nikusaidie nini.",
  sv: "Hej! Jag är här — vad kan jag hjälpa dig med?",
};

export function callGreeting(language: string, reason = ""): string {
  const lang = (language || "en").slice(0, 2).toLowerCase();
  const base = GREETINGS[lang] || GREETINGS.en;
  const cleanReason = cleanForSpeech(reason).slice(0, 300);
  if (!cleanReason) return base;
  // Bot-placed call: greet, then say why, in the same ready-made breath.
  const hello = base.split(/[.!؟?]/)[0].trim();
  return `${hello}! ${cleanReason}`;
}

/** Short spoken line when a sensitive approval/payment card lands in chat. */
export function approvalSpokenLine(language: string): string {
  const lang = (language || "en").slice(0, 2).toLowerCase();
  if (lang === "ar") return "محتاج موافقتك على حاجة، بص على الشات ودوس موافقة لو تمام.";
  return "I need your approval on something — check the chat and tap approve if it looks right.";
}

/** Short spoken line when the full answer (cards/links/files) is in the chat. */
export function detailsInChatLine(language: string): string {
  const lang = (language || "en").slice(0, 2).toLowerCase();
  if (lang === "ar") return "التفاصيل كلها في الشات.";
  return "All the details are in the chat.";
}

/**
 * Clean reply text before it is spoken: links, markdown, lists, code,
 * tables, emoji and markup are never read aloud. The full original stays
 * in the chat; only the spoken copy is cleaned.
 */
export function cleanForSpeech(text: string): string {
  let out = String(text || "");
  out = out.replace(/```[\s\S]*?```/g, " "); // code fences
  out = out.replace(/```ui[\s\S]*?(?:```|$)/g, " ");
  out = out.replace(/\[\[speaker:[^\]]*\]\]/g, " ");
  out = out.replace(/!\[[^\]]*\]\([^)]*\)/g, " "); // images
  out = out.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1"); // links keep their label
  out = out.replace(/https?:\/\/\S+/g, " "); // bare URLs
  out = out.replace(/www\.\S+/g, " ");
  out = out.replace(/^\s*\|.*\|\s*$/gm, " "); // table rows
  out = out.replace(/^\s*[-*_]{3,}\s*$/gm, " "); // rules
  out = out.replace(/^\s{0,3}#{1,6}\s+/gm, ""); // headings
  out = out.replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, ""); // list markers
  out = out.replace(/^\s*>\s?/gm, ""); // quotes
  out = out.replace(/`([^`]+)`/g, "$1"); // inline code
  out = out.replace(/(\*\*|__)(.*?)\1/g, "$2");
  out = out.replace(/(\*|_)(.*?)\1/g, "$2");
  out = out.replace(/~~(.*?)~~/g, "$1");
  out = out.replace(/<[^>]+>/g, " "); // html tags
  out = out.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, " "); // emoji
  out = out.replace(/[#*_~`>|]/g, " ");
  out = out.replace(/\s*\n\s*/g, " ");
  out = out.replace(/\s{2,}/g, " ").trim();
  out = out.replace(/\s+([.!؟?،,;:])/g, "$1");
  return out;
}

/**
 * Split cleaned text into speakable sentences for streamed TTS: the first
 * sentence can be spoken while the rest is still being generated/cleaned.
 */
export function splitSpeechSentences(text: string): string[] {
  const clean = cleanForSpeech(text);
  if (!clean) return [];
  const parts = clean.match(/[^.!؟?…]+[.!؟?…]+["»”']?\s*|[^.!؟?…]+$/g) || [clean];
  const out: string[] = [];
  for (const part of parts) {
    const s = part.trim();
    if (!s) continue;
    // Very long sentences chunk at commas so TTS starts sooner.
    if (s.length <= 220) { out.push(s); continue; }
    let buf = "";
    for (const piece of s.split(/(?<=[،,;:])\s+/)) {
      if ((buf + " " + piece).trim().length > 220 && buf) { out.push(buf.trim()); buf = piece; }
      else buf = buf ? `${buf} ${piece}` : piece;
    }
    if (buf.trim()) out.push(buf.trim());
  }
  return out;
}

/**
 * Incremental sentence extractor for streamed reply deltas: feed chunks,
 * get complete sentences back as soon as they close. `flush()` returns the
 * tail. Code fences are swallowed whole (never spoken).
 */
export class SpeechSentenceStream {
  private buffer = "";
  private inFence = false;
  private fenceTail = "";

  push(chunk: string): string[] {
    let text = this.fenceTail + chunk;
    this.fenceTail = "";
    // Hold a possible partial fence marker at the end.
    const partial = text.match(/`{1,2}$/);
    if (partial && !this.inFence) { this.fenceTail = partial[0]; text = text.slice(0, -partial[0].length); }
    let visible = "";
    let i = 0;
    while (i < text.length) {
      const fenceAt = text.indexOf("```", i);
      if (fenceAt === -1) { if (!this.inFence) visible += text.slice(i); break; }
      if (!this.inFence) visible += text.slice(i, fenceAt);
      this.inFence = !this.inFence;
      i = fenceAt + 3;
      if (this.inFence) {
        // Skip the fence info string (```ui, ```json, ...).
        const nl = text.indexOf("\n", i);
        i = nl === -1 ? text.length : nl + 1;
      }
    }
    this.buffer += visible;
    return this.drain(false);
  }

  flush(): string[] {
    this.fenceTail = "";
    return this.drain(true);
  }

  private drain(final: boolean): string[] {
    const out: string[] = [];
    for (;;) {
      const match = this.buffer.match(/^[\s\S]*?[.!؟?…]+["»”']?(?=\s|$)/);
      if (!match || (!final && match[0].length >= this.buffer.length)) break;
      const sentence = cleanForSpeech(match[0]);
      this.buffer = this.buffer.slice(match[0].length);
      if (sentence) out.push(sentence);
      if (this.buffer.length < 2) break;
    }
    if (final) {
      const tail = cleanForSpeech(this.buffer);
      this.buffer = "";
      if (tail) out.push(tail);
    } else if (this.buffer.length > 400) {
      // No sentence end for a long stretch: speak what we have so far.
      const cut = this.buffer.lastIndexOf(" ", 400);
      if (cut > 80) {
        const sentence = cleanForSpeech(this.buffer.slice(0, cut));
        this.buffer = this.buffer.slice(cut + 1);
        if (sentence) out.push(sentence);
      }
    }
    return out;
  }
}

/**
 * Fallback spoken-call instructions, used ONLY when the signed voice-turn
 * endpoint is not configured/reachable: plain conversation, honestly no
 * tools/memory/chat access. The normal path never uses this — the server
 * chat turn builder owns persona, memory and tools.
 */
export function buildCallInstructions(meta: Pick<LivekitCallMetadata, "agentName" | "agentPrompt" | "reason" | "language">): string {
  const language = (meta.language || "en").slice(0, 2).toLowerCase();
  return [
    `You are ${meta.agentName || "the assistant"}, talking with the user on a live phone call.`,
    meta.agentPrompt ? `Your persona and instructions:\n${meta.agentPrompt.slice(0, 6000)}` : "",
    meta.reason
      ? `You placed this call yourself. Reason for calling: ${meta.reason}\nThe greeting already said why; continue from there.`
      : "The greeting was already spoken; continue the conversation naturally.",
    `Start in ${language === "ar" ? "Egyptian Arabic" : `the user's language (${language})`}. Always answer in the exact language and dialect the user is speaking in their latest words; if they switch language, switch with them.`,
    `Current date and time (Cairo): ${new Date().toLocaleString("en-GB", { timeZone: "Africa/Cairo", dateStyle: "full", timeStyle: "short" })}.`,
    "Right now you cannot use tools, browse, send messages, or see the chat. If the user asks for work like that, say plainly that you can't do it on this call right now and they can ask in the chat — never pretend you did it.",
    "Talk like a friend, not an announcer: short plain sentences, one to three at a time, no markdown, lists, emojis, links or code.",
  ].filter(Boolean).join("\n\n");
}

/** Plain-text extraction for a ChatMessage-style item (used for call turns). */
export function chatMessageText(item: { content?: unknown }): string {
  const content = item.content;
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const c of content) {
    if (typeof c === "string") { parts.push(c); continue; }
    if (c && typeof c === "object") {
      const o = c as { text?: unknown; transcript?: unknown };
      if (typeof o.text === "string") parts.push(o.text);
      else if (typeof o.transcript === "string") parts.push(o.transcript);
    }
  }
  return parts.join(" ").trim();
}

export type { Voice };

/**
 * Sequential group speech (Phase 5): sentences are spoken one at a time, in
 * arrival order, each in its speaker's voice. A user interruption (abort)
 * stops the queue — nothing queued behind the interruption is spoken.
 * Pure queue logic; the worker injects the real say().
 */
export function createSpeakerQueue(
  speak: (text: string, speaker: string) => Promise<void>,
  signal?: AbortSignal,
) {
  let chain: Promise<void> = Promise.resolve();
  let spoken = 0;
  return {
    push(text: string, speaker: string) {
      chain = chain.then(async () => {
        if (signal?.aborted || !text.trim()) return;
        await speak(text, speaker);
        spoken++;
      }).catch(() => undefined);
      return chain;
    },
    async drain() { await chain; return spoken; },
    get spoken() { return spoken; },
  };
}
