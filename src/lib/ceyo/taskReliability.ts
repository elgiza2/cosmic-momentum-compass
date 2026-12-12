/**
 * Phase 2 — task reliability, pure logic (no DB, no server imports).
 *
 * The rules this module encodes, so every surface (chat, group, Telegram,
 * voice, background slices) behaves the same way:
 *
 * 1. An action request is detected by the SERVER from the user's own words,
 *    never left to the model deciding to register a task. Short immediate
 *    asks stay lightweight: they are recorded, but no extra bot messages
 *    are posted for them.
 * 2. The bot itself updates the user in the same chat: a short natural
 *    message when a long/queued task actually starts, at real milestones
 *    only, and when it finishes, fails, waits, or is cancelled. No step
 *    narration, no theatrics, no repetition (deterministic message ids).
 * 3. A completion claim ("خلصت" / "done") must be backed by the tool
 *    ledger — the record of tools that actually ran and their outcomes.
 *    A claim with no successful evidence is rejected/held, and the final
 *    done / not-done report is built from the ledger, not model memory.
 * 4. Failures are always explicit and in plain words: what happened, a
 *    human reason (never raw codes), and a retry/alternative when one
 *    exists. Nothing fails silently.
 * 5. waiting_user, cancellation and resume are recognised from the user's
 *    reply deterministically; sensitive approvals stay approval cards.
 * 6. A second task while one is running is queued (priority, then FIFO),
 *    never swallowed and never run over the first.
 */
import { looksLikeActionRequest } from "./selfHealing";

export type TaskSource = "chat" | "group" | "telegram" | "xchat" | "voice" | "background" | "routine";
export type TaskKind = "quick" | "long" | "background";
export type TaskUpdateKind =
  | "started" | "milestone" | "queued" | "waiting" | "completed"
  | "completed_partial" | "failed" | "cancelled" | "resumed";

export const isArabicText = (text: string) => /[\u0600-\u06FF]/.test(text || "");
export type TaskLang = "ar" | "en";
export const taskLang = (text: string): TaskLang => (isArabicText(text) ? "ar" : "en");

/* ------------------------------------------------------------------ */
/* 1. Detecting an action request from the user's own words            */
/* ------------------------------------------------------------------ */

const BACKGROUND_ASK =
  /(في الخلفية|خلفية|اقفل التطبيق|هقفل|سيبه شغال|خليه شغال|كمل لوحدك|اشتغل لوحدك|background|close the app|keep working|work on it while)/i;
const LONG_HINT =
  /(بحث شامل|دراسة|تقرير كامل|مشروع|موقع كامل|تطبيق كامل|خطة كاملة|كل|جميع|قائمة كاملة|مقارنة شاملة|حلل كل|راجع كل|full report|deep research|entire|complete (?:plan|website|app|report)|build (?:me )?(?:a|an|the) (?:website|app|store|bot|system))/i;
const URGENT = /(عاجل|ضروري|بسرعة|دلوقتي حالا|حالاً|مستعجل|urgent|asap|right now|immediately)/i;

/** The user is asking to stop/cancel work, in plain words. */
export function looksLikeCancelRequest(text: string): boolean {
  const t = (text || "").trim();
  if (!t || t.length > 120) return false;
  return /^(?:لو سمحت\s*)?(?:وقفها|وقفه|وقف|وقّف|الغيها|الغيه|الغي|إلغي|الغِ|إلغاء|كنسلها|كنسل|بطل|خلاص وقف|وقف المهمة|الغي المهمة|وقف الشغل)(?:\s|$|[.!؟?،,])/.test(t)
    || /^(?:stop|cancel|abort|never ?mind|forget it)\b/i.test(t)
    || /(?:وقف|الغي|إلغي|كنسل)\s+(?:المهمة|الشغل|اللي شغال|ده|دي)/.test(t)
    || /\b(?:stop|cancel)\s+(?:the\s+)?(?:task|job|work|it|that)\b/i.test(t);
}

/** The user explicitly says continue/resume (needed to acknowledge unknown effects). */
export function looksLikeResumeRequest(text: string): boolean {
  const t = (text || "").trim();
  if (!t || t.length > 120) return false;
  return /^(?:كملها|كمله|كمل|كمّل|كمل الشغل|استأنف|استئناف|خلصت|تمام كمل|ايوه كمل|أيوه كمل)(?:\s|$|[.!؟?،,])/.test(t)
    || /^(?:continue|resume|go ahead|carry on|done,? continue)\b/i.test(t);
}

export interface ActionDetection {
  isAction: boolean;
  kind: TaskKind;
  urgent: boolean;
  /** Higher runs first among queued tasks; FIFO breaks ties. */
  priority: number;
  cancel: boolean;
  resume: boolean;
}

/**
 * Server-side detection: is this message asking for something to be DONE?
 * Pure conversation/questions are not tasks. Cancel/resume control
 * messages are flagged separately and never registered as new tasks.
 */
export function detectActionRequest(text: string): ActionDetection {
  const t = (text || "").trim();
  const cancel = looksLikeCancelRequest(t);
  const resume = looksLikeResumeRequest(t);
  const isAction = !cancel && !resume && looksLikeActionRequest(t);
  const kind: TaskKind = BACKGROUND_ASK.test(t) ? "background" : LONG_HINT.test(t) || t.length > 600 ? "long" : "quick";
  const urgent = URGENT.test(t);
  return { isAction, kind, urgent, priority: urgent ? 10 : 0, cancel, resume };
}

/** Queue order: priority first, then oldest first. Never reorders the running task. */
export function compareQueuedTasks(
  a: { priority?: number | null; created_at?: string | null },
  b: { priority?: number | null; created_at?: string | null },
): number {
  const byPriority = (b.priority ?? 0) - (a.priority ?? 0);
  if (byPriority) return byPriority;
  return String(a.created_at ?? "").localeCompare(String(b.created_at ?? ""));
}

/* ------------------------------------------------------------------ */
/* 2. Bot update messages (same chat, short, natural, no narration)    */
/* ------------------------------------------------------------------ */

/**
 * The bot's own short update for a task event, in the user's language.
 * Deliberately plain: what is happening to THEIR thing, never tool/step
 * narration. `detail` refines waiting/failure reasons.
 */
export function botTaskUpdateText(kind: TaskUpdateKind, lang: TaskLang, detail = ""): string {
  const ar = lang === "ar";
  switch (kind) {
    case "started":
      return ar ? "بدأت فيها دلوقتي، وهقولك أول ما أوصل لحاجة مهمة." : "I’ve started on it now — I’ll tell you as soon as there’s something worth reporting.";
    case "milestone":
      return ar ? "تقدمت فيها ولسه مكمل، هبعتلك النتيجة أول ما تخلص." : "Making good progress and still going — I’ll send the result as soon as it’s ready.";
    case "queued":
      return ar
        ? "تمام، دي هتبدأ لوحدها أول ما اللي شغالة تخلص، ومش هتضيع. لو عايز تلغيها قولي «الغيها»."
        : "Got it — this one will start on its own as soon as the current task finishes, it won’t get lost. Say “cancel it” if you want to drop it.";
    case "resumed":
      return ar ? "تمام، بكمل من نفس النقطة اللي وقفت عندها." : "Okay, picking it back up from exactly where it stopped.";
    case "cancelled":
      return ar ? "تمام، وقفتها ومش هكمل فيها. لو عايز نبدأها تاني قولي." : "Done — I’ve stopped it and won’t continue. Tell me if you want to start it again.";
    case "completed":
      return ar ? "خلصت، النتيجة جاهزة فوق." : "All done — the result is ready above.";
    case "completed_partial":
      return ar
        ? "وصلت لحد الوقت/المحاولات المسموح قبل ما تخلص كلها، فبعتلك اللي تم فعلًا فوق ووضحت اللي لسه ناقص. قول «كمل» وهكمل من نفس النقطة."
        : "I hit the time/attempt limit before finishing everything, so I sent what actually got done above and marked what’s left. Say “continue” and I’ll pick up from the same point.";
    case "waiting": {
      if (detail.startsWith("unknown_effect")) {
        return ar
          ? "وقفت قبل ما أكرر خطوة ممكن تكون حصلت فعلًا، عشان ما تحصلش مرتين. راجع النتيجة، ولو تمام قولي «كمل» وهكمل من نفس النقطة، أو «الغيها» وأوقفها خالص."
          : "I paused before repeating a step that may already have happened, so it doesn’t happen twice. Review the result, then say “continue” and I’ll pick up from the same point, or “cancel it” to stop it for good.";
      }
      if (detail === "browser" || detail === "login") {
        return ar
          ? "محتاجك تسجل دخول أو تأكد حاجة بنفسك عشان أكمل. افتح المحادثة وكمل الخطوة، وبعدها قولي «خلصت» وهكمل لوحدي. لو عايز تلغيها قولي «الغيها»."
          : "I need you to sign in or confirm something yourself so I can continue. Open the chat, finish that step, then tell me “done” and I’ll continue on my own. Say “cancel it” to drop it.";
      }
      if (detail === "approval" || detail === "request_integration_action" || detail === "connect_app") {
        return ar
          ? "وقفت عند خطوة محتاجة موافقتك، هتلاقي بطاقة الموافقة في المحادثة. وافق أو ارفض من البطاقة وهكمل على حسب اختيارك، أو قولي «الغيها»."
          : "I stopped at a step that needs your approval — the approval card is in the chat. Approve or decline on the card and I’ll continue accordingly, or say “cancel it”.";
      }
      if (detail === "quota") {
        return ar
          ? "وصلت لحد استخدام النهارده، فهتقف وتكمل لوحدها بكرة من نفس النقطة. لو عايز تلغيها قولي «الغيها»."
          : "I reached today’s usage limit, so this will pause and continue on its own tomorrow from the same point. Say “cancel it” to drop it.";
      }
      return ar
        ? "وقفت ومستني ردك عشان أكمل صح. رد عليا هنا وهكمل من نفس النقطة، أو قولي «الغيها» وأوقفها."
        : "I’ve paused and I’m waiting for your reply so I continue correctly. Answer here and I’ll pick up from the same point, or say “cancel it” to stop it.";
    }
    case "failed":
      return friendlyFailureText(detail, lang);
  }
}

/**
 * Plain-words failure: a human reason, no raw codes/stack/provider text,
 * and a retry/alternative offer. Never silent, never technical.
 */
export function friendlyFailureText(detail: string, lang: TaskLang): string {
  const ar = lang === "ar";
  const d = String(detail || "");
  const reason = /quota|insufficient|402|usage limit|daily/i.test(d)
    ? ar ? "رصيد الاستخدام خلص دلوقتي" : "today’s usage ran out"
    : /429|overloaded|rate/i.test(d)
      ? ar ? "الخدمة مضغوطة دلوقتي" : "the service is overloaded right now"
      : /timeout|timed out|took longer|deadline|time limit/i.test(d)
        ? ar ? "خدت وقت أطول من المسموح ووقفت قبل ما تخلص" : "it took longer than allowed and stopped before finishing"
        : /network|fetch failed|connection|econn|socket/i.test(d)
          ? ar ? "الاتصال وقع في النص" : "the connection dropped midway"
          : /not configured|unavailable|not available/i.test(d)
            ? ar ? "الخدمة اللي محتاجها مش متاحة دلوقتي" : "the service it needs isn’t available right now"
            : ar ? "حصلت مشكلة عندي في النص" : "something went wrong on my side midway";
  return ar
    ? `معلش، دي ما خلصتش: ${reason}. اللي تم فعلًا محفوظ ومش هيتكرر. قول «حاول تاني» وهعيد المحاولة من نفس النقطة، أو قولي طريقة تانية تحب نجربها.`
    : `Sorry, this didn’t finish: ${reason}. Whatever already got done is saved and won’t be repeated. Say “try again” and I’ll retry from the same point, or tell me another way you’d like to try.`;
}

/**
 * Deterministic UUID for a bot task-update message, so posting the same
 * update twice (crash, retry, two ticks) lands as ONE message in the chat.
 */
export function taskUpdateMessageId(jobId: string, kind: string, discriminator = ""): string {
  const input = `${jobId}:${kind}:${discriminator}`;
  // cyrb53 twice with different seeds -> 106 bits, formatted as a UUID.
  const hash = (seed: number) => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < input.length; i++) {
      const ch = input.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return [h2 >>> 0, h1 >>> 0];
  };
  const [a, b] = hash(0);
  const [c, d] = hash(0x9e3779b9);
  const hex = [a, b, c, d].map((n) => n.toString(16).padStart(8, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/* ------------------------------------------------------------------ */
/* 3. Tool ledger + completion gate                                    */
/* ------------------------------------------------------------------ */

export interface ToolRecord {
  name: string;
  status: "ok" | "error";
}

/** Tools that are conversation plumbing, not evidence work happened. */
const NON_EVIDENCE_TOOLS = new Set(["ask_user", "update_plan", "find_tools", "find_skills", "load_skill"]);

/** Build the ledger from loop transcript events (agent.tool_result parts). */
export function toolLedgerFromEvents(events: readonly Record<string, unknown>[]): ToolRecord[] {
  const out: ToolRecord[] = [];
  for (const event of events || []) {
    if (event?.type !== "agent.tool_result") continue;
    const part = event.part as Record<string, unknown> | undefined;
    if (!part || typeof part.tool_name !== "string") continue;
    out.push({ name: part.tool_name, status: part.status === "ok" ? "ok" : "error" });
  }
  return out;
}

/** Human label for a tool, for the done/not-done report. No raw tool names for everyday users. */
const TOOL_LABELS: Record<string, { ar: string; en: string }> = {
  web_search: { ar: "البحث", en: "the search" },
  news_search: { ar: "بحث الأخبار", en: "the news search" },
  read_url: { ar: "قراءة الصفحة", en: "reading the page" },
  browser: { ar: "تصفح الموقع", en: "browsing the site" },
  run_code: { ar: "تشغيل الشغل على الكمبيوتر", en: "running it on the computer" },
  file_editor: { ar: "كتابة الملفات", en: "writing the files" },
  export_file: { ar: "تجهيز الملف", en: "preparing the file" },
  save_file: { ar: "حفظ الملف", en: "saving the file" },
  generate_pdf: { ar: "عمل ملف PDF", en: "making the PDF" },
  generate_image: { ar: "رسم الصورة", en: "drawing the image" },
  publish_website: { ar: "نشر الصفحة", en: "publishing the page" },
  request_integration_action: { ar: "تنفيذ الإجراء في التطبيق المرتبط", en: "the action in the connected app" },
  http_request: { ar: "طلب الخدمة الخارجية", en: "the external service request" },
  send_thing: { ar: "الإرسال", en: "sending" },
  start_background_task: { ar: "حفظ المهمة في الخلفية", en: "saving the background task" },
  show_card: { ar: "تجهيز البطاقة", en: "preparing the card" },
  calculate: { ar: "الحساب", en: "the calculation" },
  remember: { ar: "حفظ المعلومة", en: "saving that" },
  create_routine: { ar: "جدولة التكرار", en: "scheduling it" },
  call_user: { ar: "جدولة المكالمة", en: "scheduling the call" },
};
export function toolLabel(name: string, lang: TaskLang): string {
  return TOOL_LABELS[name]?.[lang] ?? (lang === "ar" ? "جزء من الشغل" : "part of the work");
}

const COMPLETION_CLAIM =
  /(خلصت|خلصتها|تم بنجاح|تم التنفيذ|تم الإرسال|تم النشر|أنجزت|انجزت|بعتها|بعتّه|نشرتها|حجزت|اشتريت|سجلت|جهزت لك|all done|done!|completed|finished|sent it|published|booked|successfully)/i;
const INCOMPLETE_ADMISSION =
  /(لسه|لم يتم|ما خلص|مخلصش|ما تمش|فشل|مقدرتش|ما قدرتش|ناقص|متبقي|not done|not finished|failed|couldn'?t|incomplete|still (?:need|missing|left)|remaining)/i;

export interface CompletionGateResult {
  /** False = the claim must not be delivered as-is (no evidence). */
  allowed: boolean;
  /** Final text to deliver (honest note appended when needed). */
  text: string;
  done: string[];
  notDone: string[];
  reason?: "no_evidence" | "all_failed" | "partial_failure";
}

/**
 * The programmatic gate before "خلصت": the claim is checked against the
 * tool ledger. No successful evidence -> not allowed. Partial failure
 * hidden behind an "all done" -> an honest not-done line from the ledger
 * is appended. Conversation (no action ask, no failures) passes untouched.
 */
export function completionGate(input: {
  text: string;
  ledger: readonly ToolRecord[];
  actionAsk: boolean;
  lang: TaskLang;
}): CompletionGateResult {
  const text = input.text || "";
  const evidence = (input.ledger || []).filter((r) => !NON_EVIDENCE_TOOLS.has(r.name));
  const ok = evidence.filter((r) => r.status === "ok");
  const failed = evidence.filter((r) => r.status === "error");
  const done = [...new Set(ok.map((r) => toolLabel(r.name, input.lang)))];
  const notDone = [...new Set(failed.map((r) => toolLabel(r.name, input.lang)))];
  const claims = COMPLETION_CLAIM.test(text);
  const admits = INCOMPLETE_ADMISSION.test(text);

  if (claims && !admits && ok.length === 0 && (input.actionAsk || evidence.length > 0)) {
    const note = input.lang === "ar"
      ? "استنى، أنا لسه ما نفذتش حاجة فعليًا، فمش هقولك إنها خلصت. قول «كمل» وهعملها دلوقتي قدامك، أو وضحلي لو قصدك حاجة تانية."
      : "Hold on — I haven’t actually done anything yet, so I won’t tell you it’s finished. Say “continue” and I’ll do it right here, or clarify if you meant something else.";
    return {
      allowed: false,
      text: note,
      done,
      notDone,
      reason: evidence.length > 0 ? "all_failed" : "no_evidence",
    };
  }
  if (claims && !admits && failed.length > 0) {
    const note = input.lang === "ar"
      ? `اللي تم فعلًا: ${done.join("، ") || "جزء من الشغل"}. واللي ما تمش: ${notDone.join("، ")} — قول «كمل» وهحاول فيه تاني بطريقة تانية.`
      : `What actually got done: ${done.join(", ") || "part of the work"}. What didn’t: ${notDone.join(", ")} — say “continue” and I’ll try that part another way.`;
    return { allowed: true, text: `${text.trim()}\n\n${note}`, done, notDone, reason: "partial_failure" };
  }
  return { allowed: true, text, done, notDone };
}

/**
 * Done / not-done report built ONLY from the ledger (budget/deadline
 * endings, partial delivery). Never from model memory.
 */
export function ledgerReport(ledger: readonly ToolRecord[], lang: TaskLang): string {
  const evidence = (ledger || []).filter((r) => !NON_EVIDENCE_TOOLS.has(r.name));
  const done = [...new Set(evidence.filter((r) => r.status === "ok").map((r) => toolLabel(r.name, lang)))];
  const notDone = [...new Set(evidence.filter((r) => r.status === "error").map((r) => toolLabel(r.name, lang)))];
  if (lang === "ar") {
    return [
      done.length ? `اللي تم فعلًا: ${done.join("، ")}.` : "لسه ما فيش حاجة تمت فعليًا.",
      notDone.length ? `واللي ما تمش: ${notDone.join("، ")}.` : "",
    ].filter(Boolean).join(" ");
  }
  return [
    done.length ? `What actually got done: ${done.join(", ")}.` : "Nothing has actually been done yet.",
    notDone.length ? `What didn’t: ${notDone.join(", ")}.` : "",
  ].filter(Boolean).join(" ");
}

/* ------------------------------------------------------------------ */
/* 4. Voice task-update packets (interface for the voice phase)        */
/* ------------------------------------------------------------------ */

/**
 * LiveKit data topic carrying bot task updates during a call. The voice
 * worker publishes these; the client speaks/shows the short text and the
 * same text lands in the chat (call follow-up), so a spoken update is
 * never lost. Wiring the worker to live jobs needs owner/bot/conversation
 * identity in the dispatch metadata (voice phase) — the packet contract
 * and the client handling are ready now.
 */
export const TASK_UPDATE_TOPIC = "ceyo-task-updates";

export interface VoiceTaskUpdate {
  type: "ceyo.task_update";
  taskId: string;
  kind: TaskUpdateKind;
  text: string;
  /** True = say it briefly out loud; false = chat only. */
  speak: boolean;
}

export function buildVoiceTaskUpdate(taskId: string, kind: TaskUpdateKind, lang: TaskLang, detail = ""): VoiceTaskUpdate {
  return {
    type: "ceyo.task_update",
    taskId,
    kind,
    text: botTaskUpdateText(kind, lang, detail),
    // Only important moments interrupt a call; milestones stay in chat.
    speak: kind === "waiting" || kind === "failed" || kind === "completed" || kind === "cancelled",
  };
}

export function parseVoiceTaskUpdate(raw: unknown): VoiceTaskUpdate | null {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try { value = JSON.parse(raw); } catch { return null; }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (v.type !== "ceyo.task_update") return null;
  if (typeof v.taskId !== "string" || typeof v.text !== "string" || !v.text.trim()) return null;
  const kinds: TaskUpdateKind[] = ["started", "milestone", "queued", "waiting", "completed", "completed_partial", "failed", "cancelled", "resumed"];
  if (!kinds.includes(v.kind as TaskUpdateKind)) return null;
  return {
    type: "ceyo.task_update",
    taskId: v.taskId,
    kind: v.kind as TaskUpdateKind,
    text: v.text.slice(0, 600),
    speak: v.speak === true,
  };
}
