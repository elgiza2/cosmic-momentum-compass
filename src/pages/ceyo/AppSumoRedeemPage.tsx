import { useEffect, useRef, useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/legacyClient";
import { isGiftCode, normalizeGiftCode, redeemGiftCard } from "@/lib/payments/giftCards";
import { trackOnce } from "@/lib/observability/client";
import { OBS_EVENTS } from "@/lib/observability/events";
import { captchaOptions } from "@/lib/auth/turnstile";

/**
 * Public AppSumo redemption page (AppSumo codes flow).
 * AppSumo requires a page on our site where a buyer creates an account
 * (name, email, password) and enters their unique code — no card, no
 * phone. Codes are the existing CEYO-XXXXX-XXXXX gift codes;
 * redeem_gift_card grants/extends the plan atomically and once.
 *
 * Session handling (audit Dec 24, 2026): an already signed-in buyer is
 * never asked for email/password again — the page shows the signed-in
 * account and redeems to it after one explicit click, so a code link
 * opened on a shared browser cannot silently land on someone else's
 * account. The pending code kept across email confirmation lives in
 * localStorage (sessionStorage does not survive the new tab an email
 * link opens), is bound to the email that signed up, expires after
 * 7 days, auto-redeems only when the returning session's email matches,
 * and is cleared on success. A pending code for a different email is
 * never auto-redeemed; it is offered for discard instead.
 */
const PENDING_KEY = "ceyo:appsumo-pending-code";
const PENDING_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type Pending = { code: string; email: string; expiresAt: number };

function readPending(): Pending | null {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Pending>;
      if (typeof parsed.code === "string" && isGiftCode(parsed.code)
        && typeof parsed.email === "string" && parsed.email
        && typeof parsed.expiresAt === "number" && parsed.expiresAt > Date.now()) {
        return { code: normalizeGiftCode(parsed.code), email: parsed.email.toLowerCase(), expiresAt: parsed.expiresAt };
      }
      localStorage.removeItem(PENDING_KEY); // expired or malformed
    }
    // Legacy builds kept a bare code in sessionStorage with no account
    // binding: never auto-redeem it (shared-browser leak), just drop it.
    sessionStorage.removeItem(PENDING_KEY);
  } catch { /* private mode */ }
  return null;
}

function savePending(code: string, email: string) {
  try {
    const pending: Pending = { code: normalizeGiftCode(code), email: email.trim().toLowerCase(), expiresAt: Date.now() + PENDING_TTL_MS };
    localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  } catch { /* private mode: the buyer can re-enter the code */ }
}

function clearPending() {
  try { localStorage.removeItem(PENDING_KEY); } catch { /* ignore */ }
  try { sessionStorage.removeItem(PENDING_KEY); } catch { /* ignore */ }
}

function friendlyError(e: unknown): string {
  const message = e instanceof Error ? e.message : "";
  if (/already redeemed by this account/i.test(message)) return "This code was already redeemed on this account — your plan already includes it.";
  if (/invalid, unpaid, or already redeemed/i.test(message)) return "This code is not valid, or it was already redeemed. Check the code from your AppSumo purchase and try again.";
  if (/expired|revoked/i.test(message)) return "This code has expired or was revoked. Contact hello@ceyo.si with your AppSumo receipt.";
  if (/too many|rate|limit reached for this month/i.test(message)) return "Too many redemption attempts. Wait a few minutes and try again, or contact hello@ceyo.si.";
  return message || "This code could not be redeemed";
}

export default function AppSumoRedeemPage() {
  const [mode, setMode] = useState<"signup" | "signin">("signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState(() =>
    typeof window !== "undefined"
      ? normalizeGiftCode(new URLSearchParams(window.location.search).get("code") || "")
      : "",
  );
  // undefined = still checking, null = signed out, string = signed-in email.
  const [sessionEmail, setSessionEmail] = useState<string | null | undefined>(undefined);
  const [pendingMismatch, setPendingMismatch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const redeeming = useRef(false);
  const autoTried = useRef(false);

  const redeem = async (value: string) => {
    if (redeeming.current) return; // double effect / double click guard
    redeeming.current = true;
    try {
      const result = await redeemGiftCard(value);
      // Once per account+plan, not per plan: the old key (plan only)
      // suppressed a second buyer/redeem on the same browser forever.
      // No code/value is sent: AppSumo paid off-platform, so GA4 gets a
      // valueless appsumo_redeem with a stable transaction_id instead of
      // a fake purchase. Server copy: Mixpanel only (no Meta event —
      // AppSumo buyers are not Meta-attributed unless a campaign says so).
      const { data: sessionData } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
      const redeemerId = sessionData.session?.user?.id ?? "anon";
      trackOnce(OBS_EVENTS.appsumoRedeem, `${redeemerId}:${result.plan}`, { plan: result.plan, order_id: `appsumo:${redeemerId}:${result.plan}` });
      clearPending();
      setPendingMismatch(false);
      setStatus(
        `Your Ceyo ${result.plan} plan is active until ${new Date(result.current_period_end).toLocaleDateString()}. Open Ceyo and start your first bot.`,
      );
    } finally {
      redeeming.current = false;
    }
  };

  // Resolve the existing session first: a signed-in buyer redeems to
  // that account without re-entering credentials. A pending code from
  // email confirmation auto-redeems only for the same email.
  useEffect(() => {
    let alive = true;
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!alive) return;
      const signedInEmail = data.session?.user?.email?.toLowerCase() ?? null;
      setSessionEmail(signedInEmail);
      const pending = readPending();
      if (!pending) return;
      if (!signedInEmail) {
        setCode((current) => current || pending.code);
        setEmail((current) => current || pending.email);
        return;
      }
      if (pending.email !== signedInEmail) {
        setPendingMismatch(true);
        return;
      }
      if (autoTried.current) return;
      autoTried.current = true;
      setCode(pending.code);
      setBusy(true);
      try { await redeem(pending.code); }
      catch (e) { if (alive) setError(friendlyError(e)); }
      finally { if (alive) setBusy(false); }
    })();
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (alive) setSessionEmail(session?.user?.email?.toLowerCase() ?? null);
    });
    return () => { alive = false; listener?.subscription?.unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || redeeming.current) return;
    setError(""); setStatus("");
    if (!isGiftCode(code)) { setError("Enter a valid AppSumo code like CEYO-ABCDE-23456"); return; }
    if (!sessionEmail && mode === "signup" && !name.trim()) { setError("Enter your name"); return; }
    setBusy(true);
    try {
      const { data: existing } = await supabase.auth.getSession();
      if (!existing.session) {
        // Bind the pending code to this email before auth starts, so it
        // survives email confirmation in a new tab — and only ever
        // auto-redeems to this same account.
        savePending(code, email);
        if (mode === "signup") {
          const { data, error: signUpError } = await supabase.auth.signUp({
            email: email.trim(),
            password,
            options: {
              data: { full_name: name.trim() },
              emailRedirectTo: `${window.location.origin}/appsumo`,
              ...(await captchaOptions()),
            },
          });
          if (signUpError) throw signUpError;
          if (!data.session) {
            setStatus("Account created. Confirm your email from the message we sent, then this page will activate your code automatically.");
            return;
          }
        } else {
          const { error: signInError } = await supabase.auth.signInWithPassword({
            email: email.trim(),
            password,
            options: await captchaOptions(),
          });
          if (signInError) throw signInError;
        }
      }
      await redeem(code);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setError(""); setStatus("");
    await supabase.auth.signOut().catch(() => {});
    setSessionEmail(null);
    setPendingMismatch(false);
  };

  const field = {
    width: "100%", height: 52, borderRadius: 14, border: "1px solid rgba(20,32,46,.18)",
    padding: "0 16px", fontSize: 16, fontFamily: "inherit", boxSizing: "border-box" as const,
    background: "#fff", color: "#14202E",
  };
  const signedIn = typeof sessionEmail === "string";

  return (
    <main style={{
      minHeight: "100dvh", display: "flex", flexDirection: "column", alignItems: "center",
      padding: "56px 24px 40px", boxSizing: "border-box", color: "#14202E",
      fontFamily: "Inter, system-ui, sans-serif", background: "#F7F3EE",
    }}>
      <img src="/brand/ceyo-char-red.webp" alt="Ceyo" width={120} height={120} style={{ objectFit: "contain" }} />
      <h1 style={{ fontSize: 34, lineHeight: 1.15, margin: "16px 0 0", textAlign: "center" }}>
        Redeem your AppSumo code for Ceyo
      </h1>
      <p style={{ color: "rgba(20,32,46,.66)", fontSize: 15, lineHeight: 1.55, textAlign: "center", margin: "10px 0 0", maxWidth: 440 }}>
        {signedIn
          ? "You are already signed in. Enter the code from your AppSumo purchase and it activates on this account."
          : "Create your Ceyo account and enter the code from your AppSumo purchase. No card and no phone number needed."}
      </p>

      <form onSubmit={submit} style={{ width: "100%", maxWidth: 420, marginTop: 28, display: "grid", gap: 12 }}>
        {signedIn ? (
          <p role="status" style={{ margin: 0, fontSize: 15, textAlign: "center" }}>
            Signed in as <strong>{sessionEmail}</strong>
          </p>
        ) : (
          <>
            {mode === "signup" && (
              <input aria-label="Name" placeholder="Name" autoComplete="name" required maxLength={80} disabled={busy}
                value={name} onChange={(e) => setName(e.target.value)} style={field} />
            )}
            <input aria-label="Email" placeholder="Email" type="email" autoComplete="email" required maxLength={254} disabled={busy}
              value={email} onChange={(e) => setEmail(e.target.value)} style={field} />
            <input aria-label="Password" placeholder="Password" type="password" required maxLength={128} disabled={busy}
              minLength={mode === "signup" ? 8 : undefined}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              value={password} onChange={(e) => setPassword(e.target.value)} style={field} />
          </>
        )}
        <input aria-label="AppSumo code" placeholder="AppSumo code (CEYO-XXXXX-XXXXX)" required maxLength={32} disabled={busy}
          autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} style={field} />
        {pendingMismatch && (
          <p role="alert" style={{ color: "#8C1D18", fontWeight: 600, margin: 0 }}>
            A code is waiting for a different account on this browser, so it was not redeemed here.{" "}
            <button type="button" onClick={() => { clearPending(); setPendingMismatch(false); }}
              style={{ border: 0, background: "none", color: "#8C1D18", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 15, padding: 0 }}>
              Discard it
            </button>
          </p>
        )}
        {error && <p role="alert" style={{ color: "#8C1D18", fontWeight: 600, margin: 0 }}>{error}</p>}
        {status && <p role="status" style={{ color: "#14632F", fontWeight: 600, margin: 0 }}>{status}</p>}
        <button type="submit" disabled={busy || sessionEmail === undefined} style={{
          width: "100%", height: 56, border: 0, borderRadius: 999, cursor: "pointer",
          background: "#14202E", color: "#fff", fontSize: 16, fontWeight: 600, fontFamily: "inherit",
        }}>
          {busy ? "Activating…" : signedIn ? "Redeem code" : mode === "signup" ? "Create account and redeem" : "Sign in and redeem"}
        </button>
        {signedIn ? (
          <button type="button" onClick={() => void signOut()} disabled={busy} style={{
            width: "100%", height: 44, border: 0, background: "none", color: "#14202E",
            fontSize: 15, fontWeight: 500, cursor: "pointer", fontFamily: "inherit",
          }}>
            Use a different account
          </button>
        ) : (
          <button type="button" onClick={() => setMode(mode === "signup" ? "signin" : "signup")} disabled={busy} style={{
            width: "100%", height: 44, border: 0, background: "none", color: "#14202E",
            fontSize: 15, fontWeight: 500, cursor: "pointer", fontFamily: "inherit",
          }}>
            {mode === "signup" ? "Already have a Ceyo account? Sign in" : "New to Ceyo? Create an account"}
          </button>
        )}
      </form>
      <p style={{ color: "rgba(20,32,46,.58)", fontSize: 12.5, textAlign: "center", marginTop: 18, maxWidth: 440 }}>
        Each code works once and activates the plan from your AppSumo deal.
        Need help? <a href="mailto:hello@ceyo.si">hello@ceyo.si</a>
      </p>
    </main>
  );
}
