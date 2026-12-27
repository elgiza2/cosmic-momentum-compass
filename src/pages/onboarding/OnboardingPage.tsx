/** First-run setup: name & photo → group privacy. Username lives in Settings only. */
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Camera, User, CaretLeft, CircleNotch, Users } from "@phosphor-icons/react";
import { supabase } from "@/integrations/supabase/client";
import { forceDarkTheme } from "@/lib/theme";
import { Button } from "@/components/ui/button";
import { loadPaywallFont } from "@/lib/paywallFont";
import "@/styles/onboarding.css";
import { toAvatar } from "@/lib/profile/avatar";
import { markOnboarded } from "@/lib/onboarded";
import { withTimeout } from "@/lib/chat/chatStability";
import { useUserLang } from "@/lib/authI18n";

/** Every setup request is bounded: a hung RPC/profile write must surface
 *  the inline error and re-enable Get Started, never spin forever. */
const SETUP_TIMEOUT_MS = 30_000;

const TOTAL_STEPS = 2;
/** complete_onboarding's definition is live-only (not in this repo); the
 *  generated types require p_age: number (profiles.age itself is nullable,
 *  but the RPC arg is not), so the honest value is the age the user enters
 *  here — never a fabricated default, and never null/0 sent blind into an
 *  unknown RPC. 1–120 matches the profiles age sanity bound. */
const parseAge = (v: string): number | null => {
  if (!/^\d{1,3}$/.test(v.trim())) return null;
  const n = Number(v.trim());
  return n >= 1 && n <= 120 ? n : null;
};
const INVITES = [["everyone", "Everyone", "الكل"], ["contacts", "Contacts", "جهات الاتصال"], ["nobody", "Nobody", "محدش"]] as const;

export default function OnboardingPage() {
  const nav = useNavigate();
  // First-run setup speaks the user's language (Arabic is the primary
  // market); it used to be English-only with a hard-coded LTR layout.
  const ar = useUserLang().startsWith("ar");
  const L = (en: string, arText: string) => (ar ? arText : en);
  const [uid, setUid] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [name, setName] = useState("");
  const [age, setAge] = useState("");
  const [avatar, setAvatar] = useState<string | null>(null);
  const [invites, setInvites] = useState<"everyone" | "contacts" | "nobody">("contacts");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const file = useRef<HTMLInputElement>(null);

  const goStep = (n: number) => { setDir(n >= step ? 1 : -1); setStep(n); };
  useEffect(() => { loadPaywallFont(); return forceDarkTheme(); }, []);
  useEffect(() => {
    let alive = true;
    setLoading(true); setLoadError("");
    void (async () => {
      // A hung session/profile read must surface Retry, never a black hang.
      const withTimeout = <T,>(p: PromiseLike<T>, ms = 8_000): Promise<T> =>
        Promise.race([Promise.resolve(p), new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);
      try {
        const { data, error } = await withTimeout(supabase.auth.getUser());
        if (!alive) return;
        if (error) throw error;
        if (!data.user) return nav("/auth?mode=signup", { replace: true });
        const { data: p, error: profileError } = await withTimeout(supabase.from("profiles").select("display_name,avatar_url,onboarding_completed,age").eq("id", data.user.id).maybeSingle());
        if (profileError) throw new Error("Profile unavailable");
        // A missing profile row (no signup trigger fired) must not dead-end
        // setup on an error screen retry can never fix: run first-run setup
        // with blank fields and let complete_onboarding create/finish it.
        if (!alive) return;
        if (p?.onboarding_completed) return nav("/", { replace: true });
        setUid(data.user.id);
        if (p?.display_name) setName(p.display_name);
        if (p?.avatar_url) setAvatar(p.avatar_url);
        if (typeof p?.age === "number" && parseAge(String(p.age)) !== null) setAge(String(p.age));
      } catch { if (alive) setLoadError(L("Couldn't load your account. Try again.", "معرفناش نحمّل حسابك. جرّب تاني.")); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [nav, retry]);

  const finish = async () => {
    if (!uid || busy) return;
    const ageYears = parseAge(age);
    if (ageYears === null) { setErr(L("Enter your real age to continue.", "اكتب سنك الحقيقي عشان نكمّل.")); goStep(0); return; }
    setBusy(true); setErr("");
    try {
      {
        // complete_onboarding creates the profile row when the signup trigger
        // missed it; invites update before it silently hits 0 rows.
        // p_age is the age entered on step 1 (see parseAge note above).
        // Non-empty description/instructions/look: empty strings and {}
        // can trip bot-row constraints inside the RPC and dead-end signup.
        const { data, error } = await withTimeout(supabase.rpc("complete_onboarding", {
          p_name: name.trim(), p_avatar: avatar ?? "", p_age: ageYears as number, p_type: "other",
          p_bot_name: "Ceyo",
          p_description: "Ceyo — your Ceyo bot",
          p_instructions: "You are Ceyo, the user's own Ceyo bot. Be helpful, clear and concise. Reply in the user's language.",
          p_look: { color: "orange", shape: "blob", hex: "#ff5a1f" } as never,
        }), SETUP_TIMEOUT_MS, "Setup timed out");
        if (error || !data) {
          // A previous attempt may have completed server-side before the
          // client saw the error; never trap a finished account here.
          const { data: done } = await supabase.from("profiles").select("onboarding_completed").eq("id", uid).maybeSingle();
          if (!done?.onboarding_completed) throw new Error("Setup failed");
        }
      }
      // Group-invite preference is changeable in Settings: saving it must
      // never block entering the app after onboarding completed.
      try {
        await withTimeout(supabase.from("profiles").update({ group_invites: invites } as never).eq("id", uid).select("id"), SETUP_TIMEOUT_MS, "Setup timed out");
      } catch { /* preference keeps its default; user can change it later */ }
      const { data: saved, error: verifyErr } = await withTimeout(supabase.from("profiles").select("display_name,onboarding_completed").eq("id", uid).maybeSingle(), SETUP_TIMEOUT_MS, "Setup timed out");
      if (verifyErr || !saved?.onboarding_completed) throw new Error("Setup was not saved");
      markOnboarded(uid);
      nav("/", { replace: true });
    } catch (e) {
      const timedOut = e instanceof Error && /timed out|timeout/i.test(e.message);
      setErr(timedOut ? L("Setup took too long. Check your connection and try again.", "الإعداد خد وقت طويل. اتأكد من النت وجرّب تاني.") : L("Couldn't finish setup. Try again.", "معرفناش نخلّص الإعداد. جرّب تاني."));
    }
    finally { setBusy(false); }
  };

  if (loading || loadError) return <div className="ob"><main className="ob-main ob-recovery">
    <h1>Ceyo</h1>{loadError ? <p role="alert" className="ob-sub">{loadError}</p> : <div role="status" aria-label="Preparing setup" className="my-6 h-8 w-8 animate-pulse rounded-full bg-muted" />}
    {loadError && <Button variant="neutral" className="ob-btn" onClick={() => setRetry((v) => v + 1)}>{L("Retry", "جرّب تاني")}</Button>}
  </main></div>;

  const invIdx = Math.max(0, INVITES.findIndex(([v]) => v === invites));
  const canFinish = !busy;

  return (
    <div className="ob" dir={ar ? "rtl" : "ltr"}>
      <header className="ob-top">
        {step > 0 ? <Button variant="ghost" size="icon" className="ob-back" disabled={busy} onClick={() => goStep(step - 1)} aria-label={L("Back", "رجوع")}><CaretLeft size={20} weight="bold" /></Button> : <span className="ob-spacer" />}
        <div className="ob-bars" aria-hidden="true">{Array.from({ length: TOTAL_STEPS }, (_, d) => <span key={d} className={d < step ? "done" : d === step ? "on" : ""}><i /></span>)}</div>
        <span className="ob-step-num">{step + 1}/{TOTAL_STEPS}</span>
      </header>
      <main className={`ob-main ${dir > 0 ? "in-next" : "in-prev"}`} key={step}>
        {step === 0 && (
          <>
            <div className="ob-head">
              <h1>{L("What should we call you?", "نناديك بإيه؟")}</h1>
              <p className="ob-sub">{L("Add your name and a photo so your bots recognize you.", "اكتب اسمك وحط صورة عشان بوتاتك تعرفك.")}</p>
            </div>
            <div className="ob-body">
              <Button variant="ghost" type="button" className="ob-photo" disabled={busy} onClick={() => file.current?.click()} aria-label={L("Your photo", "صورتك")}>
                {avatar ? <img src={avatar} alt="" /> : <span className="ob-initial">{name.trim()[0]?.toUpperCase() || <User size={38} weight="duotone" />}</span>}
                <span className="ob-photo-badge"><Camera size={15} weight="bold" /></span>
              </Button>
              <input ref={file} type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { try { setAvatar(await toAvatar(f)); setErr(""); } catch { setErr(L("Couldn't open this photo. Choose another image.", "معرفناش نفتح الصورة دي. اختار صورة تانية.")); } } }} />
              {err && <p role="alert" className="ob-err">{err}</p>}
              <input className="ob-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={L("Your name", "اسمك")} maxLength={40} autoFocus disabled={busy} aria-describedby="ob-name-hint" />
              <p id="ob-name-hint" className="ob-hint">{name.trim().length < 2 ? L("Enter at least 2 characters to continue", "اكتب حرفين على الأقل عشان نكمّل") : ""}</p>
              <input className="ob-input" value={age} onChange={(e) => { setErr(""); setAge(e.target.value.replace(/\D/g, "").slice(0, 3)); }} placeholder={L("Your age", "سنك")} inputMode="numeric" autoComplete="off" disabled={busy} aria-label={L("Your age", "سنك")} aria-describedby="ob-age-hint" />
              <p id="ob-age-hint" className="ob-hint">{parseAge(age) === null ? L("Enter your real age — it sets age-appropriate defaults", "اكتب سنك الحقيقي — بيظبط إعدادات مناسبة لسنك") : ""}</p>
            </div>
            <Button variant="neutral" className="ob-btn" disabled={name.trim().length < 2 || parseAge(age) === null} onClick={() => { setErr(""); goStep(1); }}>{L("Continue", "كمّل")}</Button>
          </>
        )}
        {step === 1 && (
          <>
            <div className="ob-head">
              <h1>{L("Group privacy", "خصوصية المجموعات")}</h1>
              <p className="ob-sub">{L("Choose who can add you to groups. You can change this anytime.", "اختار مين يقدر يضيفك لمجموعات. تقدر تغيّر ده في أي وقت.")}</p>
            </div>
            <div className="ob-body">
              {err && <p role="alert" className="ob-err">{err}</p>}
              <div className="ob-card">
                <p className="ob-label"><Users size={15} weight="duotone" /> {L("Who can add you to groups?", "مين يقدر يضيفك لمجموعات؟")}</p>
                <div className="ob-seg" role="radiogroup" aria-label={L("Who can add you to groups", "مين يقدر يضيفك لمجموعات")}>
                  <span className="ob-seg-thumb" style={{ transform: `translateX(${invIdx * 100}%)` }} aria-hidden="true" />
                  {INVITES.map(([v, en, arText]) => <button type="button" key={v} role="radio" aria-checked={invites === v} disabled={busy} className={invites === v ? "on" : ""} onClick={() => setInvites(v)}>{ar ? arText : en}</button>)}
                </div>
              </div>
            </div>
            <Button variant="neutral" className="ob-btn" disabled={!canFinish} aria-busy={busy || undefined} onClick={() => void finish()}>{busy ? <><CircleNotch size={18} weight="bold" className="animate-spin" aria-hidden="true" /> {L("Starting…", "بنبدأ…")}</> : L("Get Started", "يلا نبدأ")}</Button>
          </>
        )}
      </main>
    </div>
  );
}
