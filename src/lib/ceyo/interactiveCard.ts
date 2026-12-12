/** @doc Interactive in-chat cards (hotel/product/flight/restaurant/place/generic):
 * one card, many items; "Other" cycles the SAME card in place, actions go
 * back to the bot as structured events. State persists in message metadata
 * (tool result in transcript) + local index per cardId. */
export type InteractiveCardKind = "hotel" | "product" | "flight" | "restaurant" | "place" | "movie" | "music" | "job" | "weather" | "news" | "event" | "form" | "comparison" | "map" | "file" | "quiz" | "poll" | "generic";
export type CardAction = { id: string; label: string; primary?: boolean };
export type CardItem = {
  id: string; title: string; image?: string; rating?: number; reviews?: number;
  price?: string; subtitle?: string; details?: string[]; url?: string;
};
export type QuizQuestion = { question: string; choices: string[]; correct?: number; explain?: string };
export type InteractiveCardData = {
  cardId: string; kind: InteractiveCardKind; title?: string;
  items: CardItem[]; index: number; actions: CardAction[];
  questions?: QuizQuestion[]; // quiz/poll/form: same card steps through them
};
const KINDS = new Set(["hotel","product","flight","restaurant","place","movie","music","job","weather","news","event","form","comparison","map","file","quiz","poll","generic"]);
const https = (v: unknown) => typeof v === "string" && /^https:\/\/[^\s]+$/i.test(v) ? v.slice(0, 2000) : undefined;
const str = (v: unknown, n: number) => typeof v === "string" && v.trim() ? v.trim().slice(0, n) : undefined;

export function sanitizeInteractiveCard(raw: unknown): InteractiveCardData | null {
  const d = raw as Record<string, any>;
  if (!d || !Array.isArray(d.items)) return null;
  const items: CardItem[] = d.items.slice(0, 12).flatMap((it: any, i: number) => {
    const title = str(it?.title ?? it?.name, 160);
    if (!title) return [];
    const rating = Number(it?.rating);
    return [{
      id: str(it?.id, 80) || `item-${i}`, title,
      image: https(it?.image ?? it?.image_url ?? it?.photo),
      rating: Number.isFinite(rating) && rating > 0 ? Math.min(5, rating) : undefined,
      reviews: Number.isFinite(Number(it?.reviews)) && Number(it?.reviews) > 0 ? Math.round(Number(it.reviews)) : undefined,
      price: str(it?.price, 60), subtitle: str(it?.subtitle ?? it?.location ?? it?.address, 200),
      details: Array.isArray(it?.details) ? it.details.map((x: unknown) => str(x, 120)).filter(Boolean).slice(0, 6) as string[] : undefined,
      url: https(it?.url),
    }];
  });
  const questions: QuizQuestion[] = (Array.isArray(d.questions) ? d.questions : []).slice(0, 30).flatMap((q: any) => {
    const question = str(q?.question ?? q?.title, 300);
    const choices = (Array.isArray(q?.choices) ? q.choices : Array.isArray(q?.options) ? q.options : [])
      .map((c: unknown) => str(typeof c === "object" ? (c as any)?.label : c, 160)).filter(Boolean).slice(0, 6) as string[];
    if (!question || choices.length < 2) return [];
    const correct = Number(q?.correct);
    return [{ question, choices, correct: Number.isInteger(correct) && correct >= 0 && correct < choices.length ? correct : undefined, explain: str(q?.explain, 300) }];
  });
  if (!items.length && !questions.length) return null;
  if (!items.length) items.push({ id: "quiz", title: str(d.title, 120) || "Quiz" });
  const actions: CardAction[] = (Array.isArray(d.actions) ? d.actions : [])
    .slice(0, 4).flatMap((a: any) => {
      const id = str(a?.id, 40), label = str(a?.label, 40);
      return id && label && id !== "next" && id !== "prev" ? [{ id, label, primary: a?.primary === true }] : [];
    });
  return {
    cardId: str(d.cardId, 80) || `card-${items[0].id}`,
    kind: KINDS.has(d.kind) ? d.kind : "generic",
    title: str(d.title, 120), items,
    index: Math.min(items.length - 1, Math.max(0, Math.floor(Number(d.index) || 0))),
    actions: actions.length ? actions : [{ id: "book", label: "Book", primary: true }, { id: "details", label: "Details" }],
    questions: questions.length ? questions : undefined,
  };
}
export const nextIndex = (i: number, n: number, dir: 1 | -1) => n < 2 ? 0 : (i + dir + n) % n;
/** Structured event sent to the bot when a card action is tapped. */
export function cardActionMessage(data: InteractiveCardData, actionId: string, item: CardItem, ar: boolean): string {
  return ar
    ? `[كارت ${data.kind}] المستخدم ضغط "${actionId}" على: ${item.title}${item.price ? ` (${item.price})` : ""}${item.url ? ` ${item.url}` : ""}. كمّل من هنا (حجز/شراء يحتاج تأكيد وموافقة قبل أي دفع)، ولو هتحدّث الكارت استخدم show_card بنفس cardId=${data.cardId} عشان يتغيّر في مكانه من غير رد جديد.`
    : `[${data.kind} card] User tapped "${actionId}" on: ${item.title}${item.price ? ` (${item.price})` : ""}${item.url ? ` ${item.url}` : ""}. Continue from here (booking/buying needs confirmation + approval before any payment); to update the card call show_card with the same cardId=${data.cardId} so it changes in place, no new reply.`;
}
