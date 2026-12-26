import { Capacitor, registerPlugin } from "@capacitor/core";

type PendingPurchase = { purchaseToken: string; productId: string };
const billing = registerPlugin<{
  purchase(options: { productId: string; accountId: string; offerId: string }): Promise<{ purchaseToken: string }>;
  restore(): Promise<{ purchases: PendingPurchase[] }>;
  purchaseGift(options: { productId: string; accountId: string }): Promise<{ purchaseToken: string }>;
}>("CeyoPlayBilling");

type PlayBridge = {
  purchase?: (json: string) => void;
  playRestore?: () => void;
};
const bridge = (): PlayBridge | null =>
  typeof window !== "undefined"
    ? ((window as unknown as { MegsyAndroid?: PlayBridge }).MegsyAndroid ?? null)
    : null;

/** True inside the Ceyo Android app (Capacitor build or WebView shell).
 *  In-app purchases there must go through Google Play Billing only —
 *  never Kashier/Dodo/external checkout. */
export function isPlayApp(): boolean {
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") return true;
  if (typeof window === "undefined") return false;
  return Boolean((window as unknown as { MegsyAndroid?: unknown }).MegsyAndroid)
    || /CeyoAndroid\//.test(window.navigator?.userAgent || "");
}

const FRIENDLY = "Google Play checkout isn't available right now. Please try again in a moment.";

/** The shipped Android app is a WebView shell: Play Billing runs through
 *  the MegsyAndroid bridge, NOT the Capacitor plugin (which only exists
 *  in a Capacitor build and throws "not implemented on web" in the
 *  shell). Use the bridge whenever it is present. */
function bridgePurchase(payload: Record<string, unknown>): Promise<string> {
  const api = bridge();
  if (!api?.purchase) return Promise.reject(new Error(FRIENDLY));
  return new Promise<string>((resolve, reject) => {
    const w = window as unknown as {
      ceyoPlayPurchase?: (token: string) => void;
      ceyoPlayBillingError?: (msg: string) => void;
    };
    const timer = window.setTimeout(() => { cleanup(); reject(new Error(FRIENDLY)); }, 180_000);
    const cleanup = () => {
      window.clearTimeout(timer);
      delete w.ceyoPlayPurchase;
      delete w.ceyoPlayBillingError;
    };
    w.ceyoPlayPurchase = (token) => { cleanup(); resolve(token); };
    w.ceyoPlayBillingError = (msg) => {
      cleanup();
      reject(new Error(/cancel/i.test(msg || "") ? "cancelled" : msg || FRIENDLY));
    };
    api.purchase!(JSON.stringify(payload));
  });
}

const capacitorNative = () =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";

/** Default monthly offer: the per-tier intro ladder (Plus $1/$2/$6,
 * Pro $5/$10/$18, Ultra $10/$20/$36; one offer id per product, phases
 * sized per tier in playCatalog). Callers pass "" for yearly plans,
 * which have no introductory offer. */
export const PLAY_INTRO_LADDER_OFFER_ID = "intro-ladder-per-tier";

export async function purchasePlay(productId: string, accountId: string, offerId = PLAY_INTRO_LADDER_OFFER_ID): Promise<string> {
  if (bridge()?.purchase) return bridgePurchase({ productId, accountId, offerId });
  if (!capacitorNative()) throw new Error(FRIENDLY);
  const result = await billing.purchase({ productId, accountId, offerId });
  return result.purchaseToken;
}

/** One-time gift card purchase through Google Play's own sheet. */
export async function purchasePlayGift(productId: string, accountId: string): Promise<string> {
  if (bridge()?.purchase) return bridgePurchase({ productId, accountId, gift: true });
  if (!capacitorNative()) throw new Error(FRIENDLY);
  const result = await billing.purchaseGift({ productId, accountId });
  return result.purchaseToken;
}

/** Kept for callers: any unsupported-checkout error maps to friendly copy. */
export function playGiftUnsupported(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown } | null;
  return /unimplemented|not implemented|isn't available/i.test(`${String(e?.code ?? "")} ${String(e?.message ?? error)}`);
}

/** Ceyo subscriptions Google Play still marks unconfirmed on this phone. */
export async function pendingPlayPurchases(): Promise<PendingPurchase[]> {
  const api = bridge();
  if (api?.playRestore) {
    return new Promise<PendingPurchase[]>((resolve) => {
      const w = window as unknown as { ceyoPlayRestore?: (json: string) => void };
      const timer = window.setTimeout(() => { delete w.ceyoPlayRestore; resolve([]); }, 30_000);
      w.ceyoPlayRestore = (json) => {
        window.clearTimeout(timer);
        delete w.ceyoPlayRestore;
        try {
          const rows = JSON.parse(json) as PendingPurchase[];
          resolve(rows.filter((p) => typeof p.purchaseToken === "string" && p.purchaseToken.length >= 10));
        } catch { resolve([]); }
      };
      api.playRestore!();
    });
  }
  if (!capacitorNative()) return [];
  try {
    const result = await billing.restore();
    return (result.purchases ?? []).filter((p) => typeof p.purchaseToken === "string" && p.purchaseToken.length >= 10);
  } catch {
    return [];
  }
}
