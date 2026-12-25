/**
 * Signup slides — the design approved by the owner on 2026-12-25
 * (preview: ceyo-onboarding-preview/signup.html), in the real app:
 *   1. Welcome to Ceyo
 *   2. Name your bot + pick its shape (our real bot face on every shape)
 *      and colour
 *   3. Which apps should it connect to? (real integration catalogue,
 *      real app icons, search, multi-select)
 * Profile completion (display name/photo, real age, group invites —
 * username lives in Settings only) is kept as one extra slide only when
 * the name or age is still missing, so the approved flow is untouched
 * for accounts that already have them.
 * Finishing creates the primary bot through the atomic complete_onboarding
 * RPC (which marks profiles.onboarding_completed before we navigate, so
 * OnboardingGate can never bounce the user back here), seeds the bot's
 * greeting + Connect card into its real thread, and replaces this route
 * with the normal bot chat — Back from there goes to the home list,
 * never to onboarding again.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Camera, User, CaretLeft, Check, CircleNotch, MagnifyingGlass, Users } from "@phosphor-icons/react";
import { supabase } from "@/integrations/supabase/client";
import "@/styles/signup-slides.css";
import { toAvatar } from "@/lib/profile/avatar";
import { integrations, type Integration } from "@/lib/integrationsData";
import { IntegrationLogo } from "@/components/chat/integrations/IntegrationRow";
import { setBotLook } from "@/pages/agent/hub/botLooks";
import { writeCache } from "@/lib/offlineCache";
import { markOnboarded } from "@/lib/onboarded";
import { withTimeout } from "@/lib/chat/chatStability";
import { loadPaywallFont } from "@/lib/paywallFont";
import { useUserLang } from "@/lib/authI18n";
import {
  SIGNUP_SHAPES,
  SIGNUP_COLORS,
  lookShapeFor,
  agentColorForHex,
  buildWelcomeMessage,
  type SignupShapeId,
} from "./signupFlow";

/** Every setup request is bounded: a hung RPC/profile write must surface
 *  the inline error and re-enable the button, never spin forever. */
const SETUP_TIMEOUT_MS = 30_000;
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
const PAGE = 60;

/** Our real bot: wide body with the tuft, white half-moon eyes, small
 *  mouth — the same face on every shape, exactly like the preview. */
function BotCharacter({ shape, color }: { shape: SignupShapeId; color: string }) {
  const body =
    shape === "circle" ? <circle cx="110" cy="95" r="88" fill={color} />
    : shape === "drop" ? <path d="M110 4 C137 47 184 84 184 126 C184 163 151 188 110 188 C69 188 36 163 36 126 C36 84 83 47 110 4Z" fill={color} />
    : shape === "oval" ? <rect x="6" y="28" width="208" height="134" rx="67" fill={color} />
    : shape === "squircle" ? <rect x="22" y="7" width="176" height="176" rx="58" fill={color} />
    : shape === "egg" ? <path d="M110 5 C152 5 188 58 188 112 C188 156 153 188 110 188 C67 188 32 156 32 112 C32 58 68 5 110 5Z" fill={color} />
    : <path d="M111 12 C124 12 132 25 140 34 C154 28 166 36 174 50 C199 66 214 91 214 116 C214 156 168 184 110 184 C52 184 6 156 6 116 C6 82 38 54 78 43 C86 24 96 12 111 12Z" fill={color} />;
  return (
    <svg viewBox="0 0 220 190" aria-hidden="true">
      {body}
      <g className="su-eye"><path d="M43 105 Q68 96 91 105 Q82 132 58 128 Q40 122 43 105Z" fill="#fff" /></g>
      <g className="su-eye"><path d="M130 105 Q155 96 178 105 Q169 132 145 128 Q127 122 130 105Z" fill="#fff" /></g>
      <path d="M99 126 Q110 137 122 126" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}

export default function OnboardingPage() {
  const nav = useNavigate();
  // The approved slides are English; profile completion and errors speak
  // the user's language (Arabic is the primary market).
  const ar = useUserLang().startsWith("ar");
  const L = (en: string, arText: string) => (ar ? arText : en);
  const [uid, setUid] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [botName, setBotName] = useState("");
  const [shape, setShape] = useState<SignupShapeId>("blob");
  const [hex, setHex] = useState(SIGNUP_COLORS[0].hex);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE);
  // Profile completion (only shown when still missing).
  const [needsProfile, setNeedsProfile] = useState(false);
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
  const moreRef = useRef<HTMLDivElement>(null);

  const totalSteps = needsProfile ? 4 : 3;
  const goStep = (n: number) => { setDir(n >= step ? 1 : -1); setStep(n); };

  useEffect(() => { loadPaywallFont(); }, []);
  useEffect(() => {
    let alive = true;
    setLoading(true); setLoadError("");
    void (async () => {
      // A hung session/profile read must surface Retry, never a black hang.
      try {
        const { data, error } = await withTimeout(supabase.auth.getUser(), 8_000, "timeout");
        if (!alive) return;
        if (error) throw error;
        if (!data.user) return nav("/auth?mode=signup", { replace: true });
        const { data: p, error: profileError } = await withTimeout(supabase.from("profiles").select("display_name,avatar_url,onboarding_completed,age").eq("id", data.user.id).maybeSingle(), 8_000, "timeout");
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
        setNeedsProfile((p?.display_name?.trim().length ?? 0) < 2 || parseAge(typeof p?.age === "number" ? String(p.age) : "") === null);
      } catch { if (alive) setLoadError(L("Couldn't load your account. Try again.", "معرفناش نحمّل حسابك. جرّب تاني.")); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav, retry]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? integrations.filter((item) => `${item.name} ${item.description}`.toLowerCase().includes(q)) : integrations;
  }, [query]);
  useEffect(() => { setVisibleCount(PAGE); }, [query]);
  useEffect(() => {
    const marker = moreRef.current;
    if (!marker || visibleCount >= filtered.length) return;
    if (typeof IntersectionObserver === "undefined") { setVisibleCount(filtered.length); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setVisibleCount((count) => count + PAGE);
    }, { root: marker.closest(".su-grid-wrap"), rootMargin: "240px" });
    observer.observe(marker);
    return () => observer.disconnect();
  }, [visibleCount, filtered.length, step]);

  const toggleApp = (item: Integration) => setPicked((current) => {
    const next = new Set(current);
    if (next.has(item.app)) next.delete(item.app); else next.add(item.app);
    return next;
  });

  const finish = async () => {
    if (!uid || busy) return;
    const ageYears = parseAge(age);
    if (name.trim().length < 2 || ageYears === null) {
      setErr(L("Enter your name and your real age to continue.", "اكتب اسمك وسنك الحقيقي عشان نكمّل."));
      setNeedsProfile(true);
      goStep(3);
      return;
    }
    setBusy(true); setErr("");
    try {
      const bot = botName.trim() || "Ceyo";
      const look = { shape: lookShapeFor(shape), hex };
      // complete_onboarding creates the profile row when the signup trigger
      // missed it; the invites update runs after it for the same reason
      // (before it, the update silently hits 0 rows).
      const { data, error } = await withTimeout(supabase.rpc("complete_onboarding", {
        p_name: name.trim(), p_avatar: avatar ?? "", p_age: ageYears as number, p_type: "other",
        p_bot_name: bot,
        p_description: `${bot} — your Ceyo bot`,
        p_instructions: `You are ${bot}, the user's own Ceyo bot. Be helpful, clear and concise. Reply in the user's language.`,
        p_look: { color: agentColorForHex(hex), shape: look.shape, hex } as never,
      }), SETUP_TIMEOUT_MS, "Setup timed out");
      if (error || !data) throw new Error("Setup failed");
      const botId = String(data);
      if (needsProfile) {
        const { data: invRows, error: invErr } = await withTimeout(supabase.from("profiles").update({ group_invites: invites } as never).eq("id", uid).select("id"), SETUP_TIMEOUT_MS, "Setup timed out");
        if (invErr || !invRows?.length) throw invErr ?? new Error("Profile update failed");
      }
      const { data: saved, error: verifyErr } = await withTimeout(supabase.from("profiles").select("display_name,onboarding_completed").eq("id", uid).maybeSingle(), SETUP_TIMEOUT_MS, "Setup timed out");
      if (verifyErr || !saved?.onboarding_completed || saved.display_name !== name.trim()) throw new Error("Setup was not saved");
      setBotLook(botId, look);
      // Persist the picked look on the bot row too (merged, so voice
      // settings the RPC may have set survive), not only on this device.
      try {
        await withTimeout((async () => {
          const { data: row } = await supabase.from("bots").select("look").eq("id", botId).eq("owner_id", uid).maybeSingle();
          await supabase.from("bots").update({
            look: { ...((row?.look as Record<string, unknown>) || {}), color: agentColorForHex(hex), shape: look.shape, hex },
          } as never).eq("id", botId).eq("owner_id", uid);
        })(), 10_000, "timeout");
      } catch { /* device look above still applies */ }
      // onboarding_completed is now set in the database; cache it too so the
      // gate lets the chat straight through.
      markOnboarded(uid);
      // Seed the greeting + Connect card into the bot's real thread, then
      // enter the normal chat. Best-effort and bounded: a seeding hiccup
      // must never trap a finished signup on this page.
      try {
        await withTimeout((async () => {
          const { data: thread, error: threadError } = await supabase.rpc("open_bot_thread", { p_bot: botId } as never);
          const sessionId = (thread as { id?: string } | null)?.id;
          if (!threadError && sessionId) {
            writeCache("thread:" + botId, sessionId);
            const { data: existing } = await supabase.from("messages").select("id")
              .eq("conversation_id", sessionId).contains("metadata", { onboarding_welcome: true } as never).limit(1);
            if (!existing?.length) {
              const apps = [...picked].map((slug) => integrations.find((item) => item.app === slug)).filter((item): item is (typeof integrations)[number] => !!item);
              const welcome = buildWelcomeMessage(name, bot, apps);
              await supabase.from("messages").insert({
                conversation_id: sessionId, user_id: uid, role: "assistant",
                content: welcome.content, metadata: welcome.metadata,
              } as never);
            }
          }
        })(), 15_000, "timeout");
      } catch { /* the chat still opens; the bot greets on first message */ }
      try {
        const { workspace, loadWorkspace } = await import("@/lib/agentsky/store");
        workspace.addAgent({
          id: botId, name: bot, description: `${bot} — your Ceyo bot`,
          color: agentColorForHex(hex), prompt: "", isDefault: true,
          createdAt: new Date().toISOString(),
        });
        void loadWorkspace(true);
      } catch { /* home refetches the workspace on mount anyway */ }
      // Replace onboarding with home in history, then push the chat on top:
      // Back (in-app or browser) from the chat lands on the home list,
      // never on onboarding again.
      nav("/", { replace: true });
      nav(`/?chat=bot:${encodeURIComponent(botId)}`);
    } catch (e) {
      const timedOut = e instanceof Error && /timed out|timeout/i.test(e.message);
      setErr(timedOut ? L("Setup took too long. Check your connection and try again.", "الإعداد خد وقت طويل. اتأكد من النت وجرّب تاني.") : L("Couldn't finish setup. Try again.", "معرفناش نخلّص الإعداد. جرّب تاني."));
    }
    finally { setBusy(false); }
  };

  if (loading || loadError) return (
    <div className="su" dir="ltr"><div className="su-phone">
      <main className="su-recovery">
        <h1>Ceyo</h1>
        {loadError ? <p role="alert" className="su-sub">{loadError}</p> : <div role="status" aria-label="Preparing setup" className="su-spinner" />}
        {loadError && <button type="button" className="su-cta" onClick={() => setRetry((v) => v + 1)}>{L("Retry", "جرّب تاني")}</button>}
      </main>
    </div></div>
  );

  const dots = (
    <div className="su-dots" aria-hidden="true">
      {Array.from({ length: totalSteps }, (_, d) => <i key={d} className={d === step ? "on" : ""} />)}
    </div>
  );
  const back = step > 0
    ? <button type="button" className="su-circle" disabled={busy} onClick={() => goStep(step - 1)} aria-label={L("Back", "رجوع")}><CaretLeft size={19} weight="bold" /></button>
    : <span />;
  const invIdx = Math.max(0, INVITES.findIndex(([v]) => v === invites));
  const canFinishProfile = !busy && name.trim().length >= 2 && parseAge(age) !== null;

  return (
    <div className="su" dir="ltr">
      <div className="su-phone">
        <main className={`su-main ${dir > 0 ? "in-next" : "in-prev"}`} key={step}>
          {step === 0 && (
            <>
              <div className="su-top">{back}</div>
              <div className="su-welcome-mid">
                <div className="su-blob su-welcome-bot su-breathe"><BotCharacter shape="blob" color="#15100e" /></div>
                <h1 className="su-rise">Welcome to Ceyo</h1>
                <p className="su-sub su-rise" style={{ animationDelay: ".08s" }}>Your own bot that works for you,<br />day and night.</p>
              </div>
              {dots}
              <button type="button" className="su-cta" onClick={() => goStep(1)}>Continue</button>
            </>
          )}

          {step === 1 && (
            <>
              <div className="su-top">{back}</div>
              <h1>Name your bot</h1>
              <p className="su-sub">Give it a name and pick its shape.</p>
              <div className="su-create-mid">
                <div className={`su-blob su-create-art${botName.trim() ? " big" : ""}`} aria-hidden="true">
                  <BotCharacter shape={shape} color={hex} />
                </div>
                <input
                  className="su-name-input" value={botName} maxLength={30} autoComplete="off"
                  onChange={(e) => setBotName(e.target.value)} placeholder="Name your bot" aria-label="Bot name"
                  onKeyDown={(e) => { if (e.key === "Enter" && botName.trim()) goStep(2); }}
                />
                <div className="su-pick-label">Shape</div>
                <div className="su-shapes">
                  {SIGNUP_SHAPES.map((s) => (
                    <button
                      type="button" key={s.id} aria-label={s.label} aria-pressed={shape === s.id}
                      className={`su-shape-btn${shape === s.id ? " sel" : ""}`} onClick={() => setShape(s.id)}
                    >
                      <span className="su-blob"><BotCharacter shape={s.id} color={hex} /></span>
                    </button>
                  ))}
                </div>
                <div className="su-colors">
                  {SIGNUP_COLORS.map((c) => (
                    <button
                      type="button" key={c.hex} aria-label={`${c.label} colour`} aria-pressed={hex === c.hex}
                      className={`su-color-btn${hex === c.hex ? " sel" : ""}`} style={{ background: c.hex }}
                      onClick={() => setHex(c.hex)}
                    />
                  ))}
                </div>
              </div>
              {dots}
              <button type="button" className="su-cta" disabled={!botName.trim()} onClick={() => goStep(2)}>Continue</button>
            </>
          )}

          {step === 2 && (
            <>
              <div className="su-top">{back}</div>
              <h1>Which apps should<br />it connect to?</h1>
              <div className="su-search">
                <MagnifyingGlass size={17} weight="bold" color="#a8a8ad" />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search apps" autoComplete="off" aria-label="Search apps" />
              </div>
              <div className="su-grid-wrap">
                <div className="su-grid">
                  {filtered.slice(0, visibleCount).map((item) => {
                    const sel = picked.has(item.app);
                    return (
                      <button
                        type="button" key={item.app} aria-pressed={sel} aria-label={item.name}
                        className={`su-tool${sel ? " sel" : ""}`} onClick={() => toggleApp(item)}
                      >
                        <span className="su-card">
                          <span className="su-tile"><IntegrationLogo item={item} size={44} /></span>
                          <span className="su-check"><Check size={12} weight="bold" /></span>
                        </span>
                        <span className="su-tool-name">{item.name}</span>
                      </button>
                    );
                  })}
                </div>
                {!filtered.length && <div className="su-no-apps">No apps match your search.</div>}
                {visibleCount < filtered.length && <div ref={moreRef} aria-hidden="true" />}
              </div>
              {err && <p role="alert" className="su-err">{err}</p>}
              <div className="su-apps-foot">
                <div className="su-sel-count">{picked.size ? `${picked.size} ${picked.size === 1 ? "app" : "apps"} selected` : ""}</div>
                {dots}
                <button
                  type="button" className={`su-cta${picked.size ? "" : " light"}`} disabled={busy}
                  onClick={() => { setErr(""); if (needsProfile) goStep(3); else void finish(); }}
                >
                  {busy ? <><CircleNotch size={17} weight="bold" className="animate-spin" aria-hidden="true" /> Starting…</> : picked.size ? `Continue with ${picked.size} ${picked.size === 1 ? "app" : "apps"}` : "Skip for now"}
                </button>
              </div>
            </>
          )}

          {step === 3 && needsProfile && (
            <>
              <div className="su-top">{back}</div>
              <h1>{L("What should we call you?", "نناديك بإيه؟")}</h1>
              <p className="su-sub">{L("Add your name and a photo so your bots recognize you.", "اكتب اسمك وحط صورة عشان بوتاتك تعرفك.")}</p>
              <div className="su-profile-mid">
                <button type="button" className="su-photo" disabled={busy} onClick={() => file.current?.click()} aria-label={L("Your photo", "صورتك")}>
                  {avatar ? <img src={avatar} alt="" /> : <span className="su-photo-initial">{name.trim()[0]?.toUpperCase() || <User size={34} weight="duotone" />}</span>}
                  <span className="su-photo-badge"><Camera size={14} weight="bold" /></span>
                </button>
                <input ref={file} type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { try { setAvatar(await toAvatar(f)); setErr(""); } catch { setErr(L("Couldn't open this photo. Choose another image.", "معرفناش نفتح الصورة دي. اختار صورة تانية.")); } } }} />
                <label className="su-field">
                  <input value={name} dir="auto" onChange={(e) => setName(e.target.value)} placeholder={L("Your name", "اسمك")} maxLength={40} aria-label={L("Your name", "اسمك")} disabled={busy} />
                </label>
                <p className="su-hint">{name.trim().length < 2 ? L("Enter at least 2 characters to continue", "اكتب حرفين على الأقل عشان نكمّل") : ""}</p>
                <label className="su-field">
                  <input value={age} onChange={(e) => { setErr(""); setAge(e.target.value.replace(/\D/g, "").slice(0, 3)); }} placeholder={L("Your age", "سنك")} inputMode="numeric" autoComplete="off" aria-label={L("Your age", "سنك")} disabled={busy} />
                </label>
                <p className="su-hint">{parseAge(age) === null ? L("Enter your real age — it sets age-appropriate defaults", "اكتب سنك الحقيقي — بيظبط إعدادات مناسبة لسنك") : ""}</p>
                <div className="su-invites">
                  <p><Users size={15} weight="duotone" /> {L("Who can add you to groups?", "مين يقدر يضيفك لمجموعات؟")}</p>
                  <div className="su-seg" role="radiogroup" aria-label={L("Who can add you to groups", "مين يقدر يضيفك لمجموعات")}>
                    <span className="su-seg-thumb" style={{ transform: `translateX(${invIdx * 100}%)` }} aria-hidden="true" />
                    {INVITES.map(([v, en, arText]) => (
                      <button type="button" key={v} role="radio" aria-checked={invites === v} disabled={busy} className={invites === v ? "on" : ""} onClick={() => setInvites(v)}>{ar ? arText : en}</button>
                    ))}
                  </div>
                </div>
                {err && <p role="alert" className="su-err">{err}</p>}
              </div>
              {dots}
              <button type="button" className="su-cta" disabled={!canFinishProfile} aria-busy={busy || undefined} onClick={() => void finish()}>
                {busy ? <><CircleNotch size={17} weight="bold" className="animate-spin" aria-hidden="true" /> {L("Starting…", "بنبدأ…")}</> : L("Get Started", "يلا نبدأ")}
              </button>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
