/** Telegram Mini App payments screen — telegram.ceyo.si/telegram-pay only.
 *  Stars always; TON only when VITE_CEYO_TELEGRAM_TON_ENABLED=true (server
 *  re-checks its own flag, so removing either flag removes TON). */
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { telegramPlans, tonClientEnabled } from "@/lib/channels/telegramPayments";
import type { Tier } from "@/lib/payments/plans";
import {  } from "@/lib/channels/telegramStars";
import { TelegramStar } from "./TelegramStar";
import { telegramReferralLink } from "@/lib/referrals/rules";

type Tg = { ready?: () => void; expand?: () => void; openInvoice?: (u: string, cb?: (s: string) => void) => void };
const tg = () => (window as unknown as { Telegram?: { WebApp?: Tg } }).Telegram?.WebApp;

async function api(action: string, extra: Record<string, unknown> = {}) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("sign_in_required");
  const r = await fetch("/api/telegram/payments", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action, initData: (window as any).Telegram?.WebApp?.initData ?? "", ...extra }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error || `http_${r.status}`);
  return j;
}

export default function TelegramPayments() {
  const [status, setStatus] = useState<any>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [wallet, setWallet] = useState(""); const [refLink, setRefLink] = useState("");
  const tonUi = useRef<any>(null);
  const tonOn = tonClientEnabled();

  const refresh = useCallback(async () => {
    try { const s = await api("status"); setStatus(s); if (s.wallet) setWallet(s.wallet); }
    catch { setMsg("سجّل دخولك من تيليجرام الأول."); }
  }, []);
  useEffect(() => { tg()?.ready?.(); tg()?.expand?.(); void refresh();
    void supabase.rpc("my_referral_summary").then(({ data }) => { const c=(data as any)?.code; if (c) setRefLink(telegramReferralLink(c) ?? ""); });
  }, [refresh]);

  const payStars = async (tier: Tier) => {
    setBusy(`stars-${tier}`); setMsg("");
    try {
      const { invoiceUrl } = await api("stars_invoice", { tier, interval: "monthly" });
      if (tg()?.openInvoice) tg()!.openInvoice!(invoiceUrl, (s) => {
        setMsg(s === "paid" ? "تم الدفع ✅" : s === "cancelled" ? "اتلغى الدفع." : "الدفع ما كملش.");
        void refresh();
      });
      else window.location.href = invoiceUrl;
    } catch (e) { setMsg(`مقدرتش أفتح الدفع: ${e instanceof Error ? e.message : ""}`); }
    setBusy("");
  };

  const connectTon = async () => {
    if (!tonUi.current) {
      const mod: any = await import("@tonconnect/ui");
      tonUi.current = new mod.TonConnectUI({
        manifestUrl: "https://telegram.ceyo.si/tonconnect-manifest.json",
        buttonRootId: "ceyo-ton-connect",
      });
      tonUi.current.onStatusChange(async (w: any) => {
        const address = w?.account?.address;
        if (address) { setWallet(address); await api("wallet_link", { address }).catch(() => undefined); }
      });
    }
    return tonUi.current;
  };

  const payTon = async (tier: Tier) => {
    setBusy(`ton-${tier}`); setMsg("");
    try {
      const ui = await connectTon();
      if (!ui.connected) { await ui.openModal(); setMsg("اربط محفظتك وبعدين دوس ادفع تاني."); setBusy(""); return; }
      const q = await api("ton_quote", { tier, interval: "monthly" });
      const { comment } = await import("@ton/ton");
      await ui.sendTransaction({
        validUntil: q.validUntil, network: "-239",
        messages: [{ address: q.destination, amount: q.amountNano, payload: comment(q.comment).toBoc().toString("base64") }],
      });
      setMsg(`اتبعت ${q.amountTon.toFixed(4)} TON — بنأكد على الشبكة…`);
      for (let i = 0; i < 30; i++) {
        const v = await api("ton_verify", { quoteId: q.quoteId });
        if (v.paid) { setMsg("تم الدفع وتفعيل الخطة ✅"); await refresh(); break; }
        await new Promise((r) => setTimeout(r, 4000));
        if (i === 29) setMsg("لسه التأكيد ما وصلش — متدفعش تاني، افتح الصفحة بعد شوية.");
      }
    } catch (e) { setMsg(`دفع TON ما كملش: ${e instanceof Error ? e.message : ""}`); }
    setBusy("");
  };

  const manage = async (action: "stars_cancel" | "stars_refund") => {
    setBusy(action);
    try { await api(action); setMsg(action === "stars_cancel" ? "اتلغى التجديد — خطتك شغالة لآخر الفترة." : "تم الاسترداد ⭐"); await refresh(); }
    catch (e) { setMsg(`ما تمش: ${e instanceof Error ? e.message : ""}`); }
    setBusy("");
  };

  const sub = status?.subscription;
  return (
    <main style={{ minHeight: "100dvh", padding: 20, fontFamily: "system-ui", background: "var(--tg-theme-bg-color,#fff)", color: "var(--tg-theme-text-color,#111)" }}>
      <h1 style={{ fontSize: 28, margin: "8px 0" }}>Ceyo</h1>
      <p style={{ opacity: 0.75 }}>{sub ? `خطتك: ${sub.plan} — لحد ${new Date(sub.current_period_end).toLocaleDateString()}` : "Free to start, no card"}</p>
      {telegramPlans().map((p) => (
        <section key={p.tier} style={{ border: "1px solid #0002", borderRadius: 16, padding: 16, margin: "12px 0" }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <strong style={{ textTransform: "capitalize" }}>{p.tier}</strong><span><TelegramStar /> {p.stars.toLocaleString()} Stars/month</span>
          </div>
          <button disabled={!!busy} onClick={() => payStars(p.tier)} style={{ width: "100%", padding: 12, marginTop: 12, borderRadius: 12, border: 0, background: "#ec4899", color: "#fff", fontWeight: 700 }}>
            <TelegramStar /> ادفع {p.stars} Stars / شهر
          </button>
          {tonOn && (
            <button disabled={!!busy} onClick={() => payTon(p.tier)} style={{ width: "100%", padding: 12, marginTop: 8, borderRadius: 12, border: "1px solid #0098ea", background: "transparent", color: "#0098ea", fontWeight: 700 }}>
              ادفع بـ TON (${p.usd} بسعر السوق)
            </button>
          )}
        </section>
      ))}
      {refLink && <section style={{ border: "1px solid #0002", borderRadius: 16, padding: 16, margin: "12px 0" }}>
        <strong>🎁 Invite & earn</strong>
        <p style={{ opacity: 0.8, wordBreak: "break-all" }}>{refLink}</p>
        <p style={{ opacity: 0.8 }}>Every 5 friends who take the offer = 15 free days twice, then $10 usage credit each time, up to $250.</p>
        <button onClick={() => { void navigator.clipboard?.writeText(refLink); setMsg("اتنسخ رابط الإحالة ✅"); }} style={{ width: "100%", padding: 12, borderRadius: 12, border: 0, background: "#ec4899", color: "#fff", fontWeight: 700 }}>Copy my Telegram referral link</button>
      </section>}
      {tonOn && <div id="ceyo-ton-connect" style={{ margin: "16px 0" }} />}
      {wallet && <p style={{ fontSize: 12, wordBreak: "break-all", opacity: 0.7 }}>المحفظة: {wallet}</p>}
      {status?.latestStarsOrder && (
        <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
          <button disabled={!!busy} onClick={() => manage("stars_cancel")} style={{ flex: 1, padding: 12, borderRadius: 12 }}>إلغاء التجديد</button>
          <button disabled={!!busy} onClick={() => manage("stars_refund")} style={{ flex: 1, padding: 12, borderRadius: 12 }}>استرداد النجوم</button>
        </div>
      )}
      <section style={{ border: "1px solid #0002", borderRadius: 16, padding: 16, margin: "12px 0" }}>
        <p style={{ margin: 0 }}>💳 Visa / Mastercard / other methods: pay on the web.</p>
        <button onClick={() => { const w = tg() as any; if (w?.openLink) w.openLink("https://web.ceyo.si/pricing"); else window.open("https://web.ceyo.si/pricing", "_blank"); }} style={{ width: "100%", padding: 12, marginTop: 12, borderRadius: 12, border: 0, background: "#111", color: "#fff", fontWeight: 700 }}>
          Pay on web
        </button>
      </section>
      {msg && <p role="status" style={{ marginTop: 16 }}>{msg}</p>}
      <p style={{ fontSize: 12, opacity: 0.6, marginTop: 24 }}>دعم الدفع: support@ceyo.si</p>
    </main>
  );
}
