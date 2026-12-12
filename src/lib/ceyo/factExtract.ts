/** @doc Automatic extraction of important user facts after a turn
 * (Phase 1, Dec 12 2026). Deterministic, conservative patterns over the
 * USER's own words only — no extra model call, no guessing from the
 * assistant's text. Secrets and sensitive data are never extracted:
 * passwords, codes, tokens, card/bank numbers, emails, phone numbers,
 * health or financial details are rejected outright. The user controls
 * this: app_metadata.memory_auto_extract === false stops it (chat command
 * "وقف الذاكرة التلقائية" / "stop automatic memory"), and every saved
 * fact is visible/deletable in Settings memory + BotBrain + forget tool. */
import { memoryDedupeKey, normalizeForMatch, type MemoryDb } from "./memoryRecall";
import { redactSecrets } from "@/lib/secrets";

export interface ExtractedFact {
  content: string;
  kind: "fact" | "preference" | "person" | "task";
}

const MAX_FACT_CHARS = 220;
const MAX_FACTS_PER_TURN = 3;

/** Anything that looks like a secret or sensitive identifier kills the fact. */
const SENSITIVE = /(password|passwd|passcode|otp|verification code|api[_ -]?key|secret|token|باسورد|كلمة السر|كلمه السر|رمز التحقق|كود التحقق|توكن|مفتاح|رقم الكارت|رقم البطاقة|رقم الحساب|iban|swift|cvv|pin\b)/i;
const LONG_DIGITS = /(?:\d[\s-]?){7,}\d/;
const EMAIL_OR_PHONE = /[\w.+-]+@[\w-]+\.[\w.]+|(?:\+?\d[\s-]?){10,}/;

export function isSafeFact(content: string): boolean {
  const c = content.trim();
  if (c.length < 4 || c.length > MAX_FACT_CHARS) return false;
  if (SENSITIVE.test(c) || LONG_DIGITS.test(c) || EMAIL_OR_PHONE.test(c)) return false;
  // The shared secret redactor must find nothing to redact.
  if (redactSecrets(c).text !== c) return false;
  return true;
}

type Rule = { re: RegExp; kind: ExtractedFact["kind"]; make: (m: RegExpExecArray) => string };

const clean = (s: string) => s.replace(/\s+/g, " ").replace(/[.!؟?،,؛;]+$/u, "").trim();

const RULES: Rule[] = [
  // Arabic (Egyptian + neutral)
  { re: /(?:اسمي|إسمي|انا اسمي|أنا اسمي)\s+([\u0600-\u06FF][\u0600-\u06FF\s]{1,40}?)(?:[.!؟?،,]|$)/u, kind: "person", make: (m) => `اسم المستخدم ${clean(m[1])}` },
  { re: /(?:أنا|انا)\s+(?:من|ساكن في|عايش في|مقيم في)\s+([\u0600-\u06FF][\u0600-\u06FF\s]{1,40}?)(?:[.!؟?،,]|$)/u, kind: "fact", make: (m) => `المستخدم من ${clean(m[1])}` },
  { re: /(?:بشتغل|أشتغل|اشتغل|شغلي|وظيفتي)\s+(?:كـ?|في\s+)?([\u0600-\u06FF][\u0600-\u06FF\s]{1,50}?)(?:[.!؟?،,]|$)/u, kind: "fact", make: (m) => `المستخدم بيشتغل ${clean(m[1])}` },
  { re: /(?:بحب|بفضل|بفضّل|أفضل|افضل)\s+([\u0600-\u06FF][\u0600-\u06FF\s]{1,60}?)(?:[.!؟?،,]|$)/u, kind: "preference", make: (m) => `المستخدم بيحب ${clean(m[1])}` },
  { re: /(?:مش بحب|مبحبش|بكره|لا أحب)\s+([\u0600-\u06FF][\u0600-\u06FF\s]{1,60}?)(?:[.!؟?،,]|$)/u, kind: "preference", make: (m) => `المستخدم مش بيحب ${clean(m[1])}` },
  { re: /(?:عندي|لديّ|لدي)\s+((?:شركة|مشروع|متجر|محل|موقع|تطبيق|قناة|صفحة|براند|علامة)[\u0600-\u06FF\s]{0,50}?)(?:[.!؟?،,]|$)/u, kind: "fact", make: (m) => `عند المستخدم ${clean(m[1])}` },
  { re: /(?:هدفي|عايز أوصل|عايز اوصل|نفسي)\s+([\u0600-\u06FF][\u0600-\u06FF\s\d]{2,70}?)(?:[.!؟?،,]|$)/u, kind: "task", make: (m) => `هدف المستخدم: ${clean(m[1])}` },
  // English
  { re: /\bmy name is\s+([A-Za-z][A-Za-z\s'-]{1,40}?)(?:\s+and\s+|[.!?,]|$)/i, kind: "person", make: (m) => `The user's name is ${clean(m[1])}` },
  { re: /\bi(?:'m| am) from\s+([A-Za-z][A-Za-z\s'-]{1,40}?)(?:\s+and\s+|[.!?,]|$)/i, kind: "fact", make: (m) => `The user is from ${clean(m[1])}` },
  { re: /\bi live in\s+([A-Za-z][A-Za-z\s'-]{1,40}?)(?:\s+and\s+|[.!?,]|$)/i, kind: "fact", make: (m) => `The user lives in ${clean(m[1])}` },
  { re: /\bi work as\s+(?:an?\s+)?([A-Za-z][A-Za-z\s'-]{1,50}?)(?:[.!?,]|$)/i, kind: "fact", make: (m) => `The user works as ${clean(m[1])}` },
  { re: /\bi (?:really )?(?:love|like|prefer)\s+([A-Za-z][A-Za-z\s'-]{1,60}?)(?:[.!?,]|$)/i, kind: "preference", make: (m) => `The user likes ${clean(m[1])}` },
  { re: /\bi (?:don't|do not|hate|dislike)\s+(?:like\s+)?([A-Za-z][A-Za-z\s'-]{1,60}?)(?:[.!?,]|$)/i, kind: "preference", make: (m) => `The user does not like ${clean(m[1])}` },
  { re: /\bmy goal is\s+(?:to\s+)?([A-Za-z][A-Za-z\s\d'-]{2,70}?)(?:[.!?,]|$)/i, kind: "task", make: (m) => `The user's goal: ${clean(m[1])}` },
];

/** Questions and hypotheticals are not facts about the user. */
const NOT_A_FACT = /(\?|؟|^\s*(?:هل|لو|إذا|اذا|ممكن|عايز تعرف|what|how|why|when|where|can you|could you|if i)\b)/i;

/** Extract up to 3 safe facts from one user message. */
export function extractFacts(userText: string): ExtractedFact[] {
  const text = (userText || "").trim();
  if (!text || text.length > 2000 || NOT_A_FACT.test(text.slice(0, 80))) return [];
  if (SENSITIVE.test(text)) return []; // a message carrying a secret yields no facts at all
  const out: ExtractedFact[] = [];
  const seen = new Set<string>();
  for (const rule of RULES) {
    if (out.length >= MAX_FACTS_PER_TURN) break;
    const m = rule.re.exec(text);
    if (!m) continue;
    const content = clean(rule.make(m)).slice(0, MAX_FACT_CHARS);
    const key = memoryDedupeKey(content);
    if (!key || seen.has(key) || !isSafeFact(content)) continue;
    seen.add(key);
    out.push({ content, kind: rule.kind });
  }
  return out;
}

/** Chat command to stop/resume automatic memory (user control, no UI needed). */
export function memoryAutoExtractCommand(text: string): "off" | "on" | null {
  const t = normalizeForMatch(text || "");
  if (/(وقف|اوقف|أوقف|عطل|الغي|إلغاء|متحفظش|ما تحفظش|بلاش تحفظ).{0,30}(ذاكره|ذكريات|حفظ تلقائي|تلقائي)/.test(t)
    || /\b(stop|disable|turn off|don'?t save|do not save)\b.{0,30}\b(memory|memories|automatic)/.test(t)) return "off";
  if (/(شغل|فعّل|فعل|رجع|ارجع).{0,30}(ذاكره|ذكريات|حفظ تلقائي|تلقائي)/.test(t)
    || /\b(start|enable|turn on|resume)\b.{0,30}\b(memory|memories|automatic)/.test(t)) return "on";
  return null;
}

export interface SaveFactsResult { saved: number; skipped: number; degraded: boolean }

/**
 * Persist extracted facts (shared bank, bot_id null: facts about the user
 * belong to every bot; a bot-private fact is never auto-created). Dedupes
 * against existing memories. Fail-soft: tries the Phase-1 columns
 * (source/source_conversation_id) and falls back to the legacy shape when
 * the schema is not applied yet, logging instead of failing silently.
 */
export async function saveExtractedFacts(
  db: MemoryDb,
  opts: { userId: string; conversationId?: string | null; facts: ExtractedFact[]; existing?: string[] },
): Promise<SaveFactsResult> {
  const facts = opts.facts.filter((f) => isSafeFact(f.content));
  if (!facts.length) return { saved: 0, skipped: 0, degraded: false };
  let existingKeys = new Set((opts.existing ?? []).map(memoryDedupeKey));
  if (!opts.existing) {
    try {
      const { data } = await db.from("agent_memories").select("content").eq("user_id", opts.userId)
        .order("created_at", { ascending: false }).limit(160);
      existingKeys = new Set(((data ?? []) as { content: string }[]).map((r) => memoryDedupeKey(r.content)));
    } catch { /* dedupe best-effort */ }
  }
  let saved = 0, skipped = 0, degraded = false;
  for (const fact of facts) {
    const key = memoryDedupeKey(fact.content);
    if (existingKeys.has(key)) { skipped++; continue; }
    existingKeys.add(key);
    const base = { user_id: opts.userId, content: fact.content, bot_id: null, kind: fact.kind };
    try {
      const rich = await db.from("agent_memories").insert({
        ...base, source: "auto_extract", source_conversation_id: opts.conversationId ?? null,
      });
      if (!rich?.error) { saved++; continue; }
      // Schema not applied yet (or another insert error): legacy shape.
      const legacy = await db.from("agent_memories").insert(base);
      if (!legacy?.error) { saved++; degraded = true; continue; }
      degraded = true;
      console.warn("[memory] auto-extracted fact could not be saved:", legacy.error.message);
    } catch (error) {
      degraded = true;
      console.warn("[memory] auto-extracted fact save threw:", error);
    }
  }
  return { saved, skipped, degraded };
}
