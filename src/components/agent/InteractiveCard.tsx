/** @doc Rich interactive card in chat: image/title/rating/price + actions.
 * "Other" swaps the item inside the SAME card (animated, dots), no new reply. */
import { useEffect, useState } from "react";
import { Star, MapPin, ChevronLeft, ChevronRight, RefreshCw, BedDouble, ShoppingBag, Plane, UtensilsCrossed, Sparkles, Clapperboard, Music, Briefcase, CloudSun, Newspaper, CalendarDays, ListChecks, Scale, Map, FileText, GraduationCap, BarChart3, Check, X, RotateCcw, Trophy } from "lucide-react";
import { nextIndex, type InteractiveCardData } from "@/lib/ceyo/interactiveCard";

const ICONS = { hotel: BedDouble, product: ShoppingBag, flight: Plane, restaurant: UtensilsCrossed, place: MapPin, movie: Clapperboard, music: Music, job: Briefcase, weather: CloudSun, news: Newspaper, event: CalendarDays, form: ListChecks, comparison: Scale, map: Map, file: FileText, quiz: GraduationCap, poll: BarChart3, generic: Sparkles } as const;
const OTHER: Record<string, [string, string]> = {
  hotel: ["Another hotel", "فندق غيره"], product: ["Another one", "غيره"], flight: ["Another flight", "رحلة غيرها"],
  restaurant: ["Another place", "مكان غيره"], place: ["Another place", "مكان غيره"], movie: ["Another movie", "فيلم غيره"],
  music: ["Another track", "أغنية غيرها"], job: ["Another job", "شغلانة غيرها"], weather: ["Another day", "يوم غيره"],
  news: ["Another story", "خبر غيره"], event: ["Another event", "ميعاد غيره"], form: ["Another option", "اختيار غيره"],
  comparison: ["Another one", "غيره"], quiz: ["Next question", "السؤال اللي بعده"], poll: ["Next", "اللي بعده"], map: ["Another place", "مكان غيره"], file: ["Another file", "ملف غيره"], generic: ["Another one", "غيره"],
};
const storeKey = (id: string) => `ceyo-card-index:${id}`;


/* Quiz / poll / form: tap an answer → SAME card shows correct/wrong, then
 * next question, score progress, final result + restart. No new reply. */
function QuizCard({ data, ar, onAction }: { data: InteractiveCardData; ar: boolean; onAction: Props["onAction"] }) {
  const qs = data.questions!;
  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [answers, setAnswers] = useState<string[]>([]);
  const done = step >= qs.length;
  const q = qs[Math.min(step, qs.length - 1)];
  const isPoll = data.kind === "poll" || q.correct === undefined;
  const pick = (i: number) => {
    if (picked !== null) return;
    setPicked(i);
    if (!isPoll && i === q.correct) setScore((v) => v + 1);
    setAnswers((a) => [...a, q.choices[i]]);
  };
  const next = () => { setPicked(null); setStep((v) => v + 1); };
  const restart = () => { setStep(0); setPicked(null); setScore(0); setAnswers([]); };
  useEffect(() => { if (done) onAction("quiz_done", { id: data.cardId, title: `${data.title || "Quiz"}: ${score}/${qs.length} — ${answers.join(" | ")}` }, data); }, [done]); // eslint-disable-line
  return (
    <div className="icard ag-fade-in" data-kind={data.kind}>
      <div className="icard__body" key={done ? "done" : step}>
        <div className="icard__quizhead">
          <span>{data.title || (ar ? "اختبار" : "Quiz")}</span>
          <span>{done ? (ar ? "النتيجة" : "Result") : `${step + 1}/${qs.length}`}{!isPoll && !done ? ` · ${ar ? "نقاط" : "Score"} ${score}` : ""}</span>
        </div>
        <div className="icard__progress"><span style={{ width: `${(Math.min(step + (picked !== null ? 1 : 0), qs.length) / qs.length) * 100}%` }} /></div>
        {done ? (
          <div className="icard__result">
            <Trophy size={40} color="#ec4899" />
            <div className="icard__title">{isPoll ? (ar ? "شكرًا! اتسجلت إجاباتك" : "Thanks! Answers saved") : `${score}/${qs.length}`}</div>
            {!isPoll && <p>{score === qs.length ? (ar ? "كله صح، برافو!" : "Perfect score!") : score >= qs.length / 2 ? (ar ? "كويس جدًا" : "Well done") : (ar ? "حاول تاني وهتتحسن" : "Try again, you'll improve")}</p>}
            <button type="button" className="icard__btn icard__btn--primary" onClick={restart}><RotateCcw size={15} />{ar ? "ابدأ من الأول" : "Restart"}</button>
          </div>
        ) : (
          <>
            <div className="icard__title" dir="auto" style={{ marginTop: 12 }}>{q.question}</div>
            <div className="icard__choices">
              {q.choices.map((c, i) => {
                const state = picked === null ? "" : isPoll ? (i === picked ? "picked" : "") : i === q.correct ? "right" : i === picked ? "wrong" : "";
                return (
                  <button key={i} type="button" className="icard__choice" data-state={state || undefined} disabled={picked !== null} onClick={() => pick(i)}>
                    <span dir="auto">{c}</span>
                    {state === "right" && <Check size={17} />}{state === "wrong" && <X size={17} />}
                  </button>
                );
              })}
            </div>
            {picked !== null && q.explain && <p className="icard__explain" dir="auto">{q.explain}</p>}
            {picked !== null && (
              <button type="button" className="icard__btn icard__btn--primary" style={{ width: "100%", marginTop: 12 }} onClick={next}>
                {step + 1 >= qs.length ? (ar ? "شوف النتيجة" : "See result") : (ar ? "السؤال اللي بعده" : "Next question")}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
type Props = { data: InteractiveCardData; ar: boolean; onAction: (actionId: string, item: InteractiveCardData["items"][number], data: InteractiveCardData) => void };

export function InteractiveCard({ data, ar, onAction }: {
  data: InteractiveCardData; ar: boolean;
  onAction: (actionId: string, item: InteractiveCardData["items"][number], data: InteractiveCardData) => void;
}) {
  const [index, setIndex] = useState(() => {
    try { const v = Number(localStorage.getItem(storeKey(data.cardId))); if (Number.isFinite(v) && data.items[v]) return v; } catch { /* private mode */ }
    return data.index;
  });
  const [dir, setDir] = useState<1 | -1>(1);
  const [imgOk, setImgOk] = useState(true);
  useEffect(() => { setImgOk(true); try { localStorage.setItem(storeKey(data.cardId), String(index)); } catch { /* ignore */ } }, [index, data.cardId]);
  // Bot updated the same cardId in place → follow its index/items.
  useEffect(() => { setIndex((i) => (data.items[i] ? i : data.index)); }, [data.items, data.index]);
  if (data.questions?.length) return <QuizCard data={data} ar={ar} onAction={onAction} />;
  const item = data.items[index] ?? data.items[0];
  const Icon = ICONS[data.kind];
  const move = (d: 1 | -1) => { setDir(d); setIndex((i) => nextIndex(i, data.items.length, d)); };
  const stars = item.rating ? Math.round(item.rating) : 0;
  return (
    <div className="icard ag-fade-in" data-kind={data.kind}>
      <div className="icard__media" key={item.id} data-dir={dir}>
        {item.image && imgOk
          ? <img src={item.image} alt={item.title} loading="lazy" onError={() => setImgOk(false)} />
          : <span className="icard__placeholder"><Icon size={44} /></span>}
        {data.title && <span className="icard__badge">{data.title}</span>}
        {item.price && <span className="icard__price">{item.price}</span>}
        {data.items.length > 1 && <>
          <button type="button" className="icard__nav icard__nav--prev" aria-label={ar ? "اللي قبله" : "Previous"} onClick={() => move(-1)}><ChevronLeft size={18} /></button>
          <button type="button" className="icard__nav icard__nav--next" aria-label={ar ? "اللي بعده" : "Next"} onClick={() => move(1)}><ChevronRight size={18} /></button>
        </>}
      </div>
      <div className="icard__body" key={`b-${item.id}`} data-dir={dir}>
        <div className="icard__title" dir="auto">{item.title}</div>
        {item.rating ? (
          <div className="icard__rating" aria-label={`${item.rating}/5`}>
            {[1, 2, 3, 4, 5].map((n) => <Star key={n} size={15} fill={n <= stars ? "#f5b301" : "none"} color={n <= stars ? "#f5b301" : "currentColor"} />)}
            <b>{item.rating.toFixed(1)}</b>
            {item.reviews ? <span>({item.reviews.toLocaleString(ar ? "ar-EG" : undefined)})</span> : null}
          </div>
        ) : null}
        {item.subtitle && <div className="icard__sub" dir="auto"><MapPin size={13} />{item.subtitle}</div>}
        {item.details?.length ? <div className="icard__details">{item.details.map((d) => <span key={d}>{d}</span>)}</div> : null}
        {data.items.length > 1 && (
          <div className="icard__dots" aria-hidden>{data.items.map((it, i) => <span key={it.id} data-on={i === index || undefined} />)}</div>
        )}
        <div className="icard__actions">
          {data.actions.map((a) => (
            <button key={a.id} type="button" className={a.primary ? "icard__btn icard__btn--primary" : "icard__btn"}
              onClick={() => onAction(a.id, item, data)}>{a.label}</button>
          ))}
          {data.items.length > 1 && (
            <button type="button" className="icard__btn" onClick={() => move(1)}>
              <RefreshCw size={15} />{ar ? OTHER[data.kind][1] : OTHER[data.kind][0]}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
