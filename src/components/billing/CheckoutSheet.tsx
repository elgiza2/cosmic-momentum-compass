import { userErrorText } from "@/lib/errors";
/** Subscribe popup: Kashier Direct API on the web (Egypt: card / Vodafone Cash
 * at fixed EGP prices; other countries while Dodo is paused: card only, charged
 * in EGP converted from the USD price, disclosed before card entry; Dodo inline
 * checkout only when the server quote says provider=dodo); on Android only
 * Google Play's own sheet (no Ceyo card). */
import { useEffect, useRef, useState } from "react";
import { Check, Loader2, ShieldCheck, X } from "lucide-react";
import { createPortal } from "react-dom";
import { supabase } from "@/integrations/supabase/legacyClient";
import { discountPercentForPrices, egyptPriceOf, playGiftProductId, playProductId, priceOf, type BillingInterval, type Tier } from "@/lib/payments/plans";
import { countryFromTimeZone } from "@/lib/payments/regions";
import { CREDITS_CHANGED_EVENT } from "@/hooks/useCredits";
import { invalidateEffectivePlan } from "@/lib/effectivePlan";
import { Button } from "@/components/ui/button";
import { InlineDodoCheckout } from "./InlineDodoCheckout";
import { SubscriptionSuccess } from "./SubscriptionSuccess";
import { CheckoutBox } from "./CheckoutBox";
import { clearPendingCheckout, readPendingCheckout, savePendingCheckout } from "./pendingCheckout";
import { useUserLang } from "@/lib/authI18n";
import "@/styles/checkout-box.css";
import { isPlayApp, purchasePlay, purchasePlayGift } from "@/lib/native/playBilling";
import { classifyCardOutcome, kashierCardPayload } from "@/lib/payments/kashierCard";
import { getAuthState } from "@/lib/authStore";
import { recoverPlayPurchases } from "@/lib/payments/playRestore";
import { toast } from "sonner";
import { trackMetaEvent } from "@/lib/analytics/metaPixel";
import { trackTikTokCompletePayment, trackTikTokFunnelEvent } from "@/lib/analytics/tiktokPixel";
import { readAttribution } from "@/lib/analytics/attribution";
import { track } from "@/lib/observability/client";
import { OBS_EVENTS } from "@/lib/observability/events";

type PlayApi = { purchase?: (json: string) => void };
declare global { interface Window { ceyoPlayPurchase?: (token: string) => void } }
const playApi = () => (typeof window !== "undefined" ? ((window as unknown as { MegsyAndroid?: PlayApi }).MegsyAndroid ?? null) : null);
type Quote = { country: string; provider: "kashier" | "dodo"; methods: string[]; amount: number; currency: string; fullAmount?: number; discountPercent?: number; introEligible?: boolean; firstMonthUsd?: number | null; introStep?: number | null; introUsd?: number | null; ladderUsd?: number[] | null };

async function billing<T = Record<string, unknown>>(body: unknown): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const res = await fetch("/api/billing", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token || ""}` }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || "Payment could not start");
  return json as T;
}

const money = (amount: number, currency: string) => {
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: currency === "EGP" ? 0 : 2 }).format(amount); }
  catch { return `${amount} ${currency}`; }
};
const digits = (v: string, n: number) => v.replace(/\D/g, "").slice(0, n);
const COUNTRY_UNCONFIRMED = "We couldn't confirm your country, so checkout is paused. Please check your connection and try again.";

/** `gift`: paid orders create a code, never a purchaser subscription. Monthly subscriptions use the intro ladder ($1 month one, $2 month two, $6 month three, then the regular price from month four) when the server quote says introEligible; the full ladder is disclosed below before payment. Yearly plans and gift cards are not discounted. */
export function CheckoutSheet({ tier, name, interval, onClose, gift = false, onPaid }: { tier: Tier; name: string; interval: BillingInterval; onClose: () => void; gift?: boolean; onPaid?: () => void }) {
  const usd = priceOf(tier, interval) ?? 0;
  const ar = useUserLang().startsWith("ar");
  const native = playApi();
  const playNative = isPlayApp();
  const androidBilling = playNative || !!native; // Play Billing only in-app, gifts included
  const [quote, setQuote] = useState<Quote | null>(null);
  // Egypt lock (v2, Dec 24): timezone is display-only and never decides
  // the charge, but an Egyptian display must never be shown an FX amount
  // (EGP 1,078 for Plus) or the USD catalogue. If the server quote cannot
  // confirm Egypt for that display, payment stays disabled (fail closed)
  // instead of selling the converted price; the server likewise returns
  // 503 when its IP-country header is missing instead of quoting US.
  const tzEgypt = !androidBilling && countryFromTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone || "") === "EG";
  const egyptFixed = egyptPriceOf(tier, interval);
  const quoteMismatch = tzEgypt && !!quote && quote.country !== "EG";
  const [chosen, setChosen] = useState(false);
  const [method, setMethod] = useState<"card" | "wallet">("card");
  const [card, setCard] = useState({ number: "", name: "", exp: "", cvv: "" });
  const [phone, setPhone] = useState("");
  const [frame, setFrame] = useState("");
  const [orderId, setOrderId] = useState("");
  const [check, setCheck] = useState<"" | "db" | "wallet" | "dodo">("");
  const [state, setState] = useState<"idle" | "loading" | "waiting" | "paid" | "error">("idle");
  const [error, setError] = useState("");
  const paidTracked = useRef(false);
  const paying = useRef(false);
  const requestCloseRef = useRef<() => void>(() => {});
  const checkoutTracked = useRef("");
  // One checkout_started + InitiateCheckout per sheet opening for a given
  // plan: re-renders and plan-tab switches must not inflate the funnel.
  // The event id is stable for this opening, so Meta/TikTok deduplicate.
  const checkoutEventId = useRef(`checkout-${tier}-${interval}-${gift ? "gift" : "sub"}-${Math.random().toString(36).slice(2, 10)}`);
  useEffect(() => {
    if (checkoutTracked.current) return;
    checkoutTracked.current = "1";
    track(OBS_EVENTS.checkoutStarted, { tier, interval, gift });
    if (!androidBilling) {
      trackMetaEvent("InitiateCheckout", { eventId: checkoutEventId.current, value: quote?.amount, currency: quote?.currency, contentName: `Ceyo ${name}` });
      trackTikTokFunnelEvent("InitiateCheckout", { eventId: checkoutEventId.current, contentId: `${tier}-${interval}`, contentName: `Ceyo ${name}`, value: quote?.amount, currency: quote?.currency });
    }
    // quote is read for value only; firing waits for the sheet, not the quote.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tier, interval, gift]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") requestCloseRef.current(); };
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    const previousFocus = document.activeElement;
    const dialog = document.querySelector<HTMLElement>(".cbox-screen");
    dialog?.focus();
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !dialog) return;
      const items = Array.from(dialog.querySelectorAll<HTMLElement>("button:not(:disabled), input, a[href], iframe"));
      const first = items[0], last = items[items.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {e.preventDefault(); last.focus();}
      else if (!e.shiftKey && document.activeElement === last) {e.preventDefault(); first.focus();}
    };
    document.addEventListener("keydown", onTab);
    return () => {document.body.style.overflow = previous;document.removeEventListener("keydown",onKey);document.removeEventListener("keydown",onTab);if (previousFocus instanceof HTMLElement) previousFocus.focus();};
  }, [onClose]);

  // Refresh/close during bank verification or wallet approval: resume
  // polling the same order instead of offering a fresh payment.
  useEffect(() => {
    if (androidBilling) return;
    const pending = readPendingCheckout({ tier, interval, gift });
    if (!pending) return;
    setChosen(true);
    setOrderId(pending.orderId);
    setCheck(pending.check);
    setState("waiting");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [quoteAttempt, setQuoteAttempt] = useState(0);
  useEffect(() => {
    if (androidBilling) return;
    let live = true;
    billing<Quote>({ action: "quote", tier, interval, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "", gift })
      .then((q) => { if (live) { setQuote(q); setError(""); } })
      .catch((e) => { if (live) setError(userErrorText(e)); });
    return () => { live = false; };
  }, [tier, interval, androidBilling, gift, quoteAttempt]);

  const done = () => {
    clearPendingCheckout();
    // Payment is server-verified before done() runs (webhook/reconcile/Play
    // verification), so this is the real success point for Purchase events.
    // orderId is the idempotency key on web; Play has no Ceyo order id in
    // the sheet, so fall back to a per-account plan key.
    const paymentId = orderId || `play-${getAuthState().userId || "anon"}-${tier}-${interval}`;
    if (!paidTracked.current) {
      paidTracked.current = true;
      // Same $insert_id as the server settle event (payment:<orderId>):
      // client+server copies dedupe instead of double-counting revenue.
      track(OBS_EVENTS.paymentCompleted, { tier, interval, gift, amount: quote?.amount, currency: quote?.currency }, orderId ? `payment:${orderId}` : `payment:${paymentId}`);
      if (!androidBilling) {
        trackMetaEvent("Purchase", { eventId: paymentId, value: quote?.amount, currency: quote?.currency, contentName: `Ceyo ${name}` });
        trackTikTokCompletePayment({ paymentId, value: quote?.amount, currency: quote?.currency, productName: `Ceyo ${name}` });
      }
    }
    if (!gift) {
      invalidateEffectivePlan();
      window.dispatchEvent(new Event(CREDITS_CHANGED_EVENT));
      if (!androidBilling) trackMetaEvent("Subscribe", { eventId: paymentId, dedupeKey: paymentId, value: quote?.amount, currency: quote?.currency, contentName: `Ceyo ${name}` });
    }
    onPaid?.();
    // Gift cards keep the short message; subscriptions get the full success page on every platform.
    if (gift && androidBilling) { toast.success("Gift card purchased"); onClose(); return; }
    setState("paid");
  };

  // Only the server (verified webhook, wallet reconcile or Dodo lookup) can mark the order paid.
  useEffect(() => {
    if (!orderId || state !== "waiting") return;
    if (check) savePendingCheckout({ orderId, check, tier, interval, gift });
    const startedAt = Date.now();
    const t = setInterval(async () => {
      if (Date.now() - startedAt > 15 * 60 * 1000) {
        clearInterval(t);
        clearPendingCheckout();
        setState("error"); setFrame("");
        setError("Still confirming your payment. If you were charged, your plan activates automatically — check Settings in a few minutes before paying again.");
        return;
      }
      let status = "";
      if (check === "wallet") status = (await billing<{ status: string }>({ action: "kashier_wallet_check", orderId }).catch(() => ({ status: "" }))).status;
      else if (check === "dodo") status = (await billing<{ status: string }>({ action: "dodo_check", orderId }).catch(() => ({ status: "" }))).status;
      else status = (await supabase.from("payment_orders").select("status").eq("id", orderId).maybeSingle()).data?.status ?? "";
      if (status === "paid") done();
      if (status === "failed") { clearPendingCheckout(); setState("error"); setError("The payment was declined and this attempt was not charged. Check your details or try another method."); setFrame(""); }
    }, 4000);
    return () => clearInterval(t);
  }, [orderId, state, check]);

  useEffect(() => { if (state !== "loading") paying.current = false; }, [state]);
  const fail = (e: unknown) => {
    // Android: closing Google Play's own sheet just returns to the plans, with no extra card.
    if (androidBilling) {
      if (!/cancel/i.test(String((e as Error)?.message ?? e))) toast.error(userErrorText(e));
      onClose(); return;
    }
    setState("error"); setError(userErrorText(e));
  };

  const payPlay = async () => {
    if (paying.current) return; paying.current = true;
    setState("loading");
    const { data } = await supabase.auth.getUser();
    if (playNative) {
      try {
        if (!data.user) throw new Error("Please sign in first");
        // An earlier purchase Google Play still holds unconfirmed blocks new checkouts; confirm it first.
        if (!gift && (await recoverPlayPurchases(playProductId(tier, interval))) > 0) { done(); return; }
        const token = gift
          ? await purchasePlayGift(playGiftProductId(tier, interval), data.user.id)
          : await purchasePlay(playProductId(tier, interval), data.user.id, interval === "monthly" ? "intro-ladder-1-2-6usd" : "");
        await billing({ action: gift ? "play_gift" : "play", tier, interval, purchaseToken: token });
        done();
      } catch (e) { fail(e); }
      return;
    }
    window.ceyoPlayPurchase = async (token) => {
      try { await billing({ action: "play", tier, interval, purchaseToken: token }); done(); } catch (e) { fail(e); }
    };
    if (!native?.purchase) { fail(new Error("Google Play checkout isn't available right now. Please try again in a moment.")); return; }
    native.purchase(JSON.stringify({ productId: gift ? playGiftProductId(tier, interval) : playProductId(tier, interval), accountId: data.user?.id }));
  };

  // Android: open Google Play's own sheet right away instead of showing an extra card step first.
  useEffect(() => {
    if (androidBilling) void payPlay();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const payCard = async () => {
    if (paying.current) return;
    // Egypt lock: never start a charge while the billing country is
    // unconfirmed for an Egyptian display (see quoteMismatch above).
    if (quoteMismatch) { setError(COUNTRY_UNCONFIRMED); return; }
    paying.current = true;
    const [mm, yy] = card.exp.split("/");
    if (card.number.length < 13 || !card.name.trim() || !mm || !yy || card.cvv.length < 3) { paying.current = false; setError("Check your card details."); return; }
    setState("loading"); setError("");
    let createdOrderId = "";
    try {
      const customerReference = getAuthState().userId;
      if (!customerReference) throw new Error("Please sign in first");
      const o = await billing<{ orderId: string; merchantId: string; amount: number; currency: string; hash: string; endpoint: string; webhookUrl: string; redirect: string; saveCard?: boolean }>({ action: "kashier_card", tier, interval, gift, attribution: readAttribution() ?? undefined, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "" });
      createdOrderId = o.orderId;
      // Card details go straight from this device to Kashier; Ceyo's servers never see them.
      const res = await fetch(o.endpoint, { method: "POST", headers: { "Content-Type": "application/json", "Kashier-Hash": o.hash }, body: JSON.stringify(kashierCardPayload(o, card, customerReference, `Ceyo ${name} ${interval}`)) });
      const outcome = classifyCardOutcome(await res.json().catch(() => ({})));
      setCard({ number: "", name: "", exp: "", cvv: "" });
      setOrderId(o.orderId); setCheck("db");
      if (outcome.kind === "redirect") { setFrame(outcome.url); setState("waiting"); return; }
      if (outcome.kind === "waiting" || outcome.kind === "unknown") { setState("waiting"); return; }
      throw new Error(`${outcome.message} This attempt was not charged.`);
    } catch (e) {
      // The order exists but Kashier's answer was lost: the charge may
      // have landed. Poll this order — never invite a second payment.
      if (createdOrderId && !/not charged/.test(String((e as Error)?.message ?? ""))) {
        setCard({ number: "", name: "", exp: "", cvv: "" });
        setOrderId(createdOrderId); setCheck("db"); setState("waiting"); return;
      }
      fail(e);
    }
  };

  const payWallet = async () => {
    if (paying.current) return;
    if (quoteMismatch) { setError(COUNTRY_UNCONFIRMED); return; }
    paying.current = true;
    setState("loading"); setError("");
    try {
      const o = await billing<{ orderId: string }>({ action: "kashier_wallet", tier, interval, phone, gift, attribution: readAttribution() ?? undefined, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "" });
      setOrderId(o.orderId); setCheck("wallet"); setState("waiting");
    } catch (e) { fail(e); }
  };

  const payDodo = async () => {
    if (paying.current) return; paying.current = true;
    setState("loading"); setError("");
    try {
      const o = await billing<{ orderId: string; url: string }>({ action: "dodo", tier, interval, country: quote?.country ?? "", attribution: readAttribution() ?? undefined });
      setOrderId(o.orderId); setCheck("dodo"); setState("waiting");
      setFrame(o.url);
    } catch (e) { fail(e); }
  };

  // Fixed EGP total before the quote loads / on error / on mismatch, and
  // for every non-ladder Egypt price; only a confirmed Egypt ladder step
  // shows the server-quoted EGP equivalent of $1/$2/$6.
  const egyptLocked = tzEgypt && egyptFixed !== null && (!quote || quoteMismatch || gift || interval !== "monthly" || !quote.introEligible);
  const total = androidBilling ? `$${usd}` : egyptLocked ? money(egyptFixed as number, "EGP") : quote ? money(quote.amount, quote.currency) : `$${usd}`;
  const busy = state === "loading";
  const kashier = quote?.provider === "kashier";
  const reset = () => { setChosen(false); setState("idle"); setFrame(""); setError(""); setOrderId(""); };
  const requestClose = () => { if (state !== "loading") onClose(); };
  requestCloseRef.current = requestClose;
  const errorBox = error ? <p role="alert" className="cbox-error">{userErrorText(error)}</p> : null;
  // Full intro-ladder disclosure before payment (monthly subscriptions
  // only): every step, the current step being charged now, and the regular
  // price from month four. Quote fields come from the server; the fallback
  // ladder text is the published $1/$2/$6 ladder.
  const ladderUsd = quote?.ladderUsd?.length === 3 ? quote.ladderUsd : [1, 2, 6];
  const introStep = !gift && interval === "monthly" && (quote?.introEligible || quote?.introStep) ? Math.min(3, Math.max(1, quote?.introStep ?? 1)) : null;
  const introUsd = quote?.introUsd ?? (introStep ? ladderUsd[introStep - 1] : null);
  const regularPrice = tzEgypt && egyptFixed !== null ? money(egyptFixed, "EGP") : money(quote?.fullAmount ?? 0, quote?.currency ?? "EGP");
  // Badge from the charged pair in one currency (Egypt ~EGP 54 vs the
  // fixed EGP 350 is -85%); the server/USD-ladder percent (-95%) must
  // never sit next to an EGP pair.
  const badgePercent = introStep && quote ? discountPercentForPrices(quote.fullAmount, quote.amount) : 0;
  const discountNote = !quoteMismatch && badgePercent > 0 ? <p className="cbox-note cbox-discount" role="note" dir="auto"><s>{regularPrice}</s> <strong dir="ltr">-{badgePercent}%</strong> <strong>{total}</strong></p> : null;
  // Explicit month-four price before any payment step: Egypt's fixed
  // EGP 350/1,050/2,100, otherwise the regular USD catalogue price.
  const egyptRegular = quote?.country === "EG" || tzEgypt ? egyptPriceOf(tier, "monthly") : null;
  const monthFourPrice = egyptRegular !== null ? money(egyptRegular, "EGP") : `$${priceOf(tier, "monthly") ?? usd}`;
  const ladderNote = !gift && interval === "monthly" && quote ? (
    <p className="cbox-note" role="note" dir="auto">{ar
      ? `الشهر الأول $${ladderUsd[0]}، والثاني $${ladderUsd[1]}، والثالث $${ladderUsd[2]}، ومن الشهر الرابع ${monthFourPrice}/شهر. الغِ في أي وقت.`
      : `Month one $${ladderUsd[0]}, month two $${ladderUsd[1]}, month three $${ladderUsd[2]}, then ${monthFourPrice}/month from month four. Cancel anytime.`}</p>
  ) : null;
  const disclosureNote = discountNote || ladderNote ? <>{discountNote}{ladderNote}</> : null;
  const noDiscountNote = null;
  // Non-Egypt web buyers are charged in EGP through Kashier while the
  // international (Dodo/USD) checkout is paused — say it before card entry,
  // never let the USD catalogue price imply a USD charge.
  const egpChargeNote = kashier && quote && !tzEgypt && quote.country !== "EG" ? <p className="cbox-note" role="note">Charged in Egyptian pounds (EGP) through Kashier: {total}. Your bank converts this to your currency.</p> : null;
  const heading = state === "paid" ? (gift ? "Gift card purchased" : "Payment complete") : state === "waiting" ? (frame ? "Secure payment" : "Confirming payment") : androidBilling ? "Google Play" : method === "wallet" ? "Vodafone Cash" : "Card details";
  const content = state === "paid" ? (
    <div className="cbox-status" role="status"><span className="cbox-success"><Check /></span><h3>{gift ? "Your gift card is ready" : "You're subscribed"}</h3><p>{gift ? `Share the ${name} code below with whoever you choose.` : `Ceyo ${name} is now active.`}</p><Button variant="ghost" className="cbox-cta" onClick={onClose}>Continue</Button></div>
  ) : state === "waiting" ? (
    <>
      {check === "dodo" && frame ? <InlineDodoCheckout url={frame} /> : check === "db" && frame ? <div className="cbox-embedded"><iframe title="Bank verification" src={frame} allow="payment *" /></div> : <div className="cbox-status" role="status"><Loader2 className="cbox-spin" /><h3>{check === "wallet" ? "Approve on your phone" : "Confirming your payment"}</h3>{check === "wallet" && <p>Request sent to {phone}. Approve in Ana Vodafone or dial *9#.</p>}</div>}
      <p className="cbox-note" role="note">Payment pending confirmation — please do not pay again while this is confirming. If you were charged, activation follows automatically.</p>
      <p className="cbox-security"><ShieldCheck /> Activation follows verified payment.</p>
    </>
  ) : androidBilling ? (
    <><p className="cbox-note" role="note">Subscribe with Google Play. Google Play confirms your exact price and charge date before you subscribe, and renews automatically at {total} per {interval === "yearly" ? "year" : "month"} until cancelled.</p>{errorBox}<Button variant="ghost" className="cbox-cta" disabled={busy} onClick={() => void payPlay()}>{busy ? <Loader2 className="cbox-spin" /> : "Subscribe with Google Play"}</Button></>
  ) : !kashier ? (
    <>{noDiscountNote}{errorBox}<Button variant="ghost" className="cbox-cta" disabled={busy} onClick={() => void payDodo()}>{busy ? <Loader2 className="cbox-spin" /> : `${gift ? "Buy gift card" : "Subscribe"} · ${total}`}</Button></>
  ) : method === "card" ? (
    <form onSubmit={(e) => { e.preventDefault(); void payCard(); }} className="cbox-form">
      <Field label={ar ? "رقم البطاقة" : "Card number"}><input required inputMode="numeric" autoComplete="cc-number" dir="ltr" value={card.number.replace(/(.{4})/g, "$1 ").trim()} onChange={(e) => setCard({ ...card, number: digits(e.target.value, 19) })} placeholder="1234 5678 9012 3456" /></Field>
      <Field label={ar ? "الاسم على البطاقة" : "Name on card"}><input required autoComplete="cc-name" value={card.name} onChange={(e) => setCard({ ...card, name: e.target.value.slice(0, 60) })} placeholder="Full name" /></Field>
      <div className="cbox-field-pair">
        <Field label={ar ? "تاريخ الانتهاء" : "Expiry"}><input required inputMode="numeric" autoComplete="cc-exp" value={card.exp.replace("/", " / ")} onChange={(e) => { const d = digits(e.target.value, 4); setCard({ ...card, exp: d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d }); }} placeholder="MM / YY" /></Field>
        <Field label="CVV"><input required type="password" inputMode="numeric" autoComplete="cc-csc" value={card.cvv} onChange={(e) => setCard({ ...card, cvv: digits(e.target.value, 4) })} placeholder="•••" /></Field>
      </div>
      {egpChargeNote}
      {noDiscountNote}
      {errorBox}<Button variant="ghost" type="submit" disabled={busy} className="cbox-cta">{busy ? <Loader2 className="cbox-spin" /> : `${gift ? "Buy gift card" : "Subscribe"} · ${total}`}</Button>
      <p className="cbox-security"><ShieldCheck /> Secure payment by Kashier</p>
    </form>
  ) : (
    <form onSubmit={(e) => { e.preventDefault(); void payWallet(); }} className="cbox-form">
      <Field label={ar ? "رقم المحفظة" : "Wallet number"}><input required inputMode="tel" autoComplete="tel-national" aria-label="Vodafone Cash wallet number" value={phone} onChange={(e) => setPhone(digits(e.target.value, 13))} placeholder="01x xxxx xxxx" /></Field>
      {noDiscountNote}<p className="cbox-note">Approve the payment request on your phone.</p>{errorBox}
      <Button variant="ghost" type="submit" disabled={busy} className="cbox-cta">{busy ? <Loader2 className="cbox-spin" /> : `${gift ? "Buy gift card" : "Subscribe"} · ${total}`}</Button>
    </form>
  );
  if (typeof document === "undefined") return null;
  if (state === "paid" && !gift) return createPortal(
    <SubscriptionSuccess name={name}
      onContinue={() => { onClose(); window.location.assign("/"); }}
      onManage={() => { onClose(); window.location.assign("/settings/subscription"); }} />,
    document.body
  );
  // Android shows only Google Play's own sheet while paying; success above is Ceyo's page.
  if (androidBilling) return null;
  return createPortal(
    <section className="cbox-screen" dir={ar ? "rtl" : "ltr"} role="dialog" aria-modal="true" aria-label="Checkout" tabIndex={-1} onClick={(event) => { if (event.target === event.currentTarget) requestClose(); }}>
      <div className="cbox-wrap">
        <Button variant="ghost" type="button" className="cbox-close" aria-label="Close" title="Close" disabled={busy} onClick={requestClose}><X /></Button>
        {((!quote && error) || quoteMismatch) && state === "idle" && <div className="cbox" role="alert"><p className="cbox-error">{quoteMismatch ? COUNTRY_UNCONFIRMED : userErrorText(error)}</p><Button variant="ghost" type="button" className="cbox-cta" onClick={() => { setError(""); setQuote(null); setQuoteAttempt((v) => v + 1); }}>Try again</Button></div>}
        <CheckoutBox name={`Ceyo ${name}`} subtitle={gift ? `One-time gift card · ${interval === "yearly" ? "1 year" : "1 month"}` : interval === "yearly" ? "Yearly subscription" : "Monthly subscription"} total={total}
          kashier={androidBilling ? false : quote && !quoteMismatch ? kashier : null} wallet={quote?.country === "EG"} busy={busy} error={quoteMismatch ? COUNTRY_UNCONFIRMED : error} heading={heading}
          onBack={state === "paid" || state === "waiting" || state === "loading" || androidBilling ? undefined : reset}
          note={state === "idle" || state === "loading" ? disclosureNote : undefined}
          onPay={(m) => { if (quoteMismatch) { setError(COUNTRY_UNCONFIRMED); return; } setError(""); setChosen(true); if (m === "google_pay" || !kashier) void payDodo(); else setMethod(m === "wallet" ? "wallet" : "card"); }}>
          {chosen || androidBilling || state === "paid" ? content : undefined}
        </CheckoutBox>
      </div>
    </section>, document.body
  );
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="cbox-field"><span>{label}</span>{children}</label>;
}
