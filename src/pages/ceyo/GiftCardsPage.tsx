import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { Check, ChevronLeft, Copy, Gift } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { backToPrevious } from "@/hooks/useSmartBack";
import { CREDITS_CHANGED_EVENT } from "@/hooks/useCredits";
import { supabase } from "@/integrations/supabase/legacyClient";
import { loadPaywallFont } from "@/lib/paywallFont";
import { isPlayApp, playGiftUnsupported, purchasePlayGift } from "@/lib/native/playBilling";
import { egyptPriceOf, playGiftProductId, priceOf, type BillingInterval, type Tier } from "@/lib/payments/plans";
import { formatLocalPrice } from "@/lib/payments/localPrices";
import { isGiftCode, listGiftCards, normalizeGiftCode, redeemGiftCard, type GiftCard } from "@/lib/payments/giftCards";
import { invalidateEffectivePlan } from "@/lib/effectivePlan";
import "@/styles/agent-hub.css";
import "@/styles/ceyo.css";
import "@/styles/subscriptions.css";
import "@/styles/plans-paywall.css";
import "@/styles/paywall-extras.css";

const CheckoutSheet = lazy(() => import("@/components/billing/CheckoutSheet").then((module) => ({ default: module.CheckoutSheet })));
const GIFT_PLANS: { id: Tier; name: string }[] = [{ id: "plus", name: "Ceyo Plus" }, { id: "pro", name: "Ceyo Pro" }, { id: "ultra", name: "Ceyo Ultra" }];
const TABS = [{ id: "buy", label: "Buy" }, { id: "redeem", label: "Redeem" }, { id: "cards", label: "My cards" }] as const;
type Tab = (typeof TABS)[number]["id"];
const UPDATE_APP = "Google Play checkout isn't available right now. Please try again in a moment.";

/** Inside the Android app a gift is paid with Google Play only; the web checkout never opens there. */
const inAndroidApp = () => isPlayApp() || (typeof window !== "undefined" && Boolean((window as unknown as { MegsyAndroid?: unknown }).MegsyAndroid));

async function confirmPlayGift(tier: Tier, interval: BillingInterval, purchaseToken: string) {
  const { data } = await supabase.auth.getSession();
  const res = await fetch("/api/billing", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token || ""}` }, body: JSON.stringify({ action: "play_gift", tier, interval, purchaseToken }) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "The gift card could not be confirmed");
}

export default function GiftCardsPage() {
  const navigate = useNavigate();
  const params = new URLSearchParams(window.location.search);
  const [tab, setTab] = useState<Tab>(params.get("tab") === "redeem" ? "redeem" : params.get("tab") === "cards" ? "cards" : "buy");
  const [tier, setTier] = useState<Tier>(["plus", "pro", "ultra"].includes(params.get("tier") || "") ? (params.get("tier") as Tier) : "plus");
  const [interval, setInterval] = useState<BillingInterval>(params.get("period") === "yearly" || params.get("interval") === "yearly" ? "yearly" : "monthly");
  const [checkout, setCheckout] = useState(false);
  const [buying, setBuying] = useState(false);
  const [code, setCode] = useState(() => normalizeGiftCode(new URLSearchParams(window.location.search).get("code") || "").slice(0, 16));
  const [cards, setCards] = useState<GiftCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [redeeming, setRedeeming] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [copied, setCopied] = useState("");
  const selected = useMemo(() => GIFT_PLANS.find((plan) => plan.id === tier) ?? { id: "plus" as const, name: "Ceyo Plus" }, [tier]);
  const price = priceOf(tier, interval) ?? 0;
  const android = inAndroidApp();
  // Web gift checkout is Kashier/EGP: an Egyptian buyer pays the fixed local
  // price (Plus EGP 350), so show the server quote instead of the USD
  // catalogue price. Android stays on Google Play's USD catalogue display.
  const [quote, setQuote] = useState<{ amount: number; currency: string; country: string } | null>(null);
  useEffect(() => {
    if (android) return;
    let live = true;
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const res = await fetch("/api/billing", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token || ""}` }, body: JSON.stringify({ action: "quote", tier, interval, gift: true, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "" }) });
        const q = await res.json().catch(() => null);
        if (live && res.ok && q && Number.isFinite(q.amount) && typeof q.currency === "string") setQuote({ amount: q.amount, currency: q.currency, country: String(q.country || "") });
      } catch { /* keep the catalogue display; checkout re-quotes on the server */ }
    })();
    return () => { live = false; };
  }, [android, tier, interval]);
  const egypt = !android && quote?.country === "EG" && quote.currency === "EGP";
  // Web gifts always settle in EGP through Kashier (fixed price in Egypt,
  // converted USD price elsewhere): headline/CTA show the EGP amount the
  // card will actually be charged, never a USD figure implying a USD charge.
  const shown = !android && quote?.currency === "EGP" ? formatLocalPrice(quote.amount, "EGP", "en") : `$${price}`;
  const planShown = (id: Tier) => egypt ? formatLocalPrice(egyptPriceOf(id, interval) ?? priceOf(id, interval) ?? 0, "EGP", "en") : `$${priceOf(id, interval)}`;
  const length = interval === "yearly" ? "year" : "month";

  useEffect(() => { loadPaywallFont(); }, []);
  const loadCards = useCallback(async () => {
    try { setCards(await listGiftCards()); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load gift cards"); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void loadCards(); }, [loadCards]);

  const choose = (next: Tab) => { setTab(next); setError(""); setSuccess(""); };

  const buyWithPlay = async () => {
    setError(""); setBuying(true);
    try {
      if (!isPlayApp()) throw new Error(UPDATE_APP);
      const { data } = await supabase.auth.getUser();
      if (!data.user) throw new Error("Please sign in first");
      const token = await purchasePlayGift(playGiftProductId(tier, interval), data.user.id);
      await confirmPlayGift(tier, interval, token);
      await loadCards();
      toast.success("Gift card purchased");
      setTab("cards");
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      if (!/cancel/i.test(message)) setError(playGiftUnsupported(reason) ? UPDATE_APP : message);
    } finally { setBuying(false); }
  };
  const buy = () => { setError(""); if (android) void buyWithPlay(); else setCheckout(true); };

  const redeem = async () => {
    setError(""); setSuccess("");
    if (!isGiftCode(code)) { setError("Enter a valid code like CEYO-ABCDE-23456"); return; }
    setRedeeming(true);
    try {
      const result = await redeemGiftCard(code);
      const name = GIFT_PLANS.find((plan) => plan.id === result.plan)?.name ?? result.plan;
      setSuccess(`${name} is active until ${new Date(result.current_period_end).toLocaleDateString()}.`);
      setCode("");
      // Plus must show immediately, not after the 30s effective-plan cache.
      invalidateEffectivePlan();
      window.dispatchEvent(new Event(CREDITS_CHANGED_EVENT));
      toast.success("Gift card redeemed");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "This gift card could not be redeemed");
    } finally { setRedeeming(false); }
  };

  const copy = async (card: GiftCard) => {
    try {
      await navigator.clipboard.writeText(card.code);
      setCopied(card.id);
      toast.success("Gift code copied");
      window.setTimeout(() => setCopied((current) => current === card.id ? "" : current), 1600);
    } catch { toast.error("Could not copy the code"); }
  };

  const tagline = tab === "buy" ? `Give someone ${selected.name} for a ${length}. They activate it with a code.`
    : tab === "redeem" ? "Got a gift code? Enter it to activate or extend your plan."
    : "Gift cards you bought, ready to share.";

  return (
    <div className="agent-hub ceyo-page subscription-page ceyo-paywall" data-tier={tier}>
      <div className="paywall-scroll">
        <header className="paywall-top">
          <button type="button" className="paywall-close paywall-back" aria-label="Back" onClick={() => backToPrevious(() => navigate("/settings/subscription", { replace: true }))}><ChevronLeft /></button>
        </header>
        <h1 className="paywall-mark" aria-label="Ceyo gift cards" dir="ltr">
          <span className="paywall-row paywall-row-brand" aria-hidden>{"CEYO".split("").map((c, i) => <i key={i}>{c}</i>)}</span>
          <span className="paywall-row paywall-row-tier" aria-hidden>{"GIFT".split("").map((c, i) => <i key={i} style={{ animationDelay: `${i * 40}ms` }}>{c}</i>)}</span>
        </h1>
        <p className="paywall-tagline">{tagline}</p>
        <div className="paywall-tabs" role="tablist" aria-label="Gift card actions" style={{ "--i": TABS.findIndex((t) => t.id === tab), "--n": TABS.length } as CSSProperties}>
          <span className="paywall-tabs-pill" aria-hidden />
          {TABS.map((t) => <button type="button" key={t.id} role="tab" aria-selected={t.id === tab} aria-controls="gift-panel" onClick={() => choose(t.id)}>{t.label}{t.id === "cards" && cards.length ? ` · ${cards.length}` : ""}</button>)}
        </div>
        <section id="gift-panel" className="paywall-card" role="tabpanel" aria-label={TABS.find((t) => t.id === tab)?.label}>
          {tab === "buy" ? <>
            <div className="paywall-card-head">
              <p className="paywall-price"><strong>{shown}</strong><span>/{length}</span></p>
              <span className="paywall-usage"><Gift size={16} aria-hidden /><span>{selected.name.replace("Ceyo ", "")}</span></span>
            </div>
            <div className="pw-plans" aria-label="Choose a plan">
              {GIFT_PLANS.map((plan) => <button type="button" key={plan.id} className="pw-plan" aria-pressed={tier === plan.id} aria-label={`${plan.name} ${planShown(plan.id)}`} onClick={() => setTier(plan.id)}><span>{plan.name.replace("Ceyo ", "")}</span><b>{planShown(plan.id)}</b></button>)}
            </div>
            <button type="button" role="switch" aria-checked={interval === "yearly"} className="paywall-yearly" onClick={() => setInterval((v) => v === "yearly" ? "monthly" : "yearly")}>
              <span>Gift a full year</span>
              <i aria-hidden />
            </button>
            <button type="button" className="paywall-cta" disabled={buying} onClick={buy}>
              <span>{buying ? "Opening Google Play…" : android ? `Buy with Google Play · $${price}` : `Buy gift card · ${shown}`}</span>
            </button>
          </> : tab === "redeem" ? <>
            <h2 className="pw-card-title">Have a gift code?</h2>
            <label className="pw-field"><span>Gift card code</span><input aria-label="Gift card code" value={code} onChange={(event) => { setCode(normalizeGiftCode(event.target.value).slice(0, 16)); setError(""); setSuccess(""); }} placeholder="CEYO-XXXXX-XXXXX" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={16} /></label>
            <button type="button" className="paywall-cta" disabled={redeeming || !code.trim()} onClick={() => void redeem()}><span>{redeeming ? "Redeeming…" : "Redeem gift card"}</span></button>
          </> : <>
            <h2 className="pw-card-title">Your gift cards</h2>
            {loading ? <p className="pw-card-text" role="status">Loading…</p>
              : !cards.length ? <p className="pw-card-text">Gift cards you buy will appear here.</p>
              : <ul className="pw-list">{cards.map((card) => <li key={card.id}>
                <span><strong>{GIFT_PLANS.find((plan) => plan.id === card.tier)?.name} · {card.interval === "yearly" ? "Yearly" : "Monthly"}</strong><code>{card.status === "pending" ? "Waiting for payment" : card.code}</code><small>{card.status === "redeemed" ? "Redeemed" : card.status === "paid" ? "Ready to share" : "Payment pending"}</small></span>
                {card.status === "paid" && <button type="button" className="pw-icon-btn" aria-label={`Copy ${card.code}`} onClick={() => void copy(card)}>{copied === card.id ? <Check size={18} /> : <Copy size={18} />}</button>}
              </li>)}</ul>}
          </>}
        </section>
        <footer className="paywall-foot">
          {error && <p className="pw-message" data-tone="error" role="alert">{error}</p>}
          {success && <p className="pw-message" role="status">{success}</p>}
          <p className="paywall-fine">
            {tab === "buy" ? `One-time purchase${android ? " through Google Play" : ""}. Your own subscription will not change.${!android && quote && quote.country !== "EG" ? " Charged in Egyptian pounds (EGP) through Kashier; final amount at checkout." : ""}`
              : tab === "redeem" ? "Each code can be redeemed once. An existing paid period is extended."
              : "Share a code with whoever you choose; it works once."}
          </p>
        </footer>
      </div>
      {checkout && !android && <Suspense fallback={null}><CheckoutSheet gift tier={tier} name={selected.name} interval={interval} onClose={() => setCheckout(false)} onPaid={() => void loadCards()} /></Suspense>}
    </div>
  );
}
