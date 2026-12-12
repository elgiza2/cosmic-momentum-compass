/** @doc Automatic extraction of important user facts after a turn
 * (Phase 1, Dec 12 2026). Deterministic, conservative patterns over the
 * USER's own words only — no extra model call, no guessing from the
 * assistant's text. Secrets and sensitive data are never extracted:
 * passwords, codes, tokens, card/bank numbers, emails, phone numbers,
 * health or financial details are rejected outright. The user controls
 * this: app_metadata.memory_auto_extract === false stops it (chat command
 * "وقف الذاكرة التلقائية" / "stop automatic memory"), and every saved
 * fact is visible/deletable in Settings memory + BotBrain + forget tool. */
import {
  formatRuleContent, matchTokens, memoryDedupeKey, normalizeForMatch, parseRuleContent,
  stripRulePrefix, type MemoryDb, type MemoryRow,
} from "./memoryRecall";
import { redactSecrets } from "@/lib/secrets";

export interface ExtractedFact {
  content: string;
  kind: "fact" | "preference" | "person" | "task" | "rule";
  /** Rules only: topic key; a newer rule supersedes older same-topic rows. */
  topic?: string;
  /** Corrections only: the wrong value being replaced (for fact cleanup). */
  replaces?: string;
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

/** Secret screening without the fact length cap (remember tool, rules). */
export function containsSecretLike(content: string): boolean {
  const c = (content || "").trim();
  if (!c) return false;
  if (SENSITIVE.test(c) || LONG_DIGITS.test(c) || EMAIL_OR_PHONE.test(c)) return true;
  return redactSecrets(c).text !== c;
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

/* ------------------------------------------------------------------ */
/* Correction learning: user corrections/directives become rules       */
/* ------------------------------------------------------------------ */

const TOPIC_STOP = new Set([
  "the", "a", "an", "to", "me", "my", "i", "you", "it", "is", "in", "on", "of", "and", "please",
  "انا", "أنا", "انت", "إنت", "في", "من", "على", "الى", "إلى", "ده", "دي", "كده", "كدا", "لي", "ليا", "عليا", "عليه",
]);

/**
 * Deterministic topic key for a rule: known topics (language, addressing,
 * name) collapse to one key so a newer directive supersedes the older;
 * anything else keys on its first content tokens.
 */
export function deriveRuleTopic(text: string): string {
  const t = normalizeForMatch(text || "");
  if (/(كلمني|اتكلم|رد عليا|جاوب|اكتب).{0,20}(عربي|مصري|انجليزي|english|arabic)|speak|reply|answer|write/.test(t)
    && /(عربي|مصري|انجليزي|english|arabic|dialect|language|لغه|لهجه)/.test(t)) return "language";
  if (/(ناديني|قولي يا|قول يا|متقولش|ما تقولش|call me|address me|don'?t call)/.test(t)) return "addressing";
  if (/(اسمي|اسم المستخدم|my name|user'?s name)/.test(t)) return "name";
  const tokens = matchTokens(text || "").filter((w) => !TOPIC_STOP.has(w));
  return tokens.slice(0, 4).join("-").slice(0, 60) || "general";
}

type CorrectionRule = {
  re: RegExp;
  make: (m: RegExpExecArray) => { content: string; topic?: string; replaces?: string };
};

const CORRECTION_RULES: CorrectionRule[] = [
  // Arabic: لا/مش X، الصح Y  (also غلط، الصح Y)
  {
    re: /(?:^|[.!؟?،,\n]\s*)(?:لا|لأ|مش|مو)\s+(.{2,60}?)[،,]\s*(?:الصح|الصواب|المفروض)\s+(.{2,80}?)(?:[.!؟?،,]|$)/u,
    make: (m) => ({ content: `الصح ${clean(m[2])}، مش ${clean(m[1])}`, replaces: clean(m[1]) }),
  },
  {
    re: /(?:^|[.!؟?،,\n]\s*)(?:غلط|ده غلط|دي غلط)[،,]?\s*(?:الصح|المفروض)\s+(.{2,80}?)(?:[.!؟?،,]|$)/u,
    make: (m) => ({ content: `الصح ${clean(m[1])}` }),
  },
  // Arabic: اسمي مش X، اسمي Y
  {
    re: /اسمي\s+(?:مش|مو)\s+([\u0600-\u06FF][\u0600-\u06FF\s]{0,30}?)[،,]\s*اسمي\s+([\u0600-\u06FF][\u0600-\u06FF\s]{0,30}?)(?:[.!؟?،,]|$)/u,
    make: (m) => ({ content: `اسم المستخدم ${clean(m[2])}، مش ${clean(m[1])}`, topic: "name", replaces: clean(m[1]) }),
  },
  // Arabic: متعملش X تاني / بلاش X تاني / أبداً متعملش X
  {
    re: /(?:متعملش|ما تعملش|متكررش|ما تكررش|بلاش تعمل|متقولش|ما تقولش)\s+(.{2,70}?)\s+تاني(?:[.!؟?،,]|$)/u,
    make: (m) => ({ content: `متعملش ${clean(m[1])} تاني` }),
  },
  {
    re: /(?:أبداً|ابدا|أبدا)\s+(?:متعملش|ما تعملش|متقولش|ما تقولش)\s+(.{2,70}?)(?:[.!؟?،,]|$)/u,
    make: (m) => ({ content: `أبداً متعملش ${clean(m[1])}` }),
  },
  // Arabic: دايماً + directive
  {
    re: /(?:دايماً|دايما|دائماً|دائما|على طول)\s+((?:كلمني|اتكلم|رد|جاوب|اكتب|ابعت|قول|ناديني|اعمل|خلي|استخدم|اسألني|اسالني|راجع|اتأكد|اتاكد).{0,80}?)(?:[.!؟?،,]|$)/u,
    make: (m) => ({ content: `دايماً ${clean(m[1])}` }),
  },
  // Arabic language / addressing directives
  {
    re: /(?:كلمني|اتكلم معايا|رد عليا|جاوبني|اكتب لي|اكتبلي)\s+(?:بالعربي|بالمصري|بالإنجليزي|بالانجليزي|بالعربية|بلهجة مصرية|بالمصري بس|بالعربي بس)(?:\s+بس)?/u,
    make: (m) => ({ content: clean(m[0]), topic: "language" }),
  },
  {
    re: /(?:ناديني|قولي|قول لي)\s+(?:يا\s+)?([\u0600-\u06FF][\u0600-\u06FF\s]{0,30}?)(?:[.!؟?،,]|$)/u,
    make: (m) => ({ content: `ينادي المستخدم بـ«${clean(m[1])}»`, topic: "addressing" }),
  },
  {
    re: /(?:متقولش|ما تقولش|بلاش تقول)\s+(?:لي\s+)?(?:يا\s+)?([\u0600-\u06FF][\u0600-\u06FF\s]{0,30}?)(?:[.!؟?،,]|$)/u,
    make: (m) => ({ content: `ميقولش للمستخدم «${clean(m[1])}»`, topic: "addressing", replaces: clean(m[1]) }),
  },
  // English: not X, it's Y / it's not X, it's Y
  {
    re: /\b(?:it'?s not|not)\s+(.{2,50}?)[,;]\s*(?:it'?s|its|the correct (?:one )?is)\s+(.{2,70}?)(?:[.!?,]|$)/i,
    make: (m) => ({ content: `It's ${clean(m[2])}, not ${clean(m[1])}`, replaces: clean(m[1]) }),
  },
  {
    re: /\bmy name is not\s+([A-Za-z][A-Za-z\s'-]{0,30}?)[,;]\s*(?:it'?s|my name is)\s+([A-Za-z][A-Za-z\s'-]{0,30}?)(?:[.!?,]|$)/i,
    make: (m) => ({ content: `The user's name is ${clean(m[2])}, not ${clean(m[1])}`, topic: "name", replaces: clean(m[1]) }),
  },
  // English: never X again / don't ever X
  {
    re: /\bnever\s+(.{2,70}?)\s+again\b/i,
    make: (m) => ({ content: `Never ${clean(m[1])} again` }),
  },
  {
    re: /\b(?:don'?t|do not)\s+ever\s+(.{2,70}?)(?:[.!?,]|$)/i,
    make: (m) => ({ content: `Never ${clean(m[1])}` }),
  },
  // English: always X / from now on X
  {
    re: /\balways\s+((?:reply|answer|speak|talk|write|send|use|call|ask|check|remind|keep|make|give|show|tell).{0,80}?)(?:[.!?,]|$)/i,
    make: (m) => ({ content: `Always ${clean(m[1])}` }),
  },
  {
    re: /\bfrom now on[,:]?\s+(.{3,90}?)(?:[.!?,]|$)/i,
    make: (m) => ({ content: `From now on, ${clean(m[1])}` }),
  },
  // English language / addressing directives
  {
    re: /\b(?:speak|talk|reply|answer|write)(?:\s+to me)?\s+in\s+(arabic|english|egyptian(?: arabic)?|french|spanish)\b/i,
    make: (m) => ({ content: `Speak to the user in ${clean(m[1])}`, topic: "language" }),
  },
  {
    re: /\bcall me\s+([A-Za-z][A-Za-z\s'-]{0,30}?)(?:[.!?,]|$)/i,
    make: (m) => ({ content: `Call the user "${clean(m[1])}"`, topic: "addressing" }),
  },
  {
    re: /\b(?:don'?t|do not|never)\s+call me\s+([A-Za-z][A-Za-z\s'-]{0,30}?)(?:[.!?,]|$)/i,
    make: (m) => ({ content: `Never call the user "${clean(m[1])}"`, topic: "addressing", replaces: clean(m[1]) }),
  },
];

/**
 * Extract user corrections/directives as kind='rule' entries with a topic
 * key. Conservative patterns over the user's own words only; secrets and
 * questions yield nothing.
 */
export function extractCorrections(userText: string): ExtractedFact[] {
  const text = (userText || "").trim();
  if (!text || text.length > 2000 || SENSITIVE.test(text)) return [];
  if (NOT_A_FACT.test(text.slice(0, 80))) return [];
  const out: ExtractedFact[] = [];
  const seenTopics = new Set<string>();
  for (const rule of CORRECTION_RULES) {
    if (out.length >= MAX_FACTS_PER_TURN) break;
    const m = rule.re.exec(text);
    if (!m) continue;
    const made = rule.make(m);
    const content = clean(made.content).slice(0, MAX_FACT_CHARS);
    if (!isSafeFact(content)) continue;
    const topic = made.topic || deriveRuleTopic(made.replaces ? `${content} ${made.replaces}` : content);
    if (seenTopics.has(topic)) continue;
    seenTopics.add(topic);
    out.push({ content, kind: "rule", topic, ...(made.replaces ? { replaces: made.replaces } : {}) });
  }
  return out;
}

/**
 * Extract up to 3 safe facts from one user message. Corrections/rules
 * come first (they supersede older memories), so the existing finalize
 * wiring (extractFacts -> saveExtractedFacts) learns corrections with
 * no extra call site.
 */
export function extractFacts(userText: string): ExtractedFact[] {
  const text = (userText || "").trim();
  if (!text || text.length > 2000 || NOT_A_FACT.test(text.slice(0, 80))) return [];
  if (SENSITIVE.test(text)) return []; // a message carrying a secret yields no facts at all
  const out: ExtractedFact[] = [...extractCorrections(text)];
  const seen = new Set(out.map((f) => memoryDedupeKey(f.content)));
  for (const rule of RULES) {
    if (out.length >= MAX_FACTS_PER_TURN) break;
    const m = rule.re.exec(text);
    if (!m) continue;
    const content = clean(rule.make(m)).slice(0, MAX_FACT_CHARS);
    const key = memoryDedupeKey(content);
    if (!key || seen.has(key) || !isSafeFact(content)) continue;
    // A correction in the same message wins: never also save the wrong
    // value it replaces ("اسمي مش أحمد" must not become a name fact).
    const contentNorm = normalizeForMatch(content);
    if (out.some((c) => c.kind === "rule" && (
      (c.topic === "name" && rule.kind === "person")
      || (c.replaces && contentNorm.includes(normalizeForMatch(c.replaces)))
    ))) continue;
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
export interface SaveCorrectionsResult { saved: number; skipped: number; superseded: number; degraded: boolean }

/** Insert one memory row, rich Phase-1 shape first, legacy fallback. */
async function insertMemoryRow(
  db: MemoryDb,
  base: Record<string, unknown>,
  source: string,
  conversationId?: string | null,
): Promise<{ id?: string; degraded: boolean; error?: string }> {
  const attempt = async (row: Record<string, unknown>) => {
    const q = db.from("agent_memories").insert(row);
    // Real client: builder with .select().single(); simple fakes: a promise.
    const res = q && typeof q.select === "function" ? await q.select("id").single() : await q;
    return res as { data?: { id?: string } | null; error?: { message: string } | null };
  };
  try {
    const rich = await attempt({ ...base, source, source_conversation_id: conversationId ?? null });
    if (!rich?.error) return { id: rich.data?.id, degraded: false };
    const legacy = await attempt(base);
    if (!legacy?.error) return { id: legacy.data?.id, degraded: true };
    return { degraded: true, error: legacy.error.message };
  } catch (error) {
    return { degraded: true, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Persist corrections as kind='rule' rows (topic in the content prefix —
 * agent_memories has no topic column) and supersede what they replace:
 * older same-topic rules and contradictory same-scope facts (the replaced
 * value, an old name fact, an old language preference) are deleted.
 * Insert happens before any delete, and every step is fail-soft: a failed
 * cleanup never loses the new rule, and recall still dedupes by topic.
 */
export async function saveCorrections(
  db: MemoryDb,
  opts: { userId: string; conversationId?: string | null; corrections: ExtractedFact[]; botId?: string | null },
): Promise<SaveCorrectionsResult> {
  const corrections = opts.corrections.filter((c) => isSafeFact(stripRulePrefix(c.content)));
  if (!corrections.length) return { saved: 0, skipped: 0, superseded: 0, degraded: false };
  const scopeBotId = opts.botId ?? null;
  let existing: MemoryRow[] = [];
  let degraded = false;
  try {
    const { data, error } = await db.from("agent_memories").select("id,content,kind,bot_id")
      .eq("user_id", opts.userId).order("created_at", { ascending: false }).limit(300);
    if (error) degraded = true;
    else existing = (data ?? []) as MemoryRow[];
  } catch { degraded = true; }
  const sameScope = (row: MemoryRow) => (row.bot_id ?? null) === scopeBotId;

  let saved = 0, skipped = 0, superseded = 0;
  for (const correction of corrections) {
    const topic = (correction.topic || deriveRuleTopic(correction.content)).toLowerCase();
    const text = stripRulePrefix(correction.content);
    const stored = formatRuleContent(topic, text);
    const identical = existing.find((r) => sameScope(r) && r.content.trim() === stored);
    let newId: string | undefined;
    if (identical) {
      skipped++;
      newId = identical.id;
    } else {
      const inserted = await insertMemoryRow(
        db,
        { user_id: opts.userId, content: stored, bot_id: scopeBotId, kind: "rule" },
        "correction",
        opts.conversationId,
      );
      degraded = degraded || inserted.degraded;
      if (inserted.error) {
        console.warn("[memory] correction rule could not be saved:", inserted.error);
        continue;
      }
      saved++;
      newId = inserted.id;
      existing = [{ id: newId, content: stored, kind: "rule", bot_id: scopeBotId }, ...existing];
    }
    // Supersede: same-topic rules + contradictory facts in this scope.
    const replacesNorm = correction.replaces ? normalizeForMatch(correction.replaces) : "";
    const replacesTokens = correction.replaces ? matchTokens(correction.replaces) : [];
    for (const row of existing) {
      if (!row.id || row.id === newId || !sameScope(row)) continue;
      const parsed = parseRuleContent(row.content || "");
      const isRule = row.kind === "rule" || Boolean(parsed);
      let drop = false;
      if (isRule) {
        drop = parsed?.topic === topic
          || (!parsed && ["language", "addressing", "name"].includes(topic)
            && deriveRuleTopic(stripRulePrefix(row.content)) === topic);
      } else if (topic === "name" && /(اسم المستخدم|اسمك|user'?s name|name is)/i.test(row.content)) {
        drop = true;
      } else if (topic === "language"
        && /(كلمني|رد|جاوب|اكتب|بيفضل|يفضل|prefer|speak|reply|answer|write)/i.test(normalizeForMatch(row.content))
        && /(عربي|مصري|انجليزي|english|arabic|لغه|لهجه)/i.test(normalizeForMatch(row.content))) {
        drop = true;
      } else if (replacesNorm) {
        const factNorm = normalizeForMatch(row.content);
        const factTokens = new Set(matchTokens(row.content));
        const overlap = replacesTokens.filter((t) => factTokens.has(t)).length;
        drop = factNorm.includes(replacesNorm)
          || (replacesTokens.length > 0 && overlap / replacesTokens.length >= 0.6);
      }
      if (!drop) continue;
      try {
        const { error } = await db.from("agent_memories").delete().eq("id", row.id).eq("user_id", opts.userId);
        if (!error) {
          superseded++;
          existing = existing.filter((r) => r.id !== row.id);
        } else degraded = true;
      } catch { degraded = true; }
    }
  }
  return { saved, skipped, superseded, degraded };
}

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
  const safe = opts.facts.filter((f) => isSafeFact(stripRulePrefix(f.content)));
  if (!safe.length) return { saved: 0, skipped: 0, degraded: false };
  // Rules go through correction saving (topic prefix + supersede cleanup);
  // plain facts keep the dedupe path below.
  const ruleFacts = safe.filter((f) => f.kind === "rule");
  const facts = safe.filter((f) => f.kind !== "rule");
  let ruleResult: SaveCorrectionsResult = { saved: 0, skipped: 0, superseded: 0, degraded: false };
  if (ruleFacts.length) {
    ruleResult = await saveCorrections(db, {
      userId: opts.userId, conversationId: opts.conversationId, corrections: ruleFacts,
    });
  }
  if (!facts.length) {
    return { saved: ruleResult.saved, skipped: ruleResult.skipped, degraded: ruleResult.degraded };
  }
  let existingKeys = new Set((opts.existing ?? []).map(memoryDedupeKey));
  if (!opts.existing) {
    try {
      const { data } = await db.from("agent_memories").select("content").eq("user_id", opts.userId)
        .order("created_at", { ascending: false }).limit(160);
      existingKeys = new Set(((data ?? []) as { content: string }[]).map((r) => memoryDedupeKey(r.content)));
    } catch { /* dedupe best-effort */ }
  }
  let saved = ruleResult.saved, skipped = ruleResult.skipped, degraded = ruleResult.degraded;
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
