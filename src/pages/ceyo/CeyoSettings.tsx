/** Ceyo settings — compact dark sheets matching the supplied mobile references. */
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { loadPaywallFont } from "@/lib/paywallFont";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { askConfirm } from "@/components/common/CeyoConfirm";
import {
  ArrowUpRight, Camera, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, CircleHelp, Contrast, Copy, CreditCard,
  Gift, KeyRound, Rocket, Lightbulb, Link2, Moon, Bot, Monitor, Share2, Globe, Plug, CalendarClock, Phone as PhoneIcon, PhoneIncoming, PhoneOutgoing, Plus, Search, Smartphone, Star, Sun, Trash2, User, Vault, WalletCards, X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/legacyClient";
import { useUsage } from "@/hooks/useUsage";
import { clearPageStates, PAGE_STATE_PREFIX } from "@/lib/pageStateCache";
import { getStoredTheme, setTheme, type ThemeMode } from "@/lib/theme";
import { backToPrevious } from "@/hooks/useSmartBack";
import { loadWorkspace, useWorkspaceStore } from "@/lib/agentsky/store";
import { Button, buttonVariants } from "@/components/ui/button";
import { validateVaultDetail } from "@/lib/ceyo/content";
import "@/styles/people.css";
import "@/styles/agent-hub.css";
import "@/styles/ceyo.css";
import "@/styles/settings-polish.css";
const CheckoutSheet = lazy(() => import("@/components/billing/CheckoutSheet").then((m) => ({ default: m.CheckoutSheet })));
import { useUserLang, setUserLang, detectLang, t } from "@/lib/authI18n";
import { normalizeAppLanguage } from "@/lib/i18n/bundledLocales";
import { PermissionPromptSheet, type PermissionPromptKind } from "@/components/permissions/PermissionPromptSheet";
import { isNativeApp } from "@/lib/native/bridge";
import "@/styles/subscriptions.css";
import "@/styles/plans-paywall.css";
import "@/styles/paywall-extras.css";
import "@/styles/usage-page.css";
import { getAuthState } from "@/lib/authStore";
import { signOutEverywhere } from "@/lib/signOutEverywhere";
import { readPageState, writePageState } from "@/lib/pageStateCache";
import { useLocalPlanPrices } from "@/hooks/useLocalPlanPrices";
import { blockedMessage, usageMessageText } from "@/lib/ceyo/usage";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isPlayApp } from "@/lib/native/playBilling";
import { formatLocalPrice } from "@/lib/payments/localPrices";
import { BROWSER_MINUTE_LIMITS, dailyTokenLimitForPlan, introLadderUsd, priceOf } from "@/lib/payments/plans";
import "@/styles/gift-cards.css";
import { Desktop as PhDesktop, UsersThree as PhUsersThree, Globe as PhGlobe, Plugs as PhPlugs, PhoneCall as PhPhoneCall, MoonStars as PhMoonStars, CaretLeft as PhCaretLeft, Lightning as PhLightning } from "@phosphor-icons/react";
import { readSetting, saveSetting } from "./settingsStorage";
import { devicePermissionKinds } from "./settingsPermissionCapabilities";
import { deviceLabel, listDeviceSessions, revokeOtherDeviceSessions } from "./deviceSessions";
import { updateMyProfile, usernameAvailable, useMyProfile } from "@/lib/profile/myProfile";
import { toAvatar } from "@/lib/profile/avatar";
import { USERNAME_RE, normalizeUsername } from "@/lib/people/peopleApi";
import { APP_LANGUAGES } from "@/lib/i18n/bundledLocales";
import { hasPhoneAssistant, phoneOpenSettings, phoneOption, phoneRoutine, phoneScreenMode, phoneStatus, type PhoneAssistantStatus, type ScreenMode } from "@/lib/native/assistantBridge";

type Nav = (to: string, opts?: { replace?: boolean }) => void;

function Shell({ title, back, children, action, className = "" }: { title: string; back: () => void; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={`agent-hub ceyo-page ceyo-settings ${className}`}>
      <div className="ceyo-top app-floating-controls" aria-label="Page actions">
        <Button variant="ghost" size="icon" type="button" className="gx-round" aria-label={title === "Settings" ? "Close" : "Back"} onClick={back}>
          {title === "Settings" ? <X size={20} /> : <ChevronLeft size={20} />}
        </Button>

        <span className="ceyo-top-action">{action}</span>
      </div>
      <div className="ceyo-scroll"><h1 className="app-page-title ceyo-settings-title">{title}</h1>{children}</div>
    </div>
  );
}

// Identical classes to <Button variant="ghost" className="ceyo-row">,
// computed once. Running cva + tailwind-merge for every row (418 of them
// on the time-zone page) was pure main-thread cost on each navigation.
const ROW_CLASS = buttonVariants({ variant: "ghost", className: "ceyo-row" });

function Row({ icon, iconTone, label, value, onClick, danger, right, sub, checked, disabled }: {
  icon?: ReactNode;
  // v29: rows are text-only; only gift/trash/add/rocket keep a leading icon.
  iconTone?: "gift" | "trash" | "add" | "rocket";
  label: string;
  value?: string;
  onClick?: () => void;
  danger?: boolean;
  right?: ReactNode;
  sub?: string;
  checked?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={ROW_CLASS}
      data-danger={danger}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={checked}
      tabIndex={onClick ? 0 : -1}
    >
      {icon && <span className="ceyo-row-icon" data-tone={iconTone}>{icon}</span>}
      <span className="ceyo-row-label"><strong>{label}</strong>{sub && <small>{sub}</small>}</span>
      {value && <span className="ceyo-row-value">{value}</span>}
      {right ?? (onClick && !danger ? <ChevronRight size={17} className="ceyo-row-chev" /> : null)}
    </button>
  );
}

const Group = ({ children, title }: { children: ReactNode; title?: string }) => (
  <section className="ceyo-group">{title && <h2>{title}</h2>}<div>{children}</div></section>
);

const Toggle = ({ on }: { on: boolean }) => <span className="ceyo-switch" data-on={on}><i /></span>;
/** Android-only assistant switches; every value lives on the phone and is read back after each change. */
function PhoneSettings({ nav }: { nav: Nav }) {
  const [st, setSt] = useState<PhoneAssistantStatus | null>(null);
  const refresh = () => setSt(phoneStatus());
  const toggle = (key: "app_lock" | "wake_on" | "car_on" | "guard_links" | "guard_bills") => {
    if (!st) return;
    const on = !st[key];
    if (!phoneOption(key, on)) { toast.error("Could not reach the phone controls. Reopen Ceyo Try and try again."); return; }
    setSt({ ...st, [key]: on, ...(key === "wake_on" ? { wake_status: on ? "starting" : "off" } : {}) });
    window.setTimeout(refresh, 600);
  };
  useEffect(() => {
    if (!hasPhoneAssistant()) return;
    refresh();
    const onVis = () => { if (!document.hidden) refresh(); };
    document.addEventListener("visibilitychange", onVis);
    const timer = window.setInterval(() => { if (!document.hidden) refresh(); }, 2000);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVis); };
  }, []);
  if (!st) return null;
  const later = () => { refresh(); window.setTimeout(refresh, 400); };
  const pad = (n?: number) => String(n ?? 0).padStart(2, "0");
  const pickTime = (kind: "morning" | "night", h?: number, m?: number) => {
    const v = window.prompt(kind === "morning" ? "Morning briefing time (HH:MM)" : "Night reflection time (HH:MM)", `${pad(h)}:${pad(m)}`);
    const match = v && /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(v.trim());
    if (match) { phoneRoutine(kind, Number(match[1]), Number(match[2]), true); later(); }
  };
  const modes: ScreenMode[] = ["off", "notify", "silence"];
  const modeName: Record<ScreenMode, string> = { off: "Off", notify: "Tell me", silence: "Silence & offer text reply" };
  const nextMode = modes[(modes.indexOf(st.screen_mode || "notify") + 1) % modes.length];
  return (
    <Shell title="Phone settings" back={() => backToPrevious(() => nav("/settings", { replace: true }))}>
    <Group title="Privacy">
      <Row label="App lock" sub="Fingerprint, face or screen lock when you return to Ceyo" checked={!!st.app_lock} right={<Toggle on={!!st.app_lock} />} onClick={() => toggle("app_lock")} />
    </Group>
    <Group title="Voice check">
      <Row label="Test voice now" sub={st.recognizer === false ? "No speech service found — install or update the Google app" : "Opens the top island and listens; any problem is shown there"} onClick={() => phoneOpenSettings("test_voice")} />
      <Row label="Speech engine" sub={st.recognizers ? `Found: ${st.recognizers}` : "None found — install Speech Services by Google from Play Store"} value={st.recognizer_name || "Missing"} right={<span />} />
      <Row label="Show over other apps" sub="Keeps your voice call floating over other apps" value={st.overlay ? "Allowed" : "Allow"} onClick={() => { phoneOpenSettings("overlay"); later(); }} />
      <Row label="Run in background" sub="Stops the phone from closing the listener to save battery" value={st.battery ? "Allowed" : "Allow"} onClick={() => { phoneOpenSettings("battery"); later(); }} />
    </Group>
    <Group title="Phone assistant">
      <Row label="Ceyo as phone assistant" sub="Long-press power to talk" value={st.assistant ? "On" : "Set up"} onClick={() => phoneOpenSettings("assistant")} />
      <Row label={'Say "Hey Ceyo" / "يا سيو"'} sub={st.wake_status === "failed" ? "Microphone or voice engine unavailable" : st.wake_status === "listening" ? "Listening" : st.wake_status === "starting" ? "Starting…" : "Stopped"} checked={!!st.wake_on} right={<Toggle on={!!st.wake_on} />} onClick={() => toggle("wake_on")} />
      <Row label="Notifications" value={st.notifications ? "On" : "Turn on"} onClick={() => { phoneOpenSettings("notifications"); later(); }} />
      <Row label="Morning briefing" value={st.morning_on ? `${pad(st.morning_h)}:${pad(st.morning_m)}` : "Off"} onClick={() => st.morning_on ? (phoneRoutine("morning", st.morning_h ?? 7, st.morning_m ?? 0, false), later()) : pickTime("morning", st.morning_h ?? 7, st.morning_m ?? 0)} />
      <Row label="Night reflection" value={st.night_on ? `${pad(st.night_h)}:${pad(st.night_m)}` : "Off"} onClick={() => st.night_on ? (phoneRoutine("night", st.night_h ?? 23, st.night_m ?? 0, false), later()) : pickTime("night", st.night_h ?? 23, st.night_m ?? 0)} />
      <Row label="Driving mode" sub="Greets you when the car's Bluetooth connects" checked={!!st.car_on} right={<Toggle on={!!st.car_on} />} onClick={() => toggle("car_on")} />
      <Row label="Notification guard" sub="Bills and scam links, checked on the phone" value={st.listener ? "On" : "Set up"} onClick={() => phoneOpenSettings("listener")} />
      <Row label="Spent today" sub="From bank and wallet notifications, counted on the phone" value={String(Math.round(st.spent_today ?? 0))} right={<span />} />
      <Row label="Scam link alerts" value={st.guard_links ? "On" : "Off"} checked={!!st.guard_links} right={<Toggle on={!!st.guard_links} />} onClick={() => toggle("guard_links")} />
      <Row label="Bill reminders" value={st.guard_bills ? "On" : "Off"} checked={!!st.guard_bills} right={<Toggle on={!!st.guard_bills} />} onClick={() => toggle("guard_bills")} />
      <Row label="Unknown callers" sub={st.screening === false && st.screen_mode !== "off" ? "Allow Ceyo as call screener" : "Numbers not in your contacts"} value={modeName[st.screen_mode || "notify"]} onClick={() => { phoneScreenMode(nextMode); later(); }} />
    </Group>
    </Shell>
  );
}

const Ext = () => <ArrowUpRight size={18} className="ceyo-row-chev" />;

async function signOut(_nav: Nav) {
  if (!(await askConfirm({ title: "Sign out of Ceyo?", body: "Your bots and chats stay saved. Sign back in anytime.", confirm: "Sign Out", danger: true }))) return;
  // Shared reliable path: a stale session must still sign out locally,
  // clear account caches and land on the sign-in screen (hard navigation).
  await signOutEverywhere("/auth?mode=signup");
}

function useMe() {
  const p = useMyProfile();
  return { email: p?.email || "", name: p?.displayName || "", avatar: p?.avatarUrl || "", username: p?.username || "" };
}

function MeCard({ onClick }: { onClick?: () => void }) {
  const me = useMe();
  return (
    <button type="button" className="ceyo-row ceyo-me" onClick={onClick} tabIndex={onClick ? 0 : -1}>
      <span className="ceyo-avatar">{me.avatar ? <img src={me.avatar} alt="" /> : (me.name || me.email || "C").charAt(0).toUpperCase()}</span>
      <span className="ceyo-row-label"><strong>{me.name || "Ceyo account"}</strong><small>{me.username ? `@${me.username}` : me.email}</small></span>
      {onClick && <ChevronRight size={17} className="ceyo-row-chev" />}
    </button>
  );
}

function Main({ nav }: { nav: Nav }) {
  // Read device preferences during the first render. The old mount effect
  // set six states after paint, re-rendering the whole list on every visit
  // (and flashing wrong values first).
  const [haptics, setHaptics] = useState(() => readSetting("ceyo_haptics") !== "off");
  const [tzOverride] = useState(() => readSetting("ceyo_timezone") || "");
  const [theme] = useState<ThemeMode>(() => getStoredTheme());
  const [language] = useState(() => {
    const savedLanguage = readSetting("ceyo_language") || "system";
    return LANGUAGES.find(([code]) => code === savedLanguage)?.[1] || "System";
  });
  const usage = useUsage();
  const lang = useUserLang();
  const ar = lang.startsWith("ar");
  const tz = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "";

  useEffect(() => {
    applySurface(readSetting("ceyo_surface") === "bot" ? "bot" : "black");
  }, []);

  const flip = (key: string, value: boolean, set: (value: boolean) => void) => {
    if (!saveSetting(key, value ? "on" : "off")) { toast.error("Could not save this preference on your device."); return; }
    set(value);
    if (key === "ceyo_haptics" && value && "vibrate" in navigator) navigator.vibrate(12);
  };

  return (
    <Shell title="Settings" className="ceyo-settings-main" back={() => backToPrevious(() => nav("/", { replace: true }))}>
      <Group>
        <MeCard onClick={() => nav("/settings/account")} />
        <Row label="Usage" value={usage.isPending ? "…" : usage.isError ? "Unavailable" : usage.data?.isPaid ? "Subscribed" : "Free plan"} onClick={() => nav("/settings/usage")} />
        <Row label="Manage Subscription" onClick={() => nav("/settings/subscription")} />
        <Row label="Storage" sub="Files, memories and cache" onClick={() => nav("/settings/storage")} />
        <Row label="Vault" sub="Encrypted logins, card labels and contact info" onClick={() => nav("/settings/vault")} />
      </Group>
      <Group>
        <Row icon={<Gift size={20} />} iconTone="gift" label="Gift cards" sub="Send Ceyo to a friend" onClick={() => nav("/settings/gift-cards")} />
        <Row label={ar ? "اربح" : "Earn"} sub={ar ? "اكسب 50٪ من اشتراكات أصحابك" : "Earn 50% of friends' subscriptions"} onClick={() => nav("/settings/referrals")} />
        <Row label={ar ? "احصل على اشتراك مجاني" : "Get a free subscription"} sub={ar ? "5 إحالات = شهر Plus مجانًا" : "5 referrals = a free Plus month"} onClick={() => nav("/settings/free-subscription")} />
      </Group>
      <Group><Row label="Connect apps" sub="Search plugins" onClick={() => nav("/settings/apps")} /></Group>
      <Group title="Agent">
        <Row label={ar ? "صلاحيات الذكاء الاصطناعي" : "AI Permissions"} sub={ar ? "الإشعارات، جهات الاتصال، الموقع وصلاحيات الهاتف" : "Notifications, contacts, location & device access"} onClick={() => nav("/settings/permissions")} />
        <Row label="Time zone" value={tzOverride || tz} sub={tzOverride ? undefined : "Automatic — follows this device"} onClick={() => nav("/settings/timezone")} />
        <Row label="Agent Computer" onClick={() => nav("/settings/computer")} />
        <Row label="Manage your devices" onClick={() => nav("/settings/devices")} />
        <Row label="Import Memory" onClick={() => nav("/settings/memory")} />
      </Group>
      <Group>
        <Row label="Appearance" value={theme === "system" ? "Follow System" : theme === "dark" ? "Dark" : "Light"} onClick={() => nav("/settings/appearance")} />
        <Row label="Language" value={language} onClick={() => nav("/settings/language")} />
        <Row label="Haptics" value={haptics ? "On" : "Off"} right={<Toggle on={haptics} />} onClick={() => void askConfirm({ title: ar ? "تغيير الاهتزاز؟" : "Change haptics?", body: haptics ? (ar ? "سيتم إيقاف الاهتزاز عند اللمس." : "Touch vibration will be turned off.") : (ar ? "سيتم تشغيل الاهتزاز عند اللمس." : "Touch vibration will be turned on."), confirm: ar ? "تأكيد" : "Confirm" }).then((ok) => { if (ok) flip("ceyo_haptics", !haptics, setHaptics); })} />
      </Group>
      <Group>
        <Row label="Telegram Community" sub="t.me/Ceyois" onClick={() => window.open("https://t.me/Ceyois", "_blank", "noopener")} right={<Ext />} />
        <Row label="X Community" sub="@ceyo_ai" onClick={() => window.open("https://x.com/ceyo_ai", "_blank", "noopener")} right={<Ext />} />
      </Group>
      <Group>
        <Row label="Help Center" sub="Guides for bots, groups and routines" onClick={() => nav("/docs")} right={<Ext />} />
        <Row label="About Ceyo" sub="Ceyo by Megsy" onClick={() => nav("/about")} right={<Ext />} />
        <Row label="Contact" onClick={() => nav("/contact")} right={<Ext />} />
        <Row label="Privacy Policy" onClick={() => nav("/privacy")} right={<Ext />} />
        <Row label="Terms of Service" onClick={() => nav("/terms")} right={<Ext />} />
        <Row label="Subscription Terms" onClick={() => nav("/subscription-terms")} right={<Ext />} />
        <Row label={ar ? "سياسة الاسترجاع" : "Refund Policy"} onClick={() => nav("/refund")} right={<Ext />} />
        <Row label="Cookies & Local Storage" onClick={() => nav("/cookies")} right={<Ext />} />
        {!(typeof window !== "undefined" && (window as unknown as { MegsyAndroid?: unknown }).MegsyAndroid) && <Row label={ar ? "إعدادات الكوكيز" : "Cookie Settings"} sub={ar ? "قبول أو رفض كوكيز التحليلات والإعلانات" : "Accept or reject analytics and advertising cookies"} onClick={() => window.dispatchEvent(new Event("ceyo:open-cookie-settings"))} />}
        <Row label="Security" onClick={() => nav("/security")} right={<Ext />} />
        <Row label={t("reportContent", lang)} sub={ar ? "الإبلاغ عن محتوى الذكاء الاصطناعي" : "Report AI-generated content"} onClick={() => nav("/settings/report-content")} />
      </Group>
      <p className="ceyo-legal-note">Ceyo by Megsy — owned and operated by Megsy LLC.</p>
      <Group><Row label="Send Feedback" onClick={() => nav("/settings/feedback")} /></Group>
      <Group><Row label="Sign Out" danger onClick={() => void signOut(nav)} /></Group>
      <div className="ceyo-brand-foot"><span className="ceyo-brand-orb"><i /><i /></span><strong>Ceyo</strong><small>1.0.0</small></div>
    </Shell>
  );
}

function Account({ nav }: { nav: Nav }) {
  const me = useMe();
  const addAccount = async () => {
    if (!(await askConfirm({ title: "Add another account?", body: "You will be signed out of this account to sign in with another one.", confirm: "Continue" }))) return;
    // Account switch uses the same reliable sign-out: no previous-account
    // caches or session remnants may leak into the next account.
    await signOutEverywhere("/auth");
  };
  const fileRef = useRef<HTMLInputElement>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [editing, setEditing] = useState<"" | "name" | "username">("");
  const [draft, setDraft] = useState("");
  const [check, setCheck] = useState<"" | "checking" | "free" | "taken" | "invalid">("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (editing !== "username") return;
    const u = normalizeUsername(draft);
    if (u === me.username) { setCheck(""); return; }
    if (!USERNAME_RE.test(u)) { setCheck(draft ? "invalid" : ""); return; }
    setCheck("checking");
    let live = true;
    const t = window.setTimeout(() => { void usernameAvailable(u).then((ok) => { if (live) setCheck(ok ? "free" : "taken"); }).catch(() => { if (live) setCheck(""); }); }, 400);
    return () => { live = false; window.clearTimeout(t); };
  }, [draft, editing, me.username]);
  const pickPhoto = async (file?: File) => {
    if (!file) return;
    setPhotoBusy(true);
    try { await updateMyProfile({ avatarUrl: await toAvatar(file) }); toast.success("Photo updated"); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't update your photo"); }
    finally { setPhotoBusy(false); if (fileRef.current) fileRef.current.value = ""; }
  };
  const saveDraft = async () => {
    setSaving(true);
    try { await updateMyProfile(editing === "username" ? { username: draft } : { displayName: draft }); setEditing(""); toast.success(editing === "username" ? "Username saved" : "Name saved"); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't save"); }
    finally { setSaving(false); }
  };
  const checkText = { "": "", checking: "Checking…", free: "Available", taken: "Someone already uses this username", invalid: "3–20 lowercase letters, numbers or _" }[check];
  if (editing) return (
    <Shell title={editing === "username" ? "Username" : "Name"} back={() => setEditing("")}>
      <div className="ceyo-account-edit">
        <label className="ceyo-account-field">{editing === "username" && <span aria-hidden>@</span>}<input autoFocus value={draft} maxLength={editing === "username" ? 21 : 40} autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-label={editing === "username" ? "Username" : "Name"} onChange={(e) => setDraft(editing === "username" ? e.target.value.toLowerCase().replace(/\s/g, "") : e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void saveDraft(); }} /></label>
        {editing === "username" && <p className="ceyo-note" role="status" data-tone={check}>{checkText || "People find and message you with this username."}</p>}
        <Button variant="neutral" className="ceyo-account-save" disabled={saving || (editing === "username" ? check !== "free" : draft.trim().length < 2 || draft.trim() === me.name)} onClick={() => void saveDraft()}>{saving ? "Saving…" : "Save"}</Button>
      </div>
    </Shell>
  );
  return (
    <Shell title="Account" back={() => backToPrevious(() => nav("/settings", { replace: true }))}>
      <div className="ceyo-account-hero">
        <button type="button" className="ceyo-account-photo" onClick={() => fileRef.current?.click()} disabled={photoBusy} aria-label="Change profile photo">
          {me.avatar ? <img src={me.avatar} alt="" /> : <span>{(me.name || me.email || "C").charAt(0).toUpperCase()}</span>}
          <i><Camera size={14} /></i>
        </button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void pickPhoto(e.target.files?.[0])} />
      </div>
      <Group>
        <Row label="Name" value={me.name || "Add"} onClick={() => { setDraft(me.name); setEditing("name"); }} />
        <Row label="Username" value={me.username ? `@${me.username}` : "Choose"} onClick={() => { setDraft(me.username); setCheck(""); setEditing("username"); }} />
        <Row label="Email" value={me.email} right={<span />} />
      </Group>
      <Group title="Switch Account">
        <Row label={me.email || "—"} right={<Check size={18} />} />
        <Row icon={<Plus size={20} />} iconTone="add" label="Add Account" onClick={() => void addAccount()} right={<span />} />
      </Group>
      <Group><Row label="Sign Out" danger onClick={() => void signOut(nav)} /></Group>
      <Group><Row icon={<Trash2 size={19} />} iconTone="trash" label="Delete Account" danger onClick={() => nav("/settings/delete-account")} /></Group>
      <p className="ceyo-note">Permanently deletes your Ceyo account. This can't be undone.</p>
    </Shell>
  );
}

function Usage({ nav }: { nav: Nav }) {
  const usage = useUsage();
  const { plan } = usage;
  const ar = useUserLang().startsWith("ar");
  const paid = !!usage.data?.isPaid;
  const used = usage.data && usage.data.tokenLimit > 0 ? Math.min(100, Math.round(usage.data.tokensToday / usage.data.tokenLimit * 100)) : 0;
  const title = paid ? `${plan.charAt(0).toUpperCase() + plan.slice(1)} plan` : (ar ? "الباقة المجانية" : "Free plan");
  const perks = [
    { en: "More bots for longer work", ar: "بوتات أكتر لشغل أطول" },
    { en: "Bots work in a cloud workspace", ar: "البوتات بتشتغل في مساحة عمل سحابية" },
    { en: "Bot groups that finish whole projects", ar: "مجموعات بوتات بتخلّص مشاريع كاملة" },
    { en: "Connect apps you approve — some need your own API key", ar: "اربط التطبيقات بموافقتك — بعضها محتاج مفتاح API بتاعك" },
    { en: "Talk to your bots by voice in the app", ar: "كلم البوتات بالصوت جوه التطبيق" },
  ];
  return (
    <Shell title={title} back={() => backToPrevious(() => nav("/settings", { replace: true }))}>
    <div className="zu-page" dir={ar ? "rtl" : "ltr"}>
      {usage.isError && <button type="button" className="zu-card" onClick={() => void usage.refetch()}><div className="zu-row"><span>{ar ? "تعذر التحميل" : "Could not load usage"}</span><em>{ar ? "حاول تاني" : "Try again"}</em></div></button>}
      <div className="zu-card">
        <div className="zu-row"><span>{ar ? "استخدام الباقة" : "Plan usage"}</span><em>{usage.isPending ? "…" : ar ? `${used}% مستخدم` : `${used}% used`}</em></div>
        <div className="zu-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={used}><i style={{ width: `${used}%` }} /></div>
      </div>
      {usage.data && <div className="zu-card">
        <div className="zu-row"><span>{ar ? "استخدام اليوم" : "Today's usage"}</span><em>{used}%</em></div>
      </div>}
      {usage.data && <div className="zu-card">
        <div className="zu-row"><span>{ar ? "مكالمات صوتية النهارده" : "Voice calls today"}</span><em>{usage.data.voiceMinutesToday ?? 0} {ar ? "دقيقة" : "min"}</em></div>
      </div>}
      {usage.exhausted && usage.data && <p className="zu-note" role="alert">{usageMessageText(blockedMessage(usage.data), ar)}</p>}
      {paid ? (
        <button type="button" className="zu-manage" onClick={() => nav("/settings/subscription")}>{ar ? "إدارة الاشتراك" : "Manage subscription"}</button>
      ) : <>
        <button type="button" className="zu-upgrade-row" onClick={() => nav("/settings/plans")}><Rocket size={20} className="zu-upgrade-rocket" /><span>Upgrade</span><ChevronRight size={17} className="ceyo-row-chev" /></button>
        <div className="zu-pitch"><h2>{ar ? "افتح أقوى ما في Ceyo" : "Unlock the best of Ceyo"}</h2><p>{ar ? "اشترك عشان تضيف بوتات أكتر" : "Subscribe to add more bots"}</p></div>
        <div className="zu-offer">
          <ul>{perks.map((f) => <li key={f.en}>{ar ? f.ar : f.en}</li>)}</ul>
          <button type="button" onClick={() => nav("/settings/plans")}>{ar ? "شوف الباقات" : "See plans"}</button>
        </div>
      </>}
    </div>
    </Shell>
  );
}

function fmtBytes(n: number) { return n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`; }

function Storage({ nav }: { nav: Nav }) {
  const [loadError, setLoadError] = useState("");
  const [docs, setDocs] = useState<{ id: string; name: string; size: number }[] | null>(null);
  const [memCount, setMemCount] = useState<number | null>(null);
  const [cache, setCache] = useState(0);
  const measureCache = () => { let t = 0; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i) || ""; if (k.startsWith(PAGE_STATE_PREFIX)) t += k.length + (readSetting(k)?.length || 0); } } catch { /* Device storage is optional. */ } setCache(t * 2); };
  const load = async () => {
    const { data, error } = await supabase.from("agent_documents").select("id,name,content").order("created_at", { ascending: false }).limit(1000);
    if (error) { setLoadError("Could not load files. Please try again."); return; }
    setDocs((data || []).map((d: { id: string; name: string; content?: string }) => ({ id: d.id, name: d.name, size: new Blob([d.content || ""]).size })));
    const { count, error: memoryError } = await supabase.from("agent_memories").select("id", { count: "exact", head: true });
    if (memoryError) { setLoadError("Could not load memories. Please try again."); return; }
    setLoadError("");
    setMemCount(count ?? 0);
  };
  useEffect(() => { void load(); measureCache(); }, []);
  const total = (docs || []).reduce((a, d) => a + d.size, 0);
  const clearCache = async () => {
    if (!(await askConfirm({ title: "Clear device cache?", body: "Saved page positions will reset. Your sign-in, preferences and Vault stay unchanged.", confirm: "Clear" }))) return;
    clearPageStates();
    measureCache(); toast.success("Cache cleared");
  };
  const remove = async (id: string) => {
    if (!(await askConfirm({ title: "Delete this file?", body: "Your agents will no longer be able to read it.", confirm: "Delete" }))) return;
    const { error } = await supabase.from("agent_documents").delete().eq("id", id);
    if (error) toast.error(error.message); else { toast.success("File deleted"); void load(); }
  };
  return (
    <Shell title="Storage" back={() => backToPrevious(() => nav("/settings", { replace: true }))}>
      {loadError && <Group><Row label={loadError} sub="Retry" onClick={() => void load()} /></Group>}
      <Group title="Overview">
        <Row label="Files" value={docs ? `${docs.length} · ${fmtBytes(total)}` : "…"} right={<span />} />
        <Row label="Memories" value={memCount === null ? "…" : String(memCount)} onClick={() => nav("/settings/memory")} />
        <Row label="Device cache" value={fmtBytes(cache)} right={<span />} />
      </Group>
      <Group><Row label="Clear device cache" sub="Keeps your sign-in and saved settings" onClick={clearCache} /></Group>
      <Group title="Files">
        {docs && !docs.length && <Row label="No files yet" sub="Files you send in chat appear here" right={<span />} />}
        {docs?.map((d) => <Row key={d.id} label={d.name} value={fmtBytes(d.size)} onClick={() => void remove(d.id)} right={<Trash2 size={16} />} />)}
      </Group>
    </Shell>
  );
}

const PLANS = [
  { id: "plus", name: "Plus" },
  { id: "pro", name: "Pro" },
  { id: "ultra", name: "Ultra" },
] as const;

const PLAN_TAGLINES: Record<(typeof PLANS)[number]["id"], { en: string; ar: string }> = {
  plus: { en: "Your own team of bots, working in a cloud workspace.", ar: "فريق بوتات خاص بيك، بيشتغل في مساحة شغل سحابية." },
  pro: { en: "Hand over whole projects and let your bots finish them.", ar: "سلّم مشاريع كاملة وسيب البوتات تخلّصها." },
  ultra: { en: "Delegate everything to a team that keeps working.", ar: "سيب كل حاجة على فريق بيفضل شغال." },
};
/** Usage each plan gets compared with Plus, from the EFFECTIVE daily caps
 * (dailyTokenLimitForPlan floors paid plans at the free cap, so raw caps
 * would overstate Pro/Ultra multipliers on the paywall). */
const PLAN_USAGE: Record<(typeof PLANS)[number]["id"], number> = { plus: 1, pro: dailyTokenLimitForPlan("pro") / dailyTokenLimitForPlan("plus"), ultra: dailyTokenLimitForPlan("ultra") / dailyTokenLimitForPlan("plus") };
/** Real Ceyo capabilities (same as the landing page). */
const PLAN_FEATURES: { icon: ReactNode; en: string; ar: string }[] = [
  { icon: <PhDesktop weight="duotone" />, en: "A cloud workspace to run code and build files", ar: "مساحة شغل سحابية لتشغيل الكود وبناء الملفات" },
  { icon: <PhUsersThree weight="duotone" />, en: "Bot groups that finish whole projects", ar: "مجموعات بوتات بتخلّص مشاريع كاملة" },
  { icon: <PhGlobe weight="duotone" />, en: "Browses the web for you", ar: "بيتصفح النت بدالك" },
  { icon: <PhPlugs weight="duotone" />, en: "Connects to your apps after you approve each account; some need your own API key", ar: "بيتربط بتطبيقاتك بعد موافقتك على كل حساب؛ بعضها محتاج مفتاح API بتاعك" },
  { icon: <PhPhoneCall weight="duotone" />, en: "Talk by voice in the app", ar: "كلام بالصوت جوه التطبيق" },
  { icon: <PhMoonStars weight="duotone" />, en: "Routines that run while you sleep", ar: "مهام متكررة بتشتغل وانت نايم" },
];

type CardBilling = { tier: string; interval: string; status: string; nextChargeAt: string | null; cardLast4: string | null } | null;
/** Legacy automatic charge for card billing started earlier: when it happens, which card, and a cancel button. */
function useCardBilling() {
  const owner = getAuthState().userId;
  return useQuery({ queryKey: ["card-billing", owner], enabled: Boolean(owner), staleTime: 0, queryFn: async () => {
    const { data, error } = await supabase.rpc("my_card_billing");
    if (error) throw error;
    return (data ?? null) as CardBilling;
  } });
}

function Plans({ nav }: { nav: Nav }) {
  const navigate = useNavigate();
  const usage = useUsage();
  const { plan } = usage;
  const queryClient = useQueryClient();
  // Card billing display is web-only; the Android app uses Google Play.
  const web = !isPlayApp() && !(typeof window !== "undefined" && (window as unknown as { MegsyAndroid?: unknown }).MegsyAndroid);
  const cardBilling = useCardBilling();
  const autoCharge = web && cardBilling.data && (cardBilling.data.status === "active" || cardBilling.data.status === "charging") ? cardBilling.data : null;
  const [cancellingAutoCharge, setCancellingAutoCharge] = useState(false);
  const cancelAutoCharge = async () => {
    if (cancellingAutoCharge) return;
    setCancellingAutoCharge(true);
    try {
      const { error } = await supabase.rpc("cancel_my_card_billing");
      if (error) { toast.error("Could not cancel. Please try again."); return; }
      toast.success("Automatic charge cancelled");
      void queryClient.invalidateQueries({ queryKey: ["card-billing"] });
    } finally { setCancellingAutoCharge(false); }
  };
  const [tab, setTab] = useState(0);
  const [slide, setSlide] = useState<"next" | "prev">("next");
  const [paying, setPaying] = useState(false);
  const [wantYearly, setWantYearly] = useState(false);
  const swipeX = useRef<{ id: number; x: number; y: number; locked: boolean | null; dx: number } | null>(null);
  const swipeClickBlock = useRef(0);
  useEffect(() => { const saved = readPageState(getAuthState().userId, "/settings/plans"); if (saved?.tab !== undefined) setTab(saved.tab); }, []);
  const chooseTab = (value: number) => {
    if (value === tab || value < 0 || value >= PLANS.length) return;
    setSlide(value > tab ? "next" : "prev"); setTab(value); setPaying(false);
    const owner = getAuthState().userId;
    writePageState(owner, "/settings/plans", { ...readPageState(owner, "/settings/plans"), tab: value });
  };
  const p = PLANS[tab];
  // One switch for every plan; a plan without a yearly price stays monthly.
  const hasYearly = priceOf(p.id, "yearly") !== null;
  const yearly = wantYearly && hasYearly;
  const interval = yearly ? "yearly" : "monthly";
  const bestSaving = Math.max(0, ...PLANS.map((x) => {
    const m = priceOf(x.id, "monthly"); const y = priceOf(x.id, "yearly");
    return m && y ? Math.round((1 - y / (m * 12)) * 100) : 0;
  }));
  const localPrices = useLocalPlanPrices(p.id, hasYearly);
  const current = plan?.toLowerCase() === p.id;
  const ar = useUserLang().startsWith("ar");
  const fmt = (v: number | null) => (v !== null && localPrices.currency ? formatLocalPrice(v, localPrices.currency, ar ? "ar" : "en") : "…");
  const shownPrice = fmt(yearly ? localPrices.yearly : localPrices.monthly);
  const regularMonthly = fmt(localPrices.fullMonthly);
  // Per-tier monthly intro ladder (Plus $1/$2/$6, Pro $5/$10/$18,
  // Ultra $10/$20/$36, then the regular price from month four). The
  // current step and its USD price come from the server quote when
  // available; otherwise this tier's published ladder is the fallback.
  const ladderUsd = localPrices.ladderUsd?.length === 3 ? localPrices.ladderUsd : [...introLadderUsd(p.id)];
  const introStep = !yearly && localPrices.introEligible ? Math.min(3, Math.max(1, localPrices.introStep ?? 1)) : null;
  const introUsd = localPrices.introUsd ?? (introStep ? ladderUsd[introStep - 1] : null);
  const per = yearly ? (ar ? "/سنة" : "/yr") : (ar ? "/شهر" : "/mo");
  const tagline = PLAN_TAGLINES[p.id][ar ? "ar" : "en"];
  // The paywall's display face loads only when this page opens.
  useEffect(() => { loadPaywallFont(); }, []);
  return (
    <div className="agent-hub ceyo-page subscription-page ceyo-paywall" data-tier={p.id} dir={ar ? "rtl" : "ltr"}>
      <div className="paywall-scroll">
        <header className="paywall-top">
          <button type="button" className="paywall-close paywall-back" aria-label={ar ? "رجوع" : "Back"} onClick={() => backToPrevious(() => navigate("/", { replace: true }))}><PhCaretLeft weight="bold" /></button>
        </header>
        <h1 className="paywall-mark" aria-label={`Ceyo ${p.name}`} dir="ltr">
          <span className="paywall-row paywall-row-brand" aria-hidden>{"CEYO".split("").map((c, i) => <i key={i}>{c}</i>)}</span>
          <span className="paywall-row paywall-row-tier" aria-hidden key={p.id}>{p.name.toUpperCase().split("").map((c, i) => <i key={i} style={{ animationDelay: `${i * 40}ms` }}>{c}</i>)}</span>
        </h1>
        <p className="paywall-tagline">{tagline}</p>
        <div className="paywall-tabs" role="tablist" aria-label="Plans" style={{ "--i": tab, "--n": PLANS.length } as CSSProperties}>
          <span className="paywall-tabs-pill" aria-hidden />
          {PLANS.map((x, i) => <button type="button" key={x.id} role="tab" aria-selected={i === tab} aria-controls="subscription-details" tabIndex={i === tab ? 0 : -1} onClick={() => chooseTab(i)} onKeyDown={(e) => { const next = e.key === "ArrowRight" ? (i + (ar ? -1 : 1) + PLANS.length) % PLANS.length : e.key === "ArrowLeft" ? (i + (ar ? 1 : -1) + PLANS.length) % PLANS.length : e.key === "Home" ? 0 : e.key === "End" ? PLANS.length - 1 : null; if (next !== null) { e.preventDefault(); chooseTab(next); requestAnimationFrame(() => document.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()); } }}>{x.name}</button>)}
        </div>
        <section
          id="subscription-details" className="paywall-card" role="tabpanel" aria-label={p.name}
          onPointerDown={(e) => { if (e.pointerType !== "mouse" && !swipeX.current) swipeX.current = { id: e.pointerId, x: e.clientX, y: e.clientY, locked: null, dx: 0 }; }}
          onPointerMove={(e) => {
            const sw = swipeX.current; if (!sw || e.pointerId !== sw.id) return;
            const dx = e.clientX - sw.x; const dy = e.clientY - sw.y;
            if (sw.locked === null && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) sw.locked = Math.abs(dx) > Math.abs(dy) * 1.4;
            if (!sw.locked) return;
            sw.dx = dx;
            // Follow the finger with resistance; the card springs back on release.
            const pull = Math.sign(dx) * Math.min(72, Math.abs(dx) * 0.45);
            e.currentTarget.style.transition = "none";
            e.currentTarget.style.transform = `translate3d(${pull}px,0,0)`;
          }}
          onPointerUp={(e) => {
            const sw = swipeX.current; swipeX.current = null;
            e.currentTarget.style.transition = "transform .3s cubic-bezier(.22,1,.36,1)";
            e.currentTarget.style.transform = "";
            if (!sw || e.pointerId !== sw.id || !sw.locked) return;
            const dx = sw.dx * (ar ? -1 : 1);
            if (Math.abs(dx) > 56) { swipeClickBlock.current = Date.now(); chooseTab(tab + (dx < 0 ? 1 : -1)); }
          }}
          onPointerCancel={(e) => { swipeX.current = null; e.currentTarget.style.transition = "transform .3s cubic-bezier(.22,1,.36,1)"; e.currentTarget.style.transform = ""; }}
          onClickCapture={(e) => { if (Date.now() - swipeClickBlock.current < 350) { e.preventDefault(); e.stopPropagation(); } }}
        >
          <div className="paywall-card-body" key={p.id} data-slide={slide}>
          <div className="paywall-card-head">
            <p className="paywall-price paywall-price-stacked" dir="auto">{introStep && localPrices.discountPercent > 0 && <span className="paywall-price-was"><s aria-label={ar ? `السعر قبل الخصم ${regularMonthly}` : `Regular price ${regularMonthly}`}>{regularMonthly}</s><em className="paywall-discount" dir="ltr">-{localPrices.discountPercent}%</em></span>}<span className="paywall-price-main"><strong>{shownPrice}</strong><span className="paywall-price-per">{per}</span></span></p>
            <span className="paywall-usage" aria-label={PLAN_USAGE[p.id] === 1 ? (ar ? "الاستخدام الأساسي" : "Standard usage") : (ar ? `استخدام ${PLAN_USAGE[p.id]} أضعاف Plus` : `${PLAN_USAGE[p.id]} times the usage of Plus`)}>
              <PhLightning weight="fill" aria-hidden className="paywall-usage-bolt" />
              <span className="paywall-usage-x" dir="ltr">x{PLAN_USAGE[p.id]}</span>
              <span>{ar ? "استخدام" : "usage"}</span>
            </span>
          </div>
          <ul className="paywall-features">{PLAN_FEATURES.map((f) => <li key={f.en}><span className="paywall-ico">{f.icon}</span><span>{ar ? f.ar : f.en}</span></li>)}</ul>
          <p className="paywall-fine">{ar ? `${p.name}: بوتات وفرق أكتر من غير حد ثابت لعدد البوتات، و${BROWSER_MINUTE_LIMITS[p.id]} دقيقة تصفح في الشهر${p.id === "ultra" ? "، وحد استخدام يومي أعلى" : " — حد الاستخدام اليومي الأعلى في Ultra بس"}.` : `${p.name}: more bots and teams with no fixed bot cap, and ${BROWSER_MINUTE_LIMITS[p.id]} browser minutes a month${p.id === "ultra" ? ", plus a higher daily usage allowance" : " — only Ultra raises the daily usage allowance"}.`}</p>
          </div>
          <button type="button" role="switch" aria-checked={wantYearly} className="paywall-yearly" onClick={() => setWantYearly((v) => !v)}>
            <span>{ar ? "ادفع سنوي" : "Pay yearly"}{bestSaving > 0 && <em>{ar ? `وفّر ${bestSaving}%` : `Save ${bestSaving}%`}</em>}</span>
            <i aria-hidden />
          </button>
          <button type="button" className="paywall-cta" disabled={current || !localPrices.ready || usage.isPending || usage.isError} onClick={() => setPaying(true)}>
            <span>{current ? (ar ? "باقتك الحالية" : "Current plan") : ar ? `اشترك في ${p.name}` : `Upgrade to ${p.name}`}</span>
          </button>
        </section>
        <footer className="paywall-foot">
          {localPrices.error && <button type="button" className="paywall-link" onClick={localPrices.retry}>{ar ? "تعذر تحميل السعر · إعادة المحاولة" : "Price unavailable · Retry"}</button>}
          {!yearly && <p className="paywall-fine paywall-ladder" dir="auto">
            {ar
              ? `${p.name}: الشهر الأول $${ladderUsd[0]}، التاني $${ladderUsd[1]}، التالت $${ladderUsd[2]}، وبعدها ${regularMonthly}${per} من الشهر الرابع.${localPrices.currency === "EGP" ? " بتدفع بما يعادلها بالجنيه وبيظهر قبل الدفع." : ""}`
              : `${p.name} intro: $${ladderUsd[0]} month 1, $${ladderUsd[1]} month 2, $${ladderUsd[2]} month 3, then ${regularMonthly}${per} from month 4.${localPrices.currency === "EGP" ? " Charged as the EGP equivalent, shown before you pay." : ""}`}
          </p>}
          <p className="paywall-fine" dir="auto">
            {ar ? `${shownPrice}${per}. الغِ في أي وقت.` : `${shownPrice}${per}. Cancel anytime.`}
            {wantYearly && !hasYearly && (ar ? ` باقة ${p.name} شهري بس حاليًا.` : ` ${p.name} is monthly only for now.`)}
          </p>
          {autoCharge && <p className="paywall-fine" role="status">{ar ? <>خصم تلقائي {autoCharge.nextChargeAt ? <>يوم <span dir="auto" className="ceyo-date">{new Date(autoCharge.nextChargeAt).toLocaleDateString("ar")}</span></> : ""}{autoCharge.cardLast4 ? ` من البطاقة المنتهية بـ ${autoCharge.cardLast4}` : ""}. </> : <>Automatic charge{autoCharge.nextChargeAt ? <> on <span dir="auto" className="ceyo-date">{new Date(autoCharge.nextChargeAt).toLocaleDateString()}</span></> : ""}{autoCharge.cardLast4 ? ` to the card ending ${autoCharge.cardLast4}` : ""}. </>}<button type="button" className="paywall-link paywall-inline" disabled={cancellingAutoCharge} onClick={() => void cancelAutoCharge()}>{ar ? "إلغاء الخصم التلقائي" : "Cancel automatic charge"}</button></p>}
          {localPrices.approximate && <p className="paywall-fine">{ar ? "السعر المحلي تقريبي، والنهائي بيظهر وقت الدفع." : "Approximate price; final amount at checkout."}</p>}
          {localPrices.methods?.length > 0 && <p className="paywall-fine">{ar ? `طرق الدفع عندك: ${localPrices.methods.map((m) => m === "Card" ? "بطاقة" : m === "Vodafone Cash" ? "فودافون كاش" : m).join(" · ")}` : `Your payment methods: ${localPrices.methods.join(" · ")}`}</p>}
          {web && localPrices.provider === "kashier" && localPrices.country && localPrices.country !== "EG" && <p className="paywall-fine">{ar ? "الدفع بالبطاقة وبيتخصم بالجنيه المصري (EGP) عن طريق Kashier؛ المبلغ النهائي بيظهر وقت الدفع." : "Card payment is charged in Egyptian pounds (EGP) through Kashier; final amount at checkout."}</p>}
          <nav className="paywall-legal" aria-label={ar ? "روابط قانونية" : "Legal"}>
            <a href="/privacy">{ar ? "الخصوصية" : "Privacy"}</a><span aria-hidden>·</span>
            <a href="/terms">{ar ? "الشروط" : "Terms"}</a><span aria-hidden>·</span>
            <a href="/subscription-terms">{ar ? "شروط الاشتراك" : "Subscription terms"}</a><span aria-hidden>·</span>
            <a href="/refund">{ar ? "الاسترجاع" : "Refunds"}</a><span aria-hidden>·</span>
            <a href="/contact">{ar ? "تواصل معانا" : "Contact"}</a>
          </nav>
        </footer>
      </div>
      {paying && <Suspense fallback={null}><CheckoutSheet tier={p.id} name={p.name} interval={interval} onClose={() => setPaying(false)} /></Suspense>}
    </div>
  );
}

type VaultItem = { id: string; kind: "login" | "card" | "contact"; title: string; detail: string; hasSecret?: boolean; holder?: string; expiry?: string; aiUsage?: string };
const vaultDb = supabase as any;
/** Bots read metadata through read_vault; login passwords are AES-256-GCM encrypted server-side (saveVaultSecret) and never stored on this device. */
const vaultRow = (userId: string, item: VaultItem) => ({ id: item.id, user_id: userId, kind: item.kind, title: item.title, detail: item.detail, holder: item.holder || null, expiry: item.expiry || null, ai_usage: item.aiUsage || null });
const VAULT_KEY = "ceyo_vault_v1";

function Vault_({ nav }: { nav: Nav }) {
  const [tab, setTab] = useState<"all" | VaultItem["kind"]>("all");
  const [items, setItems] = useState<VaultItem[]>([]);
  const [adding, setAdding] = useState<VaultItem["kind"] | null>(null);
  const [menu, setMenu] = useState(false);
  const [query, setQuery] = useState("");
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);
  const [vaultKey, setVaultKey] = useState<string | null>(null);
  const [vaultUser, setVaultUser] = useState<string | null>(null);
  const [holder, setHolder] = useState("");
  const [expiry, setExpiry] = useState("");
  const [aiUsage, setAiUsage] = useState("");
  useEffect(() => {
    void supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) return;
      const key = `${VAULT_KEY}:${data.user.id}`;
      setVaultKey(key); setVaultUser(data.user.id);
      let local: VaultItem[] = [];
      try { const saved: unknown = JSON.parse(readSetting(key) || "[]"); local = Array.isArray(saved) ? saved.filter((item): item is VaultItem => Boolean(item && typeof item === "object" && "id" in item && "title" in item && "detail" in item && "kind" in item && typeof item.id === "string" && typeof item.title === "string" && typeof item.detail === "string" && ["login", "card", "contact"].includes(item.kind))) : []; } catch { local = []; }
      // Legacy builds kept login passwords as plaintext in localStorage.
      // Migrate each into the encrypted server vault, then strip it from the
      // device either way (telling the user if a move failed) — plaintext
      // passwords never remain in local storage.
      const legacy = local.filter((item: any) => item.kind === "login" && typeof item.password === "string" && item.password);
      if (legacy.length) {
        let moved = 0;
        try {
          const { saveVaultSecret } = await import("@/lib/ceyo/vaultSecrets.functions");
          for (const item of legacy as any[]) {
            try {
              const saved = await saveVaultSecret({ data: { kind: "login", title: item.title, detail: item.detail, secret: item.password } });
              item.id = saved.id; item.hasSecret = true; moved++;
            } catch { /* reported below; password still stripped */ }
          }
        } catch { /* reported below */ }
        local = local.map((item: any) => { const { password: _pw, ...rest } = item; return rest as VaultItem; });
        saveSetting(key, JSON.stringify(local));
        if (moved === legacy.length) toast.success("Moved your saved logins into the encrypted vault.");
        else toast.error("Some saved logins could not be moved into the encrypted vault and were removed from this device for safety. Please add them again.");
      } else {
        local = local.map((item: any) => { const { password: _pw, ...rest } = item; return rest as VaultItem; });
      }
      setItems(local);
      // Merge with the account copy so the same Vault shows on every device and bots can read it.
      // secret_last4/secret_updated_at arrive with the Dec 26 vault SQL; fall
      // back to the legacy column set until it is applied (honest hasSecret
      // then comes only from the local metadata flag).
      let remote = await vaultDb.from("vault_items").select("id,kind,title,detail,holder,expiry,ai_usage,secret_last4,secret_updated_at").eq("user_id", data.user.id).order("created_at", { ascending: false });
      if (remote.error) remote = await vaultDb.from("vault_items").select("id,kind,title,detail,holder,expiry,ai_usage").eq("user_id", data.user.id).order("created_at", { ascending: false });
      if (remote.error) return;
      const byId = new Map(local.map((item) => [item.id, item]));
      const merged: VaultItem[] = (remote.data || []).map((r: any) => ({ ...byId.get(r.id), id: r.id, kind: r.kind, title: r.title, detail: r.detail, holder: r.holder || undefined, expiry: r.expiry || undefined, aiUsage: r.ai_usage || undefined, hasSecret: Boolean(r.secret_updated_at || r.secret_last4 || byId.get(r.id)?.hasSecret) || undefined }));
      const remoteIds = new Set(merged.map((item) => item.id));
      const missing = local.filter((item) => !remoteIds.has(item.id) && !(item.kind === "card" && !/^\d{4}$/.test(item.detail)));
      if (missing.length) await vaultDb.from("vault_items").upsert(missing.map((item) => vaultRow(data.user!.id, item)));
      const next = [...merged, ...missing];
      setItems(next);
      saveSetting(key, JSON.stringify(next));
    });
  }, []);
  useEffect(() => {
    if (!menu) return;
    const close = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenu(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [menu]);
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const save = (next: VaultItem[]) => { if (!vaultKey) return false; if (!saveSetting(vaultKey, JSON.stringify(next))) { toast.error("Could not save to this device."); return false; } setItems(next); return true; };
  const syncAdd = (item: VaultItem) => { if (vaultUser) void vaultDb.from("vault_items").upsert(vaultRow(vaultUser, item)).then((r: any) => { if (r.error) toast.error("Saved on this device; couldn't sync to your account."); }); };
  const syncRemove = (item: VaultItem) => {
    if (!vaultUser) return;
    void vaultDb.from("vault_items").delete().eq("id", item.id).eq("user_id", vaultUser).then((r: any) => {
      if (r.error) {
        // Keep device and account in agreement; otherwise the next load
        // merges the still-synced row back in as if never deleted.
        setItems((current) => {
          if (current.some((candidate) => candidate.id === item.id)) return current;
          const restored = [item, ...current];
          if (vaultKey) saveSetting(vaultKey, JSON.stringify(restored));
          return restored;
        });
        toast.error("Couldn't delete from your account; the item was restored.");
      }
    });
  };
  const shown = items.filter((item) => (tab === "all" || item.kind === tab) && `${item.title} ${item.detail}`.toLowerCase().includes(query.toLowerCase()));
  const labels = { login: "Login", card: "Card", contact: "Contact info" } as const;
  const count = (kind: VaultItem["kind"]) => items.filter((item) => item.kind === kind).length;
  const openAdd = (kind: VaultItem["kind"]) => { setAdding(kind); setMenu(false); setTitle(""); setDetail(""); setPassword(""); setShowPw(false); setHolder(""); setExpiry(""); setAiUsage(""); };
  const expiryOk = /^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry);
  const cardReady = adding !== "card" || (/^\d{4}$/.test(detail.trim()) && expiryOk && holder.trim().length >= 2);
  return (
    <Shell
      className="ceyo-vault"
      title={adding ? `New ${labels[adding].toLowerCase()}` : "Vault"}
      back={() => adding ? setAdding(null) : backToPrevious(() => nav("/settings", { replace: true }))}
      action={!adding && <div className="hub-plus-wrap" ref={menuRef}>
        <Button variant="ghost" size="icon" type="button" className="gx-round" aria-label="Add vault item" aria-expanded={menu} onClick={() => setMenu((value) => !value)}><Plus size={21} /></Button>
        {menu && <div className="hub-menu hub-plus-menu ceyo-vault-menu" role="menu">
          <Button variant="ghost" type="button" role="menuitem" onClick={() => openAdd("login")}><KeyRound size={17} />Login</Button>
          <Button variant="ghost" type="button" role="menuitem" onClick={() => openAdd("card")}><CreditCard size={17} />Card</Button>
          <Button variant="ghost" type="button" role="menuitem" onClick={() => openAdd("contact")}><User size={17} />Contact info</Button>
        </div>}
      </div>}
    >
      {!adding && <div className="ceyo-vault-tabs" role="tablist" aria-label="Vault categories">
        {([["all", "All"], ["login", "Logins"], ["card", "Payments"], ["contact", "Contact info"]] as const).map(([kind, name]) => (
          <Button variant="ghost" type="button" role="tab" aria-selected={tab === kind} key={kind} data-active={tab === kind} onClick={() => setTab(kind)}>
            {name}<span>{kind === "all" ? items.length : count(kind)}</span>
          </Button>
        ))}
      </div>}
      {adding && <form className="ceyo-vault-editor" onSubmit={async (event) => {
        event.preventDefault();
        if (!title.trim()) return;
        if (adding === "login" && (!detail.trim() || !password)) { toast.error("Enter the email or username and the password"); return; }
        try { validateVaultDetail(adding, detail); } catch (error) { toast.error(error instanceof Error ? error.message : "Invalid details"); return; }
        if (adding === "card" && !cardReady) { toast.error("Enter the cardholder name, last 4 digits and expiry (MM/YY)"); return; }
        const item: VaultItem = { id: crypto.randomUUID(), kind: adding, title: title.trim(), detail: detail.trim(), ...(adding === "card" ? { holder: holder.trim(), expiry, aiUsage: aiUsage.trim() || undefined } : {}) };
        if (adding === "login") {
          // Password goes only to the server function, which encrypts it
          // (AES-256-GCM) into vault_items; it is never kept on this device.
          // Failure = honest error, nothing saved (no fake label-save).
          try {
            const { saveVaultSecret } = await import("@/lib/ceyo/vaultSecrets.functions");
            const saved = await saveVaultSecret({ data: { kind: "login", title: item.title, detail: item.detail, secret: password } });
            item.id = saved.id; item.hasSecret = true;
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not save to the secure vault. Nothing was saved.");
            return;
          }
          setPassword("");
          if (!save([item, ...items.filter((candidate) => candidate.id !== item.id)])) return;
          setAdding(null);
          toast.success("Saved to your encrypted vault");
          return;
        }
        if (!save([item, ...items])) return;
        syncAdd(item);
        setAdding(null);
        toast.success("Saved to your vault");
      }}>
        <div className="ceyo-vault-fields">
          <label className="ceyo-vault-field"><span>{adding === "login" ? "Website" : adding === "card" ? "Card name" : "Label"}</span><input aria-label="Title" maxLength={100} placeholder={adding === "login" ? "example.com" : adding === "card" ? "e.g. Travel" : "e.g. Home"} value={title} onChange={(event) => setTitle(event.target.value)} autoFocus /></label>
          <label className="ceyo-vault-field"><span>{adding === "login" ? "Username or email" : adding === "card" ? "Last 4 digits" : "Contact details"}</span><input aria-label="Details" maxLength={adding === "card" ? 4 : 160} inputMode={adding === "card" ? "numeric" : "text"} pattern={adding === "card" ? "[0-9]{4}" : undefined} placeholder={adding === "login" ? "name@example.com" : adding === "card" ? "1234" : "Phone, email or address"} value={detail} onChange={(event) => setDetail(event.target.value)} autoComplete={adding === "login" ? "username" : undefined} /></label>
          {adding === "card" && <>
            <label className="ceyo-vault-field"><span>Cardholder name</span><input aria-label="Cardholder name" maxLength={100} autoComplete="cc-name" placeholder="Name on the card" value={holder} onChange={(event) => setHolder(event.target.value)} /></label>
            <label className="ceyo-vault-field"><span>Expiry date</span><input aria-label="Expiry date" inputMode="numeric" maxLength={5} autoComplete="cc-exp" placeholder="MM/YY" value={expiry} onChange={(event) => { const d = event.target.value.replace(/\D/g, "").slice(0, 4); setExpiry(d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d); }} /></label>
            <label className="ceyo-vault-field"><span>What can the AI use this card for?</span><textarea aria-label="What can the AI use this card for" maxLength={1000} rows={3} placeholder="e.g. Only subscriptions and online groceries, up to $50 a month" value={aiUsage} onChange={(event) => setAiUsage(event.target.value)} /></label>
          </>}
          {adding === "login" && <label className="ceyo-vault-field"><span>Password</span><span className="flex items-center gap-2"><input aria-label="Password" type={showPw ? "text" : "password"} autoComplete="current-password" maxLength={200} placeholder="••••••••" value={password} onChange={(event) => setPassword(event.target.value)} className="min-w-0 flex-1" /><Button variant="ghost" size="sm" type="button" onClick={() => setShowPw((v) => !v)}>{showPw ? "Hide" : "Show"}</Button></span></label>}
        </div>
        <p className="ceyo-vault-note">{adding === "card" ? "For your safety Ceyo saves only the last four digits — never the full card number or the security code (CVC). Your bots can read this card's name, holder, expiry and allowed use." : adding === "login" ? "Your password is encrypted in your vault; your bots can use it to sign in for you, and it is never shown in chat or stored on this device." : "Saved to your account, privately for you."}</p>
        <Button variant="ghost" type="submit" className="ceyo-vault-save" disabled={!title.trim() || !cardReady || (adding === "login" && (!detail.trim() || !password))}>{adding === "card" ? "Add card" : adding === "contact" ? "Save contact info" : "Save login"}</Button>
      </form>}
      {!adding && shown.length > 0 && <div className="ceyo-vault-list">{shown.map((item) => <div className="ceyo-vault-row" key={item.id}>
        <span className="ceyo-row-icon">{item.kind === "card" ? <CreditCard size={18} /> : item.kind === "login" ? <KeyRound size={18} /> : <User size={18} />}</span>
        <span><strong>{item.title}</strong><small>{item.kind === "card" ? `•••• ${item.detail}${item.expiry ? ` · ${item.expiry}` : ""}${item.holder ? ` · ${item.holder}` : ""}` : item.detail}{item.hasSecret ? " · ••••••••" : ""}</small>{item.aiUsage && <small className="ceyo-vault-usage">AI may use for: {item.aiUsage}</small>}</span>
        <Button variant="ghost" size="icon" type="button" aria-label={`Delete ${item.title}`} onClick={() => { if (save(items.filter((candidate) => candidate.id !== item.id))) syncRemove(item); }}><Trash2 size={16} /></Button>
      </div>)}</div>}
      {!shown.length && !adding && <div className="hub-empty-state"><span className="hub-empty-icon"><Vault size={22} /></span><strong>{items.length ? "No matching items" : "Your vault is empty"}</strong><p>{items.length ? "Try another search or category." : "Add a login, card label or contact info from the + button."}</p></div>}
      {!adding && <><details className="ceyo-vault-security"><summary>Privacy and security</summary><p className="ceyo-vault-note">Ceyo never stores a card's full number or security code. Login passwords are encrypted in your vault (AES-256-GCM) and only used server-side to sign in for you; they are never stored on this device or shown in chat.</p></details>
      <div className="ceyo-bottom-search"><Search size={20} /><input aria-label="Search Vault" placeholder="Search Vault" value={query} onChange={(event) => setQuery(event.target.value)} /></div></>}
    </Shell>
  );
}

function Devices({ nav }: { nav: Nav }) {
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ["my-device-sessions", getAuthState().userId], queryFn: listDeviceSessions });
  const signOutOthers = async () => {
    if (!(await askConfirm({ title: "Sign out of other devices?", body: "Your current device stays signed in. Other devices will need to sign in again.", confirm: "Sign out", danger: true }))) return;
    setBusy(true);
    try {
      await revokeOtherDeviceSessions();
      await q.refetch();
      toast.success("Other devices can no longer refresh their sessions.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not sign out other devices"); } finally { setBusy(false); }
  };
  return (
    <Shell title="Manage your devices" back={() => backToPrevious(() => nav("/settings", { replace: true }))} className="ceyo-devices-screen">
      {q.isPending ? <p className="st-empty" role="status">Loading devices…</p> : q.isError ? <div className="ceyo-device-error" role="alert"><p>Could not load your signed-in devices.</p><Button variant="secondary" onClick={() => void q.refetch()}>Try again</Button></div> : <>
        <Group title="Signed-in devices">
          {q.data.length ? q.data.map((session) => <article className="ceyo-device-row" key={session.id}>
            <span className="ceyo-device-symbol">{/Android|iPhone|iPad/i.test(session.user_agent ?? "") ? <Smartphone size={24} /> : <Monitor size={24} />}</span>
            <div className="ceyo-device-copy"><strong>{deviceLabel(session.user_agent)}</strong><span>{session.is_current ? "This device" : "Signed in"}</span><small>{session.last_active_at ? <>Last refreshed <span dir="ltr">{new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(session.last_active_at))}</span></> : "Last refresh unavailable"}</small></div>
          </article>) : <p className="st-empty">No active sessions found.</p>}
        </Group>
        <Group><Row label={busy ? "Signing out…" : "Sign out of other devices"} danger disabled={busy || !q.data.some((session) => !session.is_current)} onClick={() => void signOutOthers()} /></Group>
        <details className="ceyo-device-security"><summary>Session security<ChevronDown size={16} /></summary><p>Your current device stays signed in. Other devices cannot renew their sessions; an existing access token may remain valid until it expires.</p></details>
      </>}
    </Shell>
  );
}

type PhoneCallRow = { id: string; direction: string; counterpart: string; status: string; purpose: string | null; summary: string | null; created_at: string };
const CALL_STATUS: Record<string, string> = { dialing: "Calling…", in_progress: "On the call", completed: "Done", no_answer: "No answer", failed: "Failed" };

async function phoneApi(body: Record<string, string>) {
  const { data } = await supabase.auth.getSession();
  const res = await fetch("/api/phone", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token || ""}` }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || "Phone service unavailable");
  return json;
}

function Phone({ nav }: { nav: Nav }) {
  const [mobile, setMobile] = useState("");
  const [savedMobile, setSavedMobile] = useState("");
  const [bots, setBots] = useState<Array<{ id: string; name: string }>>([]);
  const [lines, setLines] = useState<Record<string, string>>({});
  const [calls, setCalls] = useState<PhoneCallRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id;
    if (!uid) return;
    const [profile, botRows, numbers, callRows] = await Promise.all([
      supabase.from("profiles").select("phone_e164").eq("id", uid).maybeSingle(),
      supabase.from("bots").select("id,name").eq("owner_id", uid).order("created_at"),
      supabase.from("phone_numbers").select("bot_id,e164"),
      supabase.from("phone_calls").select("id,direction,counterpart,status,purpose,summary,created_at").order("created_at", { ascending: false }).limit(20),
    ]);
    const phone = profile.data?.phone_e164 || "";
    setSavedMobile(phone);
    setMobile((current) => current || phone);
    setBots(botRows.data || []);
    setLines(Object.fromEntries((numbers.data || []).filter((n: { bot_id: string | null }) => n.bot_id).map((n: { bot_id: string; e164: string }) => [n.bot_id, n.e164])));
    setCalls(callRows.data || []);
  };
  useEffect(() => {
    void load();
    void phoneApi({ action: "sync" }).then(load).catch(() => undefined);
  }, []);

  const saveMobile = async () => {
    const { normalizeE164 } = await import("@/lib/phone/phoneRules");
    const value = mobile.trim() ? normalizeE164(mobile) : null;
    if (mobile.trim() && !value) return toast.error("Use international format, e.g. +20 101 234 5678");
    const { data: auth } = await supabase.auth.getUser();
    const { error } = await supabase.from("profiles").update({ phone_e164: value }).eq("id", auth.user?.id || "");
    if (error) return toast.error(error.message);
    setSavedMobile(value || "");
    setMobile(value || "");
    toast.success(value ? "Mobile number saved" : "Mobile number removed");
  };

  const toggleLine = async (botId: string) => {
    setBusy(botId);
    try {
      if (lines[botId]) {
        if (!(await askConfirm({ title: "Remove this number?", body: "People calling it will no longer reach this agent.", confirm: "Remove", danger: true }))) return;
        await phoneApi({ action: "release", botId });
        toast.success("Number removed");
      } else {
        const { number } = await phoneApi({ action: "assign", botId });
        toast.success(`Number ${number.e164} is now this agent's line`);
      }
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update the number");
    } finally { setBusy(null); }
  };

  const callTone = (status: string) => status === "completed" ? "ok" : status === "failed" || status === "no_answer" ? "bad" : status === "dialing" || status === "in_progress" ? "live" : undefined;

  return (
    <Shell title="Phone calls" back={() => backToPrevious(() => nav("/settings", { replace: true }))}>
      <h2 className="st-section">Your mobile number</h2>
      <form className="st-phone-field" onSubmit={(event) => { event.preventDefault(); void saveMobile(); }}>
        <input className="ceyo-input" type="tel" inputMode="tel" autoComplete="tel" dir="ltr" aria-label="Your mobile number" placeholder="+20 101 234 5678" value={mobile} maxLength={24} onChange={(event) => setMobile(event.target.value)} />
        <button type="submit" className="st-btn" disabled={mobile.trim() === savedMobile}>Save</button>
      </form>
      <p className="st-hint">Ask any agent "call me" and it rings this number.</p>

      <Group title="Agent numbers">
        {bots.length ? bots.map((bot) => (
          <div className="st-line" key={bot.id}>
            <span className="st-call-icon" data-tone={lines[bot.id] ? "ok" : undefined}><PhoneIcon size={17} /></span>
            <span className="st-line-copy">
              <strong>{bot.name}</strong>
              <small dir="ltr">{lines[bot.id] ? formatPhone(lines[bot.id]) : "No number yet"}</small>
            </span>
            <button type="button" className="st-chip" data-tone={lines[bot.id] ? "danger" : "primary"} disabled={busy === bot.id} onClick={() => void toggleLine(bot.id)}>
              {busy === bot.id ? "…" : lines[bot.id] ? "Remove" : "Get number"}
            </button>
          </div>
        )) : <p className="st-empty">No agents yet.</p>}
      </Group>
      <p className="ceyo-note">Anyone who calls an agent's number talks to that agent. A summary of each call appears in its chat.</p>

      <Group title="Recent calls">
        {calls.length ? calls.map((call) => (
          <div className="st-line" key={call.id}>
            <span className="st-call-icon" data-tone={callTone(call.status) === "bad" ? "bad" : undefined}>{call.direction === "inbound" ? <PhoneIncoming size={17} /> : <PhoneOutgoing size={17} />}</span>
            <span className="st-line-copy">
              <strong dir="ltr" style={{ textAlign: "start" }}>{formatPhone(call.counterpart)}</strong>
              <small>{(call.summary || call.purpose || "").slice(0, 140) || (call.direction === "inbound" ? "Incoming call" : "Outgoing call")} · {callTime(call.created_at)}</small>
            </span>
            <span className="st-badge" data-tone={callTone(call.status)}>{CALL_STATUS[call.status] || call.status}</span>
          </div>
        )) : <p className="st-empty">No phone calls yet.</p>}
      </Group>
      <p className="ceyo-note">These are real phone calls: up to 10 a day, 10 minutes each. Agents only call when you ask them in the chat.</p>
    </Shell>
  );
}

/** "+201001234567" → "+20 100 123 4567"; "+12352047886" → "+1 235 204 7886". */
const DIAL_CODES = ["1", "20", "44", "966", "971", "965", "974", "973", "968", "962", "961", "212", "216", "213", "33", "49", "90"];
function formatPhone(raw: string) {
  const d = (raw || "").replace(/[^\d+]/g, "");
  if (!d.startsWith("+")) return raw;
  const cc = DIAL_CODES.filter((c) => d.slice(1).startsWith(c)).sort((a, b) => b.length - a.length)[0];
  if (!cc) return raw;
  const rest = d.slice(1 + cc.length);
  const parts = rest.length === 10 ? [rest.slice(0, 3), rest.slice(3, 6), rest.slice(6)] : rest.length === 9 ? [rest.slice(0, 2), rest.slice(2, 5), rest.slice(5)] : [rest];
  return `+${cc} ${parts.join(" ")}`;
}
function callTime(iso: string) {
  const t = new Date(iso); const mins = Math.round((Date.now() - t.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 1440 && t.getDate() === new Date().getDate()) return t.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return t.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + ", " + t.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function Computer({ nav }: { nav: Nav }) {
  const ar = useUserLang().startsWith("ar");
  const [desk, setDesk] = useState<import("@/lib/ceyo/desktopBridge").DesktopStatus | null>(null);
  const [perms, setPerms] = useState<import("@/lib/ceyo/desktopBridge").DesktopPermissions | null>(null);
  const loadDesk = useCallback(async () => {
    const { desktopBridge } = await import("@/lib/ceyo/desktopBridge");
    const b = desktopBridge(); if (!b) return;
    try { setDesk(await b.status()); setPerms(await b.permissions()); } catch { /* old app version */ }
  }, []);
  useEffect(() => { void loadDesk(); }, [loadDesk]);
  const autoPair = async () => {
    const { desktopBridge } = await import("@/lib/ceyo/desktopBridge");
    const b = desktopBridge(); if (!b || busy) return; setBusy(true);
    try {
      const { desktopCreatePairingCode } = await import("@/lib/ceyo/desktop.functions");
      const { code } = await desktopCreatePairingCode();
      await b.pair(code); toast.success(ar ? "اتربط الكمبيوتر" : "Computer connected");
      await loadDesk(); void loadDevices();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Pairing failed"); }
    finally { setBusy(false); }
  };
  const cyclePerm = async (category: string, origin?: string) => {
    const { desktopBridge, nextPermission, PERMISSION_DEFAULTS } = await import("@/lib/ceyo/desktopBridge");
    const b = desktopBridge(); if (!b || !perms) return;
    const cur = (origin ? perms.sites[origin]?.[category] : perms.categories[category]) || PERMISSION_DEFAULTS[category];
    await b.setPermission(category, nextPermission(cur), origin || null);
    setPerms(await b.permissions());
  };
  const [pairCode, setPairCode] = useState<string | null>(null);
  const [devices, setDevices] = useState<Array<{ id: string; name: string; os?: string | null; last_seen_at?: string | null }>>([]);
  const [busy, setBusy] = useState(false);
  const loadDevices = useCallback(async () => {
    try {
      const { desktopListDevices } = await import("@/lib/ceyo/desktop.functions");
      setDevices((await desktopListDevices()).devices);
    } catch { /* tables may not exist yet; keep empty state */ }
  }, []);
  useEffect(() => { void loadDevices(); }, [loadDevices]);
  const makePairCode = async () => {
    if (busy) return; setBusy(true);
    try {
      const { desktopCreatePairingCode } = await import("@/lib/ceyo/desktop.functions");
      setPairCode((await desktopCreatePairingCode()).code);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      toast.error(/Missing Supabase|not set up/i.test(msg)
        ? (ar ? "ربط الكمبيوتر لسه بيجهز على السيرفر — جرّب كمان شوية" : "Computer pairing is still being set up on the server — try again shortly")
        : msg || (ar ? "معرفناش نعمل كود الربط" : "Could not create a pairing code"));
    } finally { setBusy(false); }
  };
  const copyPairCode = async () => {
    if (!pairCode) return;
    try { await navigator.clipboard.writeText(pairCode); toast.success(ar ? "اتنسخ الكود" : "Code copied"); }
    catch { toast(pairCode); }
  };
  const revoke = async (id: string, name: string) => {
    if (!(await askConfirm({ title: ar ? `تفصل ${name}؟` : `Disconnect ${name}?`, confirm: ar ? "افصل" : "Disconnect", danger: true }))) return;
    try {
      const { desktopRevokeDevice } = await import("@/lib/ceyo/desktop.functions");
      await desktopRevokeDevice({ data: { deviceId: id } });
      toast.success(ar ? "اتفصل" : "Disconnected");
      void loadDevices();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
  };
  return (
    <Shell title="Agent Computer" className="ceyo-computer-screen" back={() => backToPrevious(() => nav("/settings", { replace: true }))}>
      <section className="ceyo-computer-frame" aria-label={ar ? "حالة وكيل الكمبيوتر" : "Agent Computer status"}>
        <div className="ceyo-computer-frame-bar"><span>{ar ? "كمبيوتر البوت" : "Bot computer"}</span><span>{ar ? "جاهز" : "Ready"}</span></div>
        <div className="ceyo-computer-frame-body">
          <strong>{ar ? "جاهز" : "Ready"}</strong>
          <p>{ar
            ? "البوتات بتشتغل في مساحة عمل سحابية وقت ما المهمة تحتاجها — اطلب من البوت بس وهو بيكمل الشغل."
            : "Bots work in a cloud workspace whenever a task needs it — just ask your bot to do the work."}</p>
          <i className="ceyo-computer-cursor" aria-hidden="true" />
        </div>
      </section>
      <Group title="Ceyo Desktop">
        {/* computer.ceyo.si has no DNS yet — honest coming-soon row instead of a dead link; the pairing feature itself stays. */}
        <Row label={ar ? "صفحة ربط الكمبيوتر" : "Computer pairing page"} sub={ar ? "computer.ceyo.si — قريبًا، لسه مش متاح" : "computer.ceyo.si — coming soon, not available yet"} value={ar ? "قريبًا" : "Coming soon"} disabled right={<Globe size={17} />} />
        <Row label={ar ? "نزّل تطبيق ويندوز" : "Download for Windows"} sub="Ceyo Desktop 1.0.1 · Windows 10/11" onClick={() => window.open("https://github.com/elgiza2/ceyo-downloads/releases/download/v1.0.1/Ceyo-Setup-1.0.1.exe", "_blank", "noopener")} right={<Monitor size={17} />} />
        <Row label={ar ? "نزّل تطبيق أندرويد" : "Download for Android"} sub={ar ? "Ceyo 1.7.11 · أندرويد · مش على Google Play لسه" : "Ceyo 1.7.11 · Android · not on Google Play yet"} onClick={() => window.open("https://github.com/elgiza2/ceyo-downloads/releases/download/android-v1.7.11/Ceyo-1.7.11-55.apk", "_blank", "noopener")} right={<Smartphone size={17} />} />
        {pairCode
          ? <Row label={ar ? "كود الربط" : "Pairing code"} value={pairCode} sub={ar ? "صالح 10 دقايق — دخّله من جوه برنامج Ceyo Desktop على كمبيوترك" : "Valid 10 minutes — enter it inside Ceyo Desktop on your computer"} onClick={copyPairCode} right={<Copy size={17} />} />
          : <Row label={ar ? "اربط كمبيوترك" : "Connect your computer"} sub={ar ? "اعمل كود ربط لبرنامج Ceyo Desktop" : "Create a pairing code for Ceyo Desktop"} onClick={makePairCode} right={<Plus size={17} />} />}
        {devices.length === 0
          ? <Row label={ar ? "الكمبيوترات المتصلة" : "Connected computers"} value={ar ? "لا يوجد بعد" : "None yet"} right={<Monitor size={17} />} />
          : devices.map((d) => (
            <Row key={d.id} label={d.name} sub={[d.os, d.last_seen_at ? new Date(d.last_seen_at).toLocaleString() : null].filter(Boolean).join(" · ")}
              value={ar ? "افصل" : "Disconnect"} onClick={() => revoke(d.id, d.name)} right={<Monitor size={17} />} />
          ))}
      </Group>
      {desk && (
        <Group title={ar ? "هذا الكمبيوتر" : "This computer"}>
          <Row label={desk.deviceName} sub={`Ceyo Desktop ${desk.version} · ${desk.platform}`}
            value={desk.paired ? (ar ? "متصل" : "Connected") : (ar ? "اربط" : "Connect")}
            onClick={desk.paired ? undefined : autoPair} right={<Monitor size={17} />} />
          <Row label={ar ? "يفتح مع الكمبيوتر" : "Start with computer"} value={desk.autoStart ? (ar ? "شغال" : "On") : (ar ? "مقفول" : "Off")}
            onClick={async () => { const { desktopBridge } = await import("@/lib/ceyo/desktopBridge"); await desktopBridge()?.setAutoStart(!desk.autoStart); void loadDesk(); }} right={<Check size={17} />} />
        </Group>
      )}
      {desk && perms && (
        <Group title={ar ? "الصلاحيات — دوس للتبديل" : "Permissions — tap to change"}>
          {([
            ["computer.read", ar ? "الكمبيوتر — قراءة" : "Computer — read", ar ? "سكرين شوت ومعلومات وملفات" : "Screenshot, info, list files"],
            ["computer.write", ar ? "الكمبيوتر — تحكم" : "Computer — control", ar ? "برامج وماوس وكيبورد" : "Apps, mouse, keyboard"],
            ["computer.shell", ar ? "الكمبيوتر — أوامر" : "Computer — commands", "Shell"],
            ["web.read", ar ? "الويب — قراءة" : "Web — read", ar ? "قراءة الصفحات في متصفح البرنامج" : "Read pages in the app browser"],
            ["web.write", ar ? "الويب — تحكم" : "Web — control", ar ? "فتح مواقع وضغط وكتابة" : "Open sites, click, type"],
          ] as const).map(([id, label, sub]) => (
            <Row key={id} label={label} sub={sub}
              value={{ allow: ar ? "سماح" : "Allow", ask: ar ? "اسألني" : "Ask", deny: ar ? "منع" : "Deny" }[perms.categories[id] || ({ "computer.read": "allow", "web.read": "allow" } as Record<string, string>)[id] || "ask"]}
              onClick={() => cyclePerm(id)} right={<Globe size={17} />} />
          ))}
          {Object.entries(perms.sites).flatMap(([origin, cats]) =>
            Object.entries(cats).map(([id, v]) => (
              <Row key={`${origin}-${id}`} label={origin.replace("https://", "")} sub={id}
                value={{ allow: ar ? "سماح" : "Allow", ask: ar ? "اسألني" : "Ask", deny: ar ? "منع" : "Deny" }[v]}
                onClick={() => cyclePerm(id, origin)} right={<Globe size={17} />} />
            )))}
        </Group>
      )}
      <p className="ceyo-note">{ar
        ? "Ceyo Desktop بيفتح موقع Ceyo نفسه، وبوتاتك تتحكم في كمبيوترك والويب من جوه البرنامج: برامج، سكرين شوت، ماوس وكيبورد، وفتح مواقع وضغط وكتابة فيها — كل حاجة بصلاحيات سماح/اسألني/منع، وتسجيل دخول المواقع بيتحفظ."
        : "Ceyo Desktop opens the Ceyo website itself; your bots control your computer and the web inside the app — apps, screenshot, mouse, keyboard, opening sites, clicking and typing — all under Allow/Ask/Deny permissions, with site logins kept."}</p>
    </Shell>
  );
}

function Permissions({ nav }: { nav: Nav }) {
  const ar = useUserLang().startsWith("ar");
  const [promptKind, setPromptKind] = useState<PermissionPromptKind | null>(null);
  const [notifState, setNotifState] = useState<string>("default");
  const [locGranted, setLocGranted] = useState(false);
  const [contactsGranted, setContactsGranted] = useState(false);
  const [micGranted, setMicGranted] = useState(false);
  const native = isNativeApp();
  const [nativeSt, setNativeSt] = useState<PhoneAssistantStatus | null>(null);
  const kinds = devicePermissionKinds(native);

  const refreshDevice = () => {
    if (native) {
      setNativeSt(phoneStatus());
      try { if (localStorage.getItem("ceyo.perm.mic") === "granted") setMicGranted(true); } catch { /* ignore */ }
      return;
    }
    if (typeof Notification !== "undefined") setNotifState(Notification.permission);
    try {
      setLocGranted(localStorage.getItem("ceyo.perm.location") === "granted");
      setContactsGranted(localStorage.getItem("ceyo.perm.contacts") === "granted");
      setMicGranted(localStorage.getItem("ceyo.perm.mic") === "granted");
    } catch { /* ignore */ }
  };

  useEffect(() => {
    refreshDevice();
    const onVisible = () => { if (!document.hidden) refreshDevice(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("pageshow", onVisible);
    // Granting a native permission happens in an in-place system dialog (or
    // system Settings) that fires no visibility/focus event in the WebView,
    // so the row stayed "Off" forever after approval. Poll the real device
    // readback while this page is open, like PhoneSettings already does.
    const timer = window.setInterval(() => { if (!document.hidden) refreshDevice(); }, 1000);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("pageshow", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [native]);

  const requestMicCam = async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      toast(ar ? "الميكروفون غير مدعوم على هذا الجهاز" : "Microphone not supported on this device");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      try { localStorage.setItem("ceyo.perm.mic", "granted"); } catch { /* ignore */ }
      setMicGranted(true);
      refreshDevice();
      toast.success(ar ? "تم تفعيل الميكروفون" : "Microphone enabled");
    } catch {
      toast(ar ? "لم يتم منح صلاحية الميكروفون" : "Microphone permission denied");
    }
  };

  const notifOn = native ? nativeSt?.notifications === true : notifState === "granted";

  // Direction 2 (cards): each permission is one wide card — name, plain
  // description, then a footer with the live status word and the toggle
  // (or an Open pill for exact alarms). Same handlers and readback as
  // before, so approval still shows immediately.
  const card = (
    title: string,
    sub: string,
    on: boolean,
    onClick: () => void,
    opts?: { open?: boolean; disabled?: boolean; status?: string },
  ) => (
    <button
      type="button"
      className="ceyo-perm-card"
      aria-pressed={on}
      disabled={opts?.disabled}
      onClick={onClick}
    >
      <span className="ceyo-perm-card-name">{title}</span>
      {sub && <span className="ceyo-perm-card-desc">{sub}</span>}
      <span className="ceyo-perm-card-foot">
        <span className="ceyo-perm-card-status" data-on={on}>
          {opts?.status ?? (on ? (ar ? "مفعّلة" : "On") : opts?.open ? (ar ? "فتح" : "Open") : (ar ? "مقفولة" : "Off"))}
        </span>
        {opts?.open
          ? <span className="ceyo-perm-open" data-on={on}>{on ? (ar ? "مفعّلة" : "On") : (ar ? "فتح" : "Open")}</span>
          : <Toggle on={on} />}
      </span>
    </button>
  );

  return (
    <div dir={ar ? "rtl" : "ltr"}>
      {promptKind && (
        <PermissionPromptSheet
          kind={promptKind}
          ar={ar}
          onDone={(allowed) => {
            const kind = promptKind;
            setPromptKind(null);
            // Show the approved state immediately, then confirm by readback.
            if (allowed && kind === "notifications") setNotifState("granted");
            if (allowed && kind === "location") setLocGranted(true);
            if (allowed && kind === "contacts") setContactsGranted(true);
            refreshDevice();
            window.setTimeout(refreshDevice, 600);
          }}
        />
      )}
      <Shell
        title={ar ? "صلاحيات الذكاء الاصطناعي" : "AI Permissions"}
        back={() => backToPrevious(() => nav("/settings", { replace: true }))}
        className="ceyo-permissions-screen"
      >
        <p className="ceyo-perm-group">{ar ? "الأساسيات" : "Essentials"}</p>
        <div className="ceyo-perm-cards">
          {native
            ? card(ar ? "الإشعارات" : "Notifications", ar ? "التذكيرات، الردود، والمهام المكتملة" : "Reminders, replies, completed tasks", notifOn, () => phoneOpenSettings("notifications"), { disabled: !nativeSt, status: nativeSt ? undefined : (ar ? "غير متاحة" : "Unavailable") })
            : card(ar ? "الإشعارات" : "Notifications", ar ? "التذكيرات، الردود، والمهام المكتملة" : "Reminders, replies, completed tasks", notifOn, () => setPromptKind("notifications"))}
          {kinds.includes("contacts") && card(ar ? "جهات الاتصال" : "Contacts", ar ? "إرسال رسائل والاتصال بجهات اتصالك" : "Message and call your contacts", native ? nativeSt?.contacts === true : contactsGranted, () => native ? phoneOpenSettings("contacts") : setPromptKind("contacts"))}
          {kinds.includes("location") && card(ar ? "الموقع الجغرافي" : "Location", ar ? "تذكيرات حسب المكان والطقس والأماكن القريبة" : "Location reminders, weather & nearby places", native ? nativeSt?.location === true : locGranted, () => native ? phoneOpenSettings("location") : setPromptKind("location"))}
          {kinds.includes("microphone") && card(ar ? "الميكروفون والمكالمات" : "Microphone & Calls", ar ? "المكالمات الصوتية والرسائل الصوتية" : "Voice calls and voice messages", (native && nativeSt?.microphone === true) || micGranted, () => void requestMicCam())}
          {kinds.includes("alarms") && card(ar ? "المنبهات الدقيقة" : "Exact Alarms", ar ? "ضبط منبهات ومواعيد حقيقية على الهاتف" : "Schedule real alarms on your phone", false, () => phoneOpenSettings("alarms"), { open: true, disabled: !nativeSt, status: nativeSt ? undefined : (ar ? "غير متاحة" : "Unavailable") })}
          {kinds.includes("overlay") && card(ar ? "المساعد العائم" : "Floating assistant", "", nativeSt?.overlay === true, () => phoneOpenSettings("overlay"))}
          {kinds.includes("full_screen_calls") && card(ar ? "المكالمات بملء الشاشة" : "Full-screen calls", "", nativeSt?.full_screen_calls === true, () => phoneOpenSettings("full_screen_calls"))}
        </div>
        <p className="ceyo-note">{ar ? "كل صلاحية اختيارية تمامًا، وتقدر تشغلها أو توقفها في أي وقت." : "Every permission is optional — enable or revoke any of them anytime."}</p>
      </Shell>
    </div>
  );
}

const MEMORY_PROMPT = `Export all of my stored memories and any context you've learned about me from past conversations. Preserve my words verbatim where possible, especially for instructions and preferences.\n\nCategories (output in this order):\n1. Instructions: Rules I've explicitly asked you to follow.\n2. Preferences: How I like answers formatted and delivered.\n3. Projects: Ongoing work, goals and important context.\n4. People: Names and relationships that matter to me.\n\nOutput only the memory list.`;

function Memory({ nav }: { nav: Nav }) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [memories, setMemories] = useState<{ id: string; content: string }[]>([]);
  const [error, setError] = useState("");
  const refresh = async () => {
    const { data, error } = await supabase.from("agent_memories").select("id,content").order("created_at", { ascending: false });
    setError(error?.message || ""); setMemories(data || []);
  };
  useEffect(() => { void refresh(); }, []);
  const copyPrompt = async () => {
    try { await navigator.clipboard.writeText(MEMORY_PROMPT); toast.success("Prompt copied"); } catch { toast.error("Could not copy the prompt"); }
  };
  const add = async () => {
    if (!text.trim()) return;
    setSaving(true);
    try {
      const { data } = await supabase.auth.getUser();
      if (!data.user) throw new Error("Sign in first");
      const { error } = await supabase.from("agent_memories").insert({ user_id: data.user.id, content: text.trim().slice(0, 5000) });
      if (error) throw error;
      setText("");
      toast.success("Memory added");
      await refresh();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not add memory"); } finally { setSaving(false); }
  };
  return (
    <Shell title="Import Memory" back={() => backToPrevious(() => nav("/settings", { replace: true }))} className="ceyo-memory-screen ceyo-memory-space">
      <section className="ceyo-memory-transfer">
        <div className="ceyo-memory-heading"><span className="ceyo-row-icon"><Copy size={22} /></span><div><h2>Bring your memories</h2><p>Copy the prompt to your other assistant.</p></div><Button variant="ghost" size="icon" aria-label="Copy memory export prompt" onClick={() => void copyPrompt()}><Copy size={20} /></Button></div>
        <details className="ceyo-memory-export"><summary>Export prompt<ChevronDown size={18} /></summary><p>{MEMORY_PROMPT}</p></details>
      </section>
      <section className="ceyo-memory-step"><div className="ceyo-memory-editor-title"><h2>Your memories</h2><span>{text.length.toLocaleString()}/5,000</span></div><textarea className="ceyo-input ceyo-textarea" aria-label="Memory details" maxLength={5000} placeholder="Paste the exported memories here…" value={text} onChange={(event) => setText(event.target.value)} /></section>
      <Button variant="secondary" type="button" className="st-btn st-btn-wide" disabled={!text.trim() || saving} onClick={() => void add()}><Plus size={18} />{saving ? "Adding…" : "Import memories"}</Button>
      {error && <p role="alert" className="st-hint">{error}</p>}
      <Group title={`Saved memories${memories.length ? ` · ${memories.length}` : ""}`}>
        <div className="st-memory-list">
          {memories.length ? memories.map((memory) => <Row key={memory.id} label={memory.content} onClick={async () => {
            if (!(await askConfirm({ title: "Delete this memory?", body: "Your agents will forget it.", confirm: "Delete", danger: true }))) return;
            const { error } = await supabase.from("agent_memories").delete().eq("id", memory.id);
            if (error) toast.error(error.message); else await refresh();
          }} right={<Trash2 size={16} className="ceyo-row-chev" />} />) : <p className="st-empty">No saved memories yet.</p>}
        </div>
      </Group>
    </Shell>
  );
}

type SurfaceMode = "black" | "bot";
function applySurface(mode: SurfaceMode) {
  document.documentElement.dataset.ceyoSurface = mode;
  saveSetting("ceyo_surface", mode);
}

const ACCENTS: [string, string, string][] = [["mono", "Classic", "#8e8e93"], ["pink", "Healthy pink", "#ec4899"], ["emerald", "Emerald", "#00a884"], ["violet", "Cyber violet", "#8b5cf6"], ["ember", "Ember sunset", "#f97316"]];
function applyAccent(value: string) {
  if (value === "mono") delete document.documentElement.dataset.accent; else document.documentElement.dataset.accent = value;
  try { localStorage.setItem("megsy_accent", value); } catch { /* storage blocked */ }
}

function Appearance({ nav }: { nav: Nav }) {
  const [accent, setAccent] = useState(() => {
    try { const saved = localStorage.getItem("megsy_accent"); return ACCENTS.some(([value]) => value === saved) ? saved! : "mono"; } catch { return "mono"; }
  });
  const [mode, setMode] = useState<ThemeMode>(() => getStoredTheme());
  const [surface, setSurface] = useState<SurfaceMode>(() => readSetting("ceyo_surface") === "bot" ? "bot" : "black");
  useEffect(() => { applyAccent(accent); applySurface(surface); }, []);
  const options: [ThemeMode, string, ReactNode][] = [["system", "Follow System", <Contrast size={28} />], ["light", "Light", <Sun size={28} />], ["dark", "Dark", <Moon size={28} />]];
  const chooseSurface = (value: SurfaceMode) => { setSurface(value); applySurface(value); };
  return (
    <Shell title="Appearance" back={() => backToPrevious(() => nav("/settings", { replace: true }))}>
      <h2 className="st-section">Theme</h2>
      <div className="ceyo-theme-grid" style={{ marginBottom: 28 }}>{options.map(([value, label, icon]) => <button type="button" key={value} data-active={mode === value} onClick={() => { setTheme(value); setMode(value); }}><span>{icon}</span><strong>{label}</strong></button>)}</div>
      <h2 className="st-section">Chat background</h2>
      <div className="ceyo-surface-grid">
        <button type="button" data-active={surface === "black"} onClick={() => chooseSurface("black")}><span><i className="ceyo-black-dot" /></span><strong>Black</strong></button>
        <button type="button" data-active={surface === "bot"} onClick={() => chooseSurface("bot")}><span><i className="ceyo-bot-color-dot" /></span><strong>Bot color</strong></button>
      </div>
      <h2 className="st-section" style={{ marginTop: 28 }}>Accent color</h2>
      <div className="ceyo-accent-grid">{ACCENTS.map(([value, label, color]) => <button type="button" key={value} data-active={accent === value} aria-label={label} onClick={() => { setAccent(value); applyAccent(value); }}><i style={{ background: color }} /><strong>{label}</strong></button>)}</div>
    </Shell>
  );
}

const LANGUAGES: [string, string][] = [
  ["system", "System"], ...APP_LANGUAGES.map(([code, name]): [string, string] => [code, name]),
];

function Language({ nav }: { nav: Nav }) {
  const [selected, setSelected] = useState(() => readSetting("ceyo_language") || "system");
  const choose = (code: string) => {
    if (!saveSetting("ceyo_language", code)) { toast.error("Could not save this preference on your device."); return; }
    setSelected(code);
    window.dispatchEvent(new CustomEvent("ceyo:language", { detail: code }));
    const lang = code === "system" ? detectLang() : normalizeAppLanguage(code);
    if (lang) void setUserLang(lang, { keepSystem: true });
    toast.success("Language saved");
  };
  return (
    <Shell title="Language" back={() => backToPrevious(() => nav("/settings", { replace: true }))}>
      <Group>{LANGUAGES.map(([code, label]) => <Row key={code} label={label} onClick={() => choose(code)} right={selected === code ? <Check size={18} /> : <span />} />)}</Group>
      <p className="ceyo-note">Your language choice is saved on this device.</p>
    </Shell>
  );
}

/** Time Zone picker. Empty choice = automatic (device time zone). Saved on this device and sent with every chat request, so routines and reminder times use it. */
// The 418-zone list never changes during a session; building it on every
// render (including every search keystroke) was wasted work.
let cachedZones: string[] | null = null;
function timeZones(): string[] {
  if (cachedZones) return cachedZones;
  let all: string[] = [];
  try {
    const v = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone");
    all = Array.isArray(v) && v.length ? v : [];
  } catch { all = []; }
  cachedZones = all.length ? all : ["Africa/Cairo", "Europe/London", "Europe/Paris", "Europe/Berlin", "America/New_York", "America/Los_Angeles", "Asia/Dubai", "Asia/Riyadh", "Asia/Tokyo", "Australia/Sydney", "UTC"];
  return cachedZones;
}

function Timezone({ nav }: { nav: Nav }) {
  const [selected, setSelected] = useState(() => readSetting("ceyo_timezone") || "");
  const [filter, setFilter] = useState("");
  const deviceTz = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "";
  const zones = timeZones();
  const q = filter.trim().toLowerCase();
  const shown = q ? zones.filter((z) => z.toLowerCase().includes(q)) : zones;
  const choose = (zone: string) => {
    if (!saveSetting("ceyo_timezone", zone)) { toast.error("Could not save this preference on your device."); return; }
    setSelected(zone);
    toast.success(zone ? "Time zone saved" : "Time zone set to automatic");
  };
  return (
    <Shell title="Time zone" className="ceyo-timezone-screen" back={() => backToPrevious(() => nav("/settings", { replace: true }))}>
      <div className="ceyo-bottom-search"><Search size={20} /><input aria-label="Search time zones" placeholder="Search time zones" value={filter} onChange={(event) => setFilter(event.target.value)} /></div>
      <Group>
        <Row label="Automatic" sub={deviceTz ? `Follows this device (${deviceTz})` : "Follows this device"} onClick={() => choose("")} right={selected === "" ? <Check size={18} /> : <span />} />
        {shown.map((zone) => <Row key={zone} label={zone} onClick={() => choose(zone)} right={selected === zone ? <Check size={18} /> : <span />} />)}
      </Group>
      <p className="ceyo-note">Your time zone choice is saved on this device. Routines and reminder times use it.</p>
    </Shell>
  );
}

const PLAY_BILLING = "https://play.google.com/store/account/subscriptions";

/** Google Play owns its card, receipts and cancellation; web subscriptions
 * cancel here: renewal/auto-charge stops, the paid period runs to its end. */
function Subscription({ nav }: { nav: Nav }) {
  const usage = useUsage();
  const { plan, data } = usage;
  const ar = useUserLang().startsWith("ar");
  const [sub, setSub] = useState<{ provider: string | null; currentPeriodEnd: string | null }>({ provider: null, currentPeriodEnd: null });
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelState, setCancelState] = useState<string | null>(null);
  useEffect(() => { void Promise.resolve(supabase.from("subscriptions").select("provider,current_period_end").gt("current_period_end", new Date().toISOString()).order("current_period_end", { ascending: false }).limit(1).maybeSingle().then(({ data }) => setSub({ provider: data?.provider || null, currentPeriodEnd: data?.current_period_end || null }))).catch(() => {}); }, []);
  // A recorded cancel-at-period-end must survive reload (it used to live
  // only in component state, so the page offered Cancel again). The
  // column ships in docs/sql/20261222-attribution-and-cancel.sql; until
  // applied this read errors and is ignored.
  useEffect(() => {
    // Until docs/sql/20261223-referral-free-plus.sql (cancel columns) is
    // applied live this select 400s (42703) on every visit; remember the
    // missing column for the tab session instead of repeating the error.
    try { if (sessionStorage.getItem("ceyo.cancelColumnMissing") === "1") return; } catch { /* storage unavailable */ }
    void (async () => {
      const { data, error } = await (supabase as any).from("subscriptions").select("cancel_at_period_end").gt("current_period_end", new Date().toISOString()).order("current_period_end", { ascending: false }).limit(1).maybeSingle();
      if (error) { try { sessionStorage.setItem("ceyo.cancelColumnMissing", "1"); } catch { /* ignore */ } return; }
      if (data?.cancel_at_period_end === true) setCancelState("cancelled_at_period_end");
    })().catch(() => {});
  }, []);
  const play = sub.provider === "google_play";
  const openBilling = () => window.open(PLAY_BILLING, "_blank", "noopener");
  const periodEnd = sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd).toLocaleDateString(ar ? "ar" : undefined) : null;
  const cancelGuardRef = useRef(false);
  const cancelSubscription = async () => {
    // Guard before the confirm dialog: a double tap otherwise opens a
    // second dialog (orphaning the first promise) and can double-submit.
    if (cancelGuardRef.current) return;
    cancelGuardRef.current = true;
    try {
    const ok = await askConfirm({
      title: ar ? "إلغاء الاشتراك؟" : "Cancel your subscription?",
      body: ar
        ? `مش هيتجدد الاشتراك ولا هيتخصم منك تاني. باقتك الحالية هتفضل شغالة لحد نهاية الفترة المدفوعة${periodEnd ? ` (${periodEnd})` : ""}، وبعدها ترجع للباقة المجانية. الإلغاء مش بيرد فلوس الفترة الحالية.`
        : `Your subscription will not renew and you will not be charged again. Your current plan stays active until the end of the paid period${periodEnd ? ` (${periodEnd})` : ""}, then returns to the free plan. Cancelling does not refund the current period.`,
      confirm: ar ? "إلغاء الاشتراك" : "Cancel subscription",
      cancel: ar ? "خلي الاشتراك" : "Keep subscription",
      danger: true,
    });
    if (!ok) return;
    setCancelBusy(true);
    try {
      const { data: session } = await supabase.auth.getSession();
      const res = await fetch("/api/billing", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.session?.access_token || ""}` }, body: JSON.stringify({ action: "cancel_subscription" }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not cancel");
      setCancelState(typeof json.state === "string" ? json.state : null);
      if (json.state === "cancelled_at_period_end") toast.success(ar ? "اتلغى الاشتراك — باقتك شغالة لحد نهاية الفترة" : "Subscription cancelled — your plan stays active until the period ends");
      else if (json.state === "auto_charge_cancelled_unrecorded") toast.success(ar ? "وقفنا الخصم التلقائي" : "Automatic charge switched off");
      else if (json.state === "no_active_subscription") toast(ar ? "مفيش اشتراك نشط للإلغاء" : "No active subscription to cancel");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not cancel. Please try again.");
    } finally { setCancelBusy(false); }
    } finally { cancelGuardRef.current = false; }
  };
  const cancelled = cancelState === "cancelled_at_period_end" || cancelState === "auto_charge_cancelled_unrecorded";
  return (
    <Shell title="Manage subscription" back={() => backToPrevious(() => nav("/settings", { replace: true }))} className="ceyo-subscription-settings">
      <section className="ceyo-subscription-overview">
        <span className="ceyo-subscription-label">Current plan</span>
        {usage.isPending ? <p role="status">Loading your plan…</p> : usage.isError ? <p role="alert">Could not load your current plan.</p> : <><h2>{plan === "free" ? "Free" : `Ceyo ${plan.charAt(0).toUpperCase() + plan.slice(1)}`}</h2><span className="ceyo-subscription-status">{data?.isPaid ? (cancelled ? (ar ? `ملغي — شغال لحد ${periodEnd ?? "نهاية الفترة"}` : `Cancelled — active until ${periodEnd ?? "period end"}`) : "Active subscription") : "Free plan"}{data?.isPaid && periodEnd && !cancelled ? ` · ${ar ? "الفترة الحالية بتخلص" : "current period ends"} ${periodEnd}` : ""}</span></>}
        <Button variant="secondary" className="ceyo-subscription-primary" onClick={() => nav("/settings/plans")}>{data?.isPaid ? "Manage plan" : "View plans"}<ChevronRight size={18} /></Button>
      </section>
      {play ? <Group title="Billing"><Row label="Manage in Google Play" sub="Payments and receipts" onClick={openBilling} right={<Ext />} /><Row label="Cancel subscription" sub="Open Google Play" onClick={openBilling} right={<Ext />} /></Group>
        : data?.isPaid ? <Group title="Billing">
            {cancelled
              ? <Row label={ar ? "الاشتراك ملغي" : "Subscription cancelled"} sub={periodEnd ? (ar ? `باقتك شغالة لحد ${periodEnd} ومش هيتجدد` : `Your plan stays active until ${periodEnd} and will not renew`) : (ar ? "مش هيتجدد الاشتراك" : "It will not renew")} right={<span />} />
              : <Row label={cancelBusy ? (ar ? "بنلغي…" : "Cancelling…") : (ar ? "إلغاء الاشتراك" : "Cancel subscription")} sub={ar ? "يوقف التجديد، والباقة تكمل لنهاية الفترة" : "Stops renewal; plan runs to the period end"} onClick={cancelBusy ? undefined : () => void cancelSubscription()} right={<ChevronRight size={18} />} />}
            {cancelState === "not_recorded" && <p className="ceyo-note" role="alert">{ar ? "معرفناش نسجل الإلغاء تلقائيًا دلوقتي. ابعتلنا على " : "We could not record the cancellation automatically just now. Email "}<a href="mailto:hello@ceyo.si?subject=Cancel%20my%20Ceyo%20subscription">hello@ceyo.si</a>{ar ? " وهنلغيه يدويًا — متدفعش تاني." : " and we will cancel it manually — do not pay again."}</p>}
          </Group>
        : null}
    </Shell>
  );
}

function ReportContentInfo({ nav }: { nav: Nav }) {
  const lang = useUserLang();
  return (
    <Shell title={t("reportContent", lang)} back={() => backToPrevious(() => nav("/settings", { replace: true }))}>
      <div className="ceyo-fb" dir={lang.startsWith("ar") ? "rtl" : "ltr"} data-no-translate>
        <p>{t("reportNotice", lang)}</p>
        <p>{t("reportHelp", lang)}</p>
        <p>{t("reportContact", lang).replace("hello@ceyo.si", "")}<a href="mailto:hello@ceyo.si">hello@ceyo.si</a></p>
        <p><a href="/terms">Terms</a> · <a href="/privacy">Privacy</a></p>
      </div>
    </Shell>
  );
}

function Feedback({ nav }: { nav: Nav }) {
  const live = useWorkspaceStore() as { agents?: { name?: string }[] };
  const [text, setText] = useState("");
  const [bot, setBot] = useState("None");
  const [pick, setPick] = useState(false);
  const names = ["None", ...new Set((live.agents || []).map((a) => a.name).filter(Boolean) as string[])];

  // Opening settings straight from a cold start leaves the bot list empty.
  useEffect(() => {
    if (!(live.agents || []).length) void loadWorkspace();
  }, [live.agents]);

  const send = () => {
    const body = encodeURIComponent(`${text.trim()}\n\nBot: ${bot}`);
    window.location.href = `mailto:hello@ceyo.si?subject=Ceyo%20feedback&body=${body}`;
    toast("Send the draft in your email app to submit feedback.");
  };

  return (
    <Shell title="Send Feedback" back={() => backToPrevious(() => nav("/settings", { replace: true }))}>
      <div className="ceyo-fb">
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="What happened? What did you expect?" />
        <p>We value all feedback, whether it&apos;s a bug, an idea, or a question.</p>
        <span className="ceyo-fb-label">Was your issue with a specific Bot?</span>
        <button type="button" className="ceyo-fb-pick" aria-expanded={pick} onClick={() => setPick((v) => !v)}>
          <span>Bot</span>
          <span>{bot} <ChevronsUpDown size={16} /></span>
        </button>
        {pick && (
          <div className="ceyo-fb-list">
            {names.map((n) => (
              <button key={n} type="button" onClick={() => { setBot(n); setPick(false); }}>{n}</button>
            ))}
          </div>
        )}
      </div>
      <div className="ceyo-fb-foot">
        <button type="button" className="ceyo-fb-send" disabled={!text.trim()} onClick={send}>Send Feedback</button>
      </div>
    </Shell>
  );
}

type ReferralSummary = { code: string; percent: number; signups: number; paid: number; earnings: { currency: string; total: number; share: number }[] };

function Referrals({ nav }: { nav: Nav }) {
  const ar = useUserLang().startsWith("ar");
  const q = useQuery({
    queryKey: ["my-referral-summary", getAuthState().userId],
    // No retry: a missing RPC (PGRST202) will not appear on a second
    // attempt; the error state below is the graceful fallback.
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_referral_summary");
      if (error) throw error;
      const d = data as ReferralSummary | null;
      if (!d || typeof d.code !== "string" || !Array.isArray(d.earnings)) throw new Error("Malformed referral summary");
      return d;
    },
  });
  const link = q.data ? `${window.location.origin}/auth?mode=signup&ref=${q.data.code}` : "";
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); toast.success(ar ? "تم نسخ الرابط" : "Link copied"); }
    catch { toast.error(ar ? "تعذّر النسخ" : "Could not copy"); }
  };
  const share = async () => {
    const text = ar ? "جرّب Ceyo من الرابط ده" : "Try Ceyo with my link";
    if (navigator.share) { try { await navigator.share({ title: "Ceyo", text, url: link }); } catch { /* dismissed */ } }
    else void copy();
  };
  const pct = q.data?.percent ?? 50;
  const numberFormat = new Intl.NumberFormat(ar ? "ar-EG" : "en-US", { maximumFractionDigits: 2 });
  useEffect(() => { loadPaywallFont(); }, []);
  return (
    <div className="agent-hub ceyo-page subscription-page ceyo-paywall" data-tier="pro" dir={ar ? "rtl" : "ltr"}>
      <div className="paywall-scroll">
        <header className="paywall-top">
          <button type="button" className="paywall-close paywall-back" aria-label={ar ? "رجوع" : "Back"} onClick={() => backToPrevious(() => nav("/settings", { replace: true }))}><PhCaretLeft weight="bold" /></button>
        </header>
        <h1 className="paywall-mark" aria-label={ar ? `اكسب ${pct}٪ من الإحالة` : `Earn ${pct}% with referrals`} dir="ltr">
          <span className="paywall-row paywall-row-brand" aria-hidden>{"EARN".split("").map((c, i) => <i key={i}>{c}</i>)}</span>
          <span className="paywall-row paywall-row-tier" aria-hidden>{`${pct}%`.split("").map((c, i) => <i key={i} style={{ animationDelay: `${i * 40}ms` }}>{c}</i>)}</span>
        </h1>
        <p className="paywall-tagline">{ar ? `شارك رابطك واكسب ${pct}٪ من اشتراكات أصحابك` : `Share your link and earn ${pct}% of your friends' subscriptions`}</p>
        <section className="paywall-card" aria-label={ar ? "اربح" : "Earn"}>
          {q.isPending ? <p className="pw-card-text" role="status">{ar ? "بنحمّل بياناتك…" : "Loading…"}</p>
            : q.isError ? <><p className="pw-card-text" role="alert">{ar ? "تعذّر تحميل الإحالة" : "Could not load referrals"}</p><button type="button" className="paywall-cta" onClick={() => void q.refetch()}><span>{ar ? "حاول تاني" : "Try again"}</span></button></>
            : <>
              <div>
                <p className="pw-caption">{ar ? "أرباحك" : "Your earnings"}</p>
                <div className="pw-earnings">{q.data.earnings.length ? q.data.earnings.map((earning) => <p className="paywall-price" key={earning.currency}><strong>{numberFormat.format(earning.share)}</strong><span>&nbsp;{earning.currency}</span></p>) : <p className="paywall-price"><strong>0</strong></p>}</div>
              </div>
              <div className="pw-stats"><div><strong>{numberFormat.format(q.data.signups)}</strong><span>{ar ? "تسجيلات" : "Sign-ups"}</span></div><div><strong>{numberFormat.format(q.data.paid)}</strong><span>{ar ? "اشتراكات مدفوعة" : "Paid subscriptions"}</span></div></div>
              <div className="pw-link-row" aria-label={ar ? "رابط الإحالة" : "Referral link"}><span dir="ltr" title={link}>ceyo · {q.data.code}</span><button type="button" className="pw-icon-btn" aria-label={ar ? "نسخ الرابط" : "Copy link"} title={ar ? "نسخ الرابط" : "Copy link"} onClick={() => void copy()}><Copy size={18} /></button></div>
              <button type="button" className="paywall-cta" onClick={() => void share()}><span className="pw-cta-row"><Share2 size={18} aria-hidden />{ar ? "مشاركة الرابط" : "Share link"}</span></button>
            </>}
        </section>
        <footer className="paywall-foot">
          {q.data && <button type="button" className="paywall-link" onClick={() => window.open("https://t.me/Ceyois", "_blank", "noopener")}>{ar ? "طلب صرف الأرباح" : "Request payout"}</button>}
        </footer>
      </div>
    </div>
  );
}

type FreeProgress = { code: string; signups: number; per_month: number; earned_months: number; claimed_months: number; claimable_months: number };

function FreeSubscription({ nav }: { nav: Nav }) {
  const ar = useUserLang().startsWith("ar");
  const q = useQuery({
    queryKey: ["free-referral-progress", getAuthState().userId],
    retry: false,
    queryFn: async (): Promise<FreeProgress> => {
      const { data, error } = await supabase.rpc("my_free_referral_progress");
      if (!error) {
        const d = data as FreeProgress | null;
        // Validate shape: a null/malformed payload must land in the
        // error state, not crash the success branch below.
        if (!d || typeof d.code !== "string" || typeof d.signups !== "number" || typeof d.claimable_months !== "number") throw new Error("Malformed referral progress");
        return { ...d, per_month: d.per_month > 0 ? d.per_month : 5, claimed_months: d.claimed_months ?? 0, earned_months: d.earned_months ?? 0 };
      }
      // RPC ships in docs/sql/20261223-referral-free-plus.sql; until it is
      // applied live PostgREST 404s (PGRST202) and the page died with
      // "Could not load your progress". Fall back to the referral summary
      // that already exists live: ladder + share link work, claiming
      // stays unavailable (claimable 0) until the SQL lands.
      const { data: summary, error: summaryError } = await supabase.rpc("my_referral_summary");
      const s = summary as { code: string; signups: number } | null;
      if (summaryError || !s || typeof s.code !== "string") throw error;
      return { code: s.code, signups: s.signups ?? 0, per_month: 5, earned_months: Math.floor((s.signups ?? 0) / 5), claimed_months: 0, claimable_months: 0 };
    },
  });
  const link = q.data ? `${window.location.origin}/auth?mode=signup&ref=${q.data.code}` : "";
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); toast.success(ar ? "تم نسخ الرابط" : "Link copied"); }
    catch { toast.error(ar ? "تعذّر النسخ" : "Could not copy"); }
  };
  const share = async () => {
    const text = ar ? "جرّب Ceyo من الرابط ده" : "Try Ceyo with my link";
    if (navigator.share) { try { await navigator.share({ title: "Ceyo", text, url: link }); } catch { /* dismissed */ } }
    else void copy();
  };
  const [claiming, setClaiming] = useState(false);
  // Synchronous twin: state alone lets a same-tick double tap claim twice.
  const claimGuardRef = useRef(false);
  const claim = async () => {
    if (claimGuardRef.current) return;
    claimGuardRef.current = true;
    setClaiming(true);
    try {
      const { data, error } = await supabase.rpc("claim_free_referral_month");
      if (error) { toast.error(ar ? "تعذّر التفعيل، حاول تاني" : "Could not claim, try again"); return; }
      if ((data as { ok?: boolean })?.ok) toast.success(ar ? "اتفعّل شهر Plus مجانًا" : "Free Plus month activated");
      else toast.error(ar ? "الشهر المجاني مش جاهز لسه — كمّل الإحالات وحاول تاني" : "Your free month is not ready yet — finish the referrals and try again");
      void q.refetch();
    } catch { toast.error(ar ? "تعذّر التفعيل، حاول تاني" : "Could not claim, try again"); }
    finally { claimGuardRef.current = false; setClaiming(false); }
  };
  const per = q.data?.per_month ?? 5;
  const inStep = q.data ? q.data.signups % per : 0;
  const remaining = per - inStep;
  useEffect(() => { loadPaywallFont(); }, []);
  return (
    <div className="agent-hub ceyo-page subscription-page ceyo-paywall" data-tier="plus" dir={ar ? "rtl" : "ltr"}>
      <div className="paywall-scroll">
        <header className="paywall-top">
          <button type="button" className="paywall-close paywall-back" aria-label={ar ? "رجوع" : "Back"} onClick={() => backToPrevious(() => nav("/settings", { replace: true }))}><PhCaretLeft weight="bold" /></button>
        </header>
        <h1 className="paywall-mark" aria-label={ar ? "احصل على اشتراك مجاني" : "Get a free subscription"} dir="ltr">
          <span className="paywall-row paywall-row-brand" aria-hidden>{"FREE".split("").map((c, i) => <i key={i}>{c}</i>)}</span>
          <span className="paywall-row paywall-row-tier" aria-hidden>{"PLUS".split("").map((c, i) => <i key={i} style={{ animationDelay: `${i * 40}ms` }}>{c}</i>)}</span>
        </h1>
        <p className="paywall-tagline">{ar ? "كل 5 أصحاب يسجلوا من رابطك ويكملوا التسجيل = شهر Plus مجانًا" : "Every 5 friends who sign up with your link and finish onboarding = a free Plus month"}</p>
        <section className="paywall-card" aria-label={ar ? "احصل على اشتراك مجاني" : "Get a free subscription"}>
          {q.isPending ? <p className="pw-card-text" role="status">{ar ? "بنحمّل بياناتك…" : "Loading…"}</p>
            : q.isError ? <><p className="pw-card-text" role="alert">{ar ? "تعذّر تحميل تقدمك" : "Could not load your progress"}</p><button type="button" className="paywall-cta" onClick={() => void q.refetch()}><span>{ar ? "حاول تاني" : "Try again"}</span></button></>
            : <>
              <div className="pw-stats"><div><strong>{inStep}/{per}</strong><span>{ar ? "في السلم الحالي" : "In this ladder"}</span></div><div><strong>{q.data.claimed_months}</strong><span>{ar ? "شهور مجانية أخدتها" : "Free months claimed"}</span></div></div>
              <div aria-hidden style={{ display: "flex", gap: 8, justifyContent: "center", margin: "14px 0" }}>
                {Array.from({ length: per }, (_, i) => (
                  <span key={i} style={{ width: 34, height: 34, borderRadius: "50%", display: "grid", placeItems: "center", fontWeight: 700, background: i < inStep ? "var(--brand-action, #ff5a1f)" : "transparent", color: i < inStep ? "#fff" : "inherit", border: "2px solid var(--brand-action, #ff5a1f)", transform: `translateY(${i * -4}px)` }}>{i + 1}</span>
                ))}
              </div>
              <p className="pw-card-text">{q.data.claimable_months > 0
                ? (ar ? "مبروك! شهرك المجاني جاهز" : "Your free month is ready")
                : (ar ? `فاضل ${remaining} ${remaining === 1 ? "صاحب" : "أصحاب"} على شهرك المجاني` : `${remaining} more ${remaining === 1 ? "friend" : "friends"} to your free month`)}</p>
              <div className="pw-link-row" aria-label={ar ? "رابط المشاركة" : "Share link"}><span dir="ltr" title={link}>ceyo · {q.data.code}</span><button type="button" className="pw-icon-btn" aria-label={ar ? "نسخ الرابط" : "Copy link"} title={ar ? "نسخ الرابط" : "Copy link"} onClick={() => void copy()}><Copy size={18} /></button></div>
              {q.data.claimable_months > 0
                ? <button type="button" className="paywall-cta" disabled={claiming} onClick={() => void claim()}><span>{ar ? "فعّل الشهر المجاني" : "Claim free month"}</span></button>
                : <button type="button" className="paywall-cta" onClick={() => void share()}><span className="pw-cta-row"><Share2 size={18} aria-hidden />{ar ? "شارك الرابط" : "Share link"}</span></button>}
            </>}
        </section>
      </div>
    </div>
  );
}

export default function CeyoSettings() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const nav: Nav = useCallback((to, opts) => navigate(to, opts), [navigate]);
  const [, , section] = pathname.split("/");
  switch (section) {
    case "account":
    case "security": return <Account nav={nav} />;
    case "usage": return <Usage nav={nav} />;
    case "storage": return <Storage nav={nav} />;
    case "plans": return <Plans nav={nav} />;
    case "subscription": return <Subscription nav={nav} />;
    case "feedback": return <Feedback nav={nav} />;
    case "report-content": return <ReportContentInfo nav={nav} />;
    case "referrals": return <Referrals nav={nav} />;
    case "free-subscription": return <FreeSubscription nav={nav} />;
    case "vault": return <Vault_ nav={nav} />;

    case "devices": return <Devices nav={nav} />;
    case "computer": return <Computer nav={nav} />;
    case "phone": return <Phone nav={nav} />;
    case "android": return <PhoneSettings nav={nav} />;
    case "permissions": return <Permissions nav={nav} />;
    case "memory": return <Memory nav={nav} />;
    case "appearance": return <Appearance nav={nav} />;
    case "language": return <Language nav={nav} />;
    case "timezone": return <Timezone nav={nav} />;
    default: return <Main nav={nav} />;
  }
}
