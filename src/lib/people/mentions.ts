/** Bots that a message addresses with @Name (case-insensitive, Arabic names supported). */
export function mentionedBots<T extends { name: string }>(text: string, bots: T[]): T[] {
  const lower = text.toLowerCase();
  return bots.filter((b) => lower.includes(`@${b.name.toLowerCase()}`));
}

/** Most bots that answer one people-group message, to bound cost and noise. */
export const MAX_GROUP_REPLIES = 3;

const norm = (v: string) => v.toLowerCase().replace(/[إأآ]/g, "ا").replace(/ة/g, "ه").replace(/\s+/g, " ").trim();
const GREETING_WORDS = new Set(["hi","hello","hey","yo","hola","bonjour","سلام","السلام","عليكم","اهلا","هاي","صباح","مساء","الخير","ازيك","ازيكم","عامل","عاملين","ايه","شكرا","تمام","اوك","يا","جماعه","all","thanks","thank","you","ok","okay","👍","❤️","😂"]);
const isGreeting = (t: string) => { const words = t.replace(/[!؟?.,،]/g, " ").split(" ").filter(Boolean); return words.length > 0 && words.length <= 5 && words.every((w) => GREETING_WORDS.has(w)); };
const ASK = /[؟?]|\b(please|can you|could you|help|what|why|how|when|where|who|which|tell|show|find|search|write|plan|summarize|translate)\b|ممكن|ساعد|ايه|إيه|ازاي|إزاي|ليه|امتى|فين|مين|اكتب|ابحث|دور|لخص|ترجم|قول|قولي|اعمل|جهز|راجع|حل|اشرح|يعني ايه|رأيك|رايك/i;
const EVERYONE = /يا جماعه|يا جماعة|كلكم|حد يعرف|anyone|everyone|all of you|guys/i;

/** Does this message actually need a bot reply? Plain chat between people
 * does not wake every bot (Phase 5): greetings get ONE voice, questions /
 * requests get a bounded few, statements get none unless mentioned. */
export function peopleReplyNeed(text: string): "none" | "greeting" | "ask" | "everyone" {
  const t = norm(text);
  if (!t) return "none";
  if (isGreeting(t)) return "greeting";
  if (EVERYONE.test(t)) return "everyone";
  if (ASK.test(text)) return "ask";
  return "none";
}

export type PeopleReplyPlan<T> = { bots: T[]; need: ReturnType<typeof peopleReplyNeed> | "mentioned" };

/**
 * Who replies in a people group (Phase 5):
 * - @mention: exactly those bots (cap 3).
 * - greeting: ONE bot, rotating by seed so it is not always the same voice.
 * - question/request: up to 2 bots. "anyone/everyone": up to 3.
 * - plain statement between people: no bot replies.
 * A chosen bot may still PASS; the server filters it out.
 */
export function planPeopleReplies<T extends { name: string }>(text: string, bots: T[], seed = 0): PeopleReplyPlan<T> {
  const named = mentionedBots(text, bots);
  if (named.length) return { bots: named.slice(0, MAX_GROUP_REPLIES), need: "mentioned" };
  const need = peopleReplyNeed(text);
  if (!bots.length || need === "none") return { bots: [], need };
  const start = Math.abs(seed) % bots.length;
  const rotated = [...bots.slice(start), ...bots.slice(0, start)];
  const cap = need === "greeting" ? 1 : need === "everyone" ? MAX_GROUP_REPLIES : 2;
  return { bots: rotated.slice(0, cap), need };
}

/** Back-compat wrapper: bounded, need-based (no longer "every bot answers"). */
export function botsToAnswer<T extends { name: string }>(text: string, bots: T[]): T[] {
  return planPeopleReplies(text, bots).bots;
}

/** Requests for someone's private data must never be answered in front of
 * the whole group: the bot redirects to a one-to-one chat instead. */
const SENSITIVE = /password|passcode|otp|verification code|bank|card number|cvc|my email|my inbox|my messages|my files|my documents|my vault|my address|my phone|كلمه السر|كلمة السر|باسورد|كود التحقق|حسابي البنكي|رقم الكارت|ايميلي|إيميلي|رسايلي|رسائلي|ملفاتي|عنواني|رقم تليفوني|رقم موبايلي|محفظتي/i;
export function asksSensitiveData(text: string): boolean {
  return SENSITIVE.test(text ?? "");
}

export type Person = { id: string; username: string | null; displayName: string | null };
/** A name that tells members apart even when two people share a display name. */
export function personLabel(members: Person[], id: string | null) {
  const p = members.find((x) => x.id === id);
  if (!p) return "Member";
  const handle = p.username ? `@${p.username}` : "";
  return p.displayName ? (handle ? `${p.displayName} (${handle})` : p.displayName) : handle || "Member";
}
