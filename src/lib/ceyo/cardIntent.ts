/** @doc Card intent enforcement: hotel/comparison/quiz-style requests MUST
 * end in a show_card tool call, never a static markdown table or a text
 * quiz (live failure Dec 12: bot compared Cairo hotels in a clipped table
 * and wrote quiz questions as plain text). Pure helpers, unit-tested. */
import { sanitizeInteractiveCard, type InteractiveCardData, type InteractiveCardKind } from "./interactiveCard";

export type CardIntent = { kind: InteractiveCardKind; needsSearch: boolean };

const RULES: { kind: InteractiveCardKind; needsSearch: boolean; re: RegExp }[] = [
  // Quiz first: "اعمل اختبار" must never fall through to generic rules.
  { kind: "quiz", needsSearch: false, re: /(اختبار|امتحان|كويز|quiz|test me|أسئلة\s*(اختيار|متعدد)|multiple[\s-]?choice)/i },
  { kind: "poll", needsSearch: false, re: /(استطلاع|تصويت|poll|vote on)/i },
  { kind: "hotel", needsSearch: true, re: /(فندق|فنادق|hotel|hotels|إقامة|resort|منتجع)/i },
  { kind: "flight", needsSearch: true, re: /(طيران|رحلة طيران|تذكرة طيران|flight|flights|airline)/i },
  { kind: "restaurant", needsSearch: true, re: /(مطعم|مطاعم|restaurant|أكل|اكل|food delivery|وجبة)/i },
  { kind: "product", needsSearch: true, re: /(اشتري|شراء|منتج|منتجات|تسوق|shopping|buy|product|products|سعر\s+\S+\s+في)/i },
  { kind: "job", needsSearch: true, re: /(وظيفة|وظائف|شغلانة|jobs?|hiring)/i },
  { kind: "movie", needsSearch: true, re: /(فيلم|أفلام|افلام|movie|movies|مسلسل)/i },
  { kind: "place", needsSearch: true, re: /(أماكن|اماكن|places to|كافيه|cafe|قهوة)/i },
  { kind: "comparison", needsSearch: true, re: /(قارن|مقارنة|compare|comparison|\bvs\.?\b|أفضل\s+\d|احسن\s+\d|best\s+\d|top\s+\d)/i },
];

/** Detect a request that must be answered with an interactive card. */
export function detectCardIntent(text: string): CardIntent | null {
  const t = (text || "").trim();
  if (!t || t.length > 2000) return null;
  // Card action events already carry their own instruction.
  if (/^\[(كارت|hotel|flight|product|restaurant|place|movie|music|job|weather|news|event|form|comparison|map|file|quiz|poll|generic)/.test(t)) return null;
  for (const r of RULES) if (r.re.test(t)) return { kind: r.kind, needsSearch: r.needsSearch };
  return null;
}

/** Per-step system directive injected while a card is still owed. */
export function cardDirective(intent: CardIntent): string {
  const quiz = intent.kind === "quiz" || intent.kind === "poll";
  return `\n\nCARD REQUIRED: this request MUST be answered with the show_card tool (kind="${intent.kind}"). ` +
    (quiz
      ? `Call show_card with kind="${intent.kind}", items=[{title:"Quiz"}], questions=[{question, choices[3-4], correct (0-based index), explain}] — the card steps through questions, marks correct/wrong and shows the score. NEVER write questions/choices as plain text.`
      : `${intent.needsSearch ? "Search first for real options (web_search/read_url), then " : ""}call show_card with ALL options as items (title, image, rating, price, details, url — only verified fields, never invent). NEVER present options as a markdown table or a numbered/bulleted list.`) +
    ` After the card, your text reply is ONE short line only. A final answer without show_card will be rejected and retried.`;
}

/** True when a draft final answer is the static fallback we must reject. */
export function looksLikeStaticCardAnswer(text: string, intent: CardIntent): boolean {
  const t = text || "";
  if (!t.trim()) return false;
  const tableRows = t.split("\n").filter((l) => /^\s*\|.+\|\s*$/.test(l)).length;
  if (tableRows >= 3) return true;
  if (intent.kind === "quiz" || intent.kind === "poll") {
    const choices = t.split("\n").filter((l) => /^\s*(?:[-*•]\s*)?(?:[أبجده]|[A-Da-d]|\d+)\s*[).\-:]\s+\S/.test(l)).length;
    if (choices >= 3 || /[؟?]\s*$/.test(t.trim()) && choices >= 2) return true;
    return true; // any text final for a quiz request is wrong; card or nothing
  }
  const listItems = t.split("\n").filter((l) => /^\s*(?:\d+[).\-]|[-*•])\s+\*{0,2}\S/.test(l)).length;
  return listItems >= 3;
}

const clean = (s: string) => s.replace(/\*\*/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim();

/** Last-resort rescue: turn a markdown comparison table into a real card. */
export function cardFromMarkdownTable(text: string, kind: InteractiveCardKind): InteractiveCardData | null {
  const rows = (text || "").split("\n").map((l) => l.trim()).filter((l) => /^\|.+\|$/.test(l))
    .map((l) => l.slice(1, -1).split("|").map(clean))
    .filter((cells) => cells.some(Boolean) && !cells.every((c) => /^:?-{2,}:?$/.test(c)));
  if (rows.length < 3) return null; // header + >=2 options
  const [header, ...body] = rows;
  const items = body.slice(0, 12).map((cells, i) => {
    const details = cells.slice(1).map((c, j) => (header[j + 1] && c ? `${header[j + 1]}: ${c}` : c)).filter(Boolean);
    const price = cells.find((c) => /(\$|€|£|جنيه|EGP|USD|ريال|درهم)\s?[\d,]+|[\d,]+\s?(\$|€|£|جنيه|EGP|USD|ريال|درهم)/.test(c));
    const ratingCell = cells.find((c) => /^[0-5](\.\d)?\s*(\/\s*5|★|⭐)?$/.test(c));
    return { id: `item-${i}`, title: cells[0], price, rating: ratingCell ? parseFloat(ratingCell) : undefined, details };
  }).filter((it) => it.title);
  if (items.length < 2) return null;
  return sanitizeInteractiveCard({ cardId: `card-${kind}-${items[0].title}`.slice(0, 80), kind, items, actions: [{ id: "book", label: "Book", primary: true }, { id: "details", label: "Details" }] });
}

/** Last-resort rescue: turn a text quiz into a quiz card. */
export function cardFromQuizText(text: string): InteractiveCardData | null {
  const lines = (text || "").split("\n").map((l) => l.trim()).filter(Boolean);
  const questions: { question: string; choices: string[] }[] = [];
  let cur: { question: string; choices: string[] } | null = null;
  for (const line of lines) {
    const choice = line.match(/^(?:[-*•]\s*)?(?:[أبجده]|[A-Da-d])\s*[).\-:]\s*(.+)$/);
    const q = line.match(/^(?:\d+\s*[).\-:]\s*)?(.+[؟?])\s*$/);
    if (choice && cur) cur.choices.push(clean(choice[1]));
    else if (q) { if (cur && cur.choices.length >= 2) questions.push(cur); cur = { question: clean(q[1]), choices: [] }; }
  }
  if (cur && cur.choices.length >= 2) questions.push(cur);
  if (!questions.length) return null;
  return sanitizeInteractiveCard({ cardId: "card-quiz-rescue", kind: "quiz", title: "Quiz", items: [{ title: "Quiz" }], questions, actions: [{ id: "start", label: "Start", primary: true }] });
}
