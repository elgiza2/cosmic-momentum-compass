/** Telegram Stars (XTR) pricing — Telegram surface ONLY (bot + telegram.ceyo.si Mini App).
 *  Never import this into the main site/app checkout. */
import { PLAN_PRICES, type BillingInterval, type Tier } from "@/lib/payments/plans";

/** Stars per plan. ~50 Stars ≈ $1 at retail, so these mirror the USD prices.
 *  Owner can tune here; invoices are always priced server-side from this map. */
export const STARS_PRICES: Record<Tier, Partial<Record<BillingInterval, number>>> = {
  plus: { monthly: 1000, yearly: 9950 },
  pro: { monthly: 3000, yearly: 29950 },
  ultra: { monthly: 6000, yearly: 49950 },
};

export const starsOf = (tier: string, interval: string): number | null => {
  const v = STARS_PRICES[tier as Tier]?.[interval as BillingInterval];
  return typeof v === "number" ? v : null;
};

export const TIER_LABEL: Record<Tier, string> = { plus: "Plus", pro: "Pro", ultra: "Ultra" };

/** Invoice payload binds the payment to one user/plan; verified again on
 *  pre_checkout_query and successful_payment, never trusted from the client. */
export function starsPayload(userId: string, tier: Tier, interval: BillingInterval) {
  return `ceyo:${tier}:${interval}:${userId}`;
}
export function parseStarsPayload(payload: string) {
  const m = payload.match(/^ceyo:(plus|pro|ultra):(monthly|yearly):([0-9a-f-]{36})$/i);
  return m ? { tier: m[1].toLowerCase() as Tier, interval: m[2].toLowerCase() as BillingInterval, userId: m[3] } : null;
}

/** sendInvoice body for a Stars subscription (30-day recurring for monthly). */
export function starsInvoice(chatId: number, userId: string, tier: Tier, interval: BillingInterval) {
  const amount = starsOf(tier, interval);
  if (!amount) return null;
  return {
    chat_id: chatId,
    title: `Ceyo ${TIER_LABEL[tier]}`,
    description: interval === "monthly"
      ? `اشتراك Ceyo ${TIER_LABEL[tier]} الشهري ($${PLAN_PRICES[tier].monthly}/شهر) — يتجدد كل 30 يوم بـ Stars، وتقدر تلغي من إعدادات تيليجرام.`
      : `اشتراك Ceyo ${TIER_LABEL[tier]} السنوي ($${PLAN_PRICES[tier].yearly}/سنة) بـ Telegram Stars.`,
    payload: starsPayload(userId, tier, interval),
    currency: "XTR",
    prices: [{ label: `Ceyo ${TIER_LABEL[tier]} ${interval}`, amount }],
    ...(interval === "monthly" ? { subscription_period: 2592000 } : {}),
  };
}

export function plansText() {
  return [
    "⭐ اشترك بـ Telegram Stars — من تيليجرام بس:",
    "",
    `Plus — ${STARS_PRICES.plus.monthly} ⭐/شهر`,
    `Pro — ${STARS_PRICES.pro.monthly} ⭐/شهر`,
    `Ultra — ${STARS_PRICES.ultra.monthly} ⭐/شهر`,
    "",
    "اختار خطتك 👇 التجديد كل 30 يوم وتقدر تلغي من إعدادات تيليجرام.",
  ].join("\n");
}

export const plansKeyboard = () => ({
  inline_keyboard: (Object.keys(STARS_PRICES) as Tier[]).map((tier) => [
    { text: `⭐ ${TIER_LABEL[tier]} — ${STARS_PRICES[tier].monthly} Stars/شهر`, callback_data: `pay:${tier}:monthly` },
  ]),
});
