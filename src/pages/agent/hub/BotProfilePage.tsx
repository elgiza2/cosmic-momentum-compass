/**
 * Phase 6 — bot profile page.
 *
 * Clean sheet: close (top-left) / share identity card (top-right), big
 * avatar with edit pencil, name, derived live status, capsule icon tabs
 * (Activity, Approvals, Browser, Scheduled, Identity). Every list is real
 * data for THIS bot only (botProfileLoader + server approvals projection);
 * empty tabs say so honestly. Share carries name + public description
 * only — never instructions or memory. Arabic/English with RTL/LTR.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity, Bell, Brain, CalendarClock, ChevronLeft, ChevronRight, Copy, Fingerprint,
  Globe, Library, Monitor, Pause, Pencil, Play, Plus, Share2, ShieldCheck,
  Sparkles, Star, Trash2, X,
} from "lucide-react";
import { toast } from "sonner";
import type { AgentInfo } from "@/lib/agentsky/client";
import { useUserLang } from "@/lib/authI18n";
import { ResourceList } from "@/components/agent/ResourceList";
import { BotAvatar } from "./HubParts";
import { MemoryBank, SkillsList } from "./BotBrain";
import {
  PROFILE_TABS, deriveLiveStatus, formatDate, formatWhen, groupActivityByDay,
  isActiveStatus, recurrenceLabel, shareCardText, statusLabel,
  type BotProfileData, type ProfileTab, type ScheduledItem,
} from "./botProfileData";
import { loadBotProfileData, saveMorningRecord, setAutoExtract, testMorningRecord, toggleRoutine } from "./botProfileLoader";
import { MorningRecordCard } from "./MorningRecordCard";
import type { MorningSettings } from "@/lib/ceyo/morningRecord";
import "@/styles/bot-profile.css";

const TAB_ICONS: Record<ProfileTab, typeof Activity> = {
  activity: Activity, approvals: ShieldCheck, browser: Globe,
  scheduled: CalendarClock, identity: Fingerprint,
};
const TAB_LABELS: Record<ProfileTab, [string, string]> = {
  activity: ["Activity", "النشاط"],
  approvals: ["Approvals", "الموافقات"],
  browser: ["Browser tasks", "مهام المتصفح"],
  scheduled: ["Scheduled", "المجدول"],
  identity: ["Identity", "الهوية"],
};

export interface BotProfilePageProps {
  agent: AgentInfo;
  onBack: () => void;
  onEdit: () => void;
  onOpenChat?: () => void;
  onComputer?: () => void;
  onMakePrimary?: () => void;
  onDelete?: () => void;
  /** Injected data (preview/tests). Undefined = load this bot's real data. */
  data?: BotProfileData | null;
  initialTab?: ProfileTab;
  initialSub?: "soul" | "memory" | "library";
  initialShareOpen?: boolean;
  langOverride?: "ar" | "en";
  /** Preview-only brain data; omitted in the product (real loads). */
  brainPreview?: {
    memories: { id: string; content: string; bot_id: string | null; kind: string }[];
    skills: { id: string; name: string; description: string; instructions: string; enabled: boolean }[];
  };
  onToggleRoutine?: (item: ScheduledItem) => Promise<boolean>;
  onSaveMorning?: (settings: MorningSettings) => Promise<boolean>;
  onTestMorning?: () => Promise<string>;
  onSetAutoExtract?: (enabled: boolean) => Promise<boolean>;
}

export function BotProfilePage(props: BotProfilePageProps) {
  const { agent, onBack, onEdit } = props;
  const userLang = useUserLang();
  const ar = props.langOverride ? props.langOverride === "ar" : userLang.startsWith("ar");
  const L = (en: string, a: string) => (ar ? a : en);
  const [tab, setTab] = useState<ProfileTab>(props.initialTab ?? "activity");
  const [sub, setSub] = useState<"soul" | "memory" | "library" | null>(props.initialSub ?? null);
  const [shareOpen, setShareOpen] = useState(props.initialShareOpen ?? false);
  const [loaded, setLoaded] = useState<BotProfileData | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [notify, setNotify] = useState(() => {
    try { return localStorage.getItem(`ceyo_bot_notify:${agent.id}`) !== "0"; } catch { return true; }
  });
  const data = props.data !== undefined ? props.data : loaded;
  const loading = data === null;

  useEffect(() => {
    if (props.data !== undefined) return;
    let active = true;
    setLoaded(null);
    void loadBotProfileData(agent.id, agent.isDefault)
      .then((d) => { if (active) setLoaded(d); })
      .catch(() => { if (active) setLoaded({ activity: [], approvals: [], browser: [], scheduled: [], soulUpdatedAt: null, memoryUpdatedAt: null, memoryCount: 0, autoExtract: null, morning: { settings: null, lastDelivery: null, availability: { calendar: false, email: false } }, sourcesFailed: ["all"] }); });
    return () => { active = false; };
  }, [agent.id, agent.isDefault, props.data, reloadKey]);

  const live = useMemo(
    () => deriveLiveStatus(data ?? { activity: [], approvals: [] }),
    [data],
  );
  const liveLabel = live.status === "working" ? L("Working", "شغال")
    : live.status === "thinking" ? L("Thinking", "بيفكر") : L("Available", "متاح");
  const liveDetail = {
    workingOn: L("Working on a task right now", "شغال على مهمة دلوقتي"),
    waitingYou: L("Waiting for your reply", "مستني ردك"),
    queued: L("A task is queued", "في مهمة في الانتظار"),
    waitingApproval: L("Waiting for your approval", "مستني موافقتك"),
    available: L("Ready when you are", "جاهز وقت ما تحتاجه"),
  }[live.detailKey] ?? "";

  const shareText = shareCardText(agent, ar);
  const copyShare = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      toast.success(L("Copied", "اتنسخ"));
    } catch { toast.error(L("Could not copy", "معرفناش ننسخ")); }
  };
  const shareCard = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: agent.name, text: shareText }); return; }
      catch { /* user cancelled or unsupported: fall through to copy */ }
    }
    await copyShare();
  };

  const onTabKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const dir = (e.key === "ArrowRight") !== ar ? 1 : -1;
    const next = PROFILE_TABS[(PROFILE_TABS.indexOf(tab) + dir + PROFILE_TABS.length) % PROFILE_TABS.length];
    setTab(next);
    document.getElementById(`bp-tab-${next}`)?.focus();
  };

  const chipTone = (status: string) =>
    isActiveStatus(status) ? "active"
      : ["failed", "rejected", "cancelled"].includes(status) ? "bad"
      : ["completed", "done", "approved"].includes(status) ? "ok" : undefined;

  const empty = (title: string, body: string) => (
    <div className="bp-empty"><strong>{title}</strong><p>{body}</p></div>
  );
  const failedNote = data && data.sourcesFailed.length > 0 && (
    <p className="bp-note" role="status">
      {L("Some of this couldn't load just now.", "في حاجات مقدرناش نجيبها دلوقتي.")}
      <button type="button" onClick={() => setReloadKey((k) => k + 1)}>{L("Retry", "حاول تاني")}</button>
    </p>
  );
  const skeletons = <><div className="bp-skeleton" /><div className="bp-skeleton" /></>;

  /* ------------------------------ panels ------------------------------ */

  const activityPanel = loading ? skeletons : !data.activity.length
    ? empty(L("No activity yet", "لسه مفيش نشاط"),
        L("Tasks this bot runs will show up here.", "المهام اللي البوت ده بيشتغل عليها هتظهر هنا."))
    : groupActivityByDay(data.activity).map((group) => (
      <section key={group.key}>
        <h3 className="bp-day">
          {group.key === "today" ? L("Today", "النهارده") : group.key === "yesterday" ? L("Yesterday", "امبارح") : L("Earlier", "قبل كده")}
        </h3>
        <div className="bp-list">
          {group.items.map((item) => (
            <div className="bp-row" key={item.id}>
              <span className="bp-row-icon" data-active={isActiveStatus(item.status)}>
                {item.kind === "team" ? <Sparkles size={18} /> : <Activity size={18} />}
              </span>
              <span className="bp-row-main">
                <span className="bp-row-title" dir="auto">{item.title}</span>
                {item.detail && <span className="bp-row-detail" dir="auto">{item.detail}</span>}
              </span>
              <span className="bp-row-meta">
                <span className="bp-row-time">{formatWhen(item.at, ar)}</span>
                <span className="bp-chip" data-tone={chipTone(item.status)}>{statusLabel(item.status, ar)}</span>
              </span>
            </div>
          ))}
        </div>
      </section>
    ));

  const approvalsPanel = loading ? skeletons : !data.approvals.length
    ? empty(L("No approvals yet", "لسه مفيش موافقات"),
        L("When this bot asks before acting, the request and your decision will show here.",
          "لما البوت ده يطلب إذنك قبل ما يعمل حاجة، الطلب وقرارك هيظهروا هنا."))
    : (
      <div className="bp-list">
        {data.approvals.map((item) => (
          <div className="bp-row" key={item.id}>
            <span className="bp-row-icon" data-active={item.status === "pending"}><ShieldCheck size={18} /></span>
            <span className="bp-row-main">
              <span className="bp-row-title" dir="auto">{item.title}</span>
              {item.detail && <span className="bp-row-detail" dir="ltr">{item.detail}</span>}
            </span>
            <span className="bp-row-meta">
              <span className="bp-row-time">{formatWhen(item.at, ar)}</span>
              <span className="bp-chip" data-tone={chipTone(item.status)}>{statusLabel(item.status, ar)}</span>
            </span>
          </div>
        ))}
      </div>
    );

  const browserPanel = (
    <>
      {loading ? skeletons : !data.browser.length
        ? empty(L("No browser tasks yet", "لسه مفيش مهام متصفح"),
            L("Sites this bot opens for you will show up here.", "المواقع اللي البوت ده بيفتحها عشانك هتظهر هنا."))
        : (
          <div className="bp-list">
            {data.browser.map((item) => (
              <div className="bp-row" key={item.id}>
                <span className="bp-row-icon" data-active={item.status === "running"}><Globe size={18} /></span>
                <span className="bp-row-main">
                  <span className="bp-row-title" dir="auto">
                    {item.title || L("Browser is open now", "متصفح البوت مفتوح دلوقتي")}
                  </span>
                  {item.host && item.host !== item.title && <span className="bp-row-detail" dir="ltr">{item.host}</span>}
                </span>
                <span className="bp-row-meta">
                  <span className="bp-row-time">{formatWhen(item.at, ar)}</span>
                  <span className="bp-chip" data-tone={chipTone(item.status)}>{statusLabel(item.status, ar)}</span>
                </span>
              </div>
            ))}
          </div>
        )}
      {props.onOpenChat && (
        <>
          <button type="button" className="bp-plus" aria-label={L("New browser task", "مهمة متصفح جديدة")} onClick={props.onOpenChat}>
            <Plus size={24} />
          </button>
          <p className="bp-plus-label">{L("New task", "مهمة جديدة")}</p>
        </>
      )}
    </>
  );

  const scheduledPanel = <ScheduledPanel
    ar={ar} loading={loading} items={data?.scheduled ?? []}
    morning={data?.morning ?? { settings: null, lastDelivery: null, availability: { calendar: false, email: false } }}
    onSaveMorning={props.onSaveMorning ?? ((settings) => saveMorningRecord(agent.id, settings))}
    onTestMorning={props.onTestMorning ?? (() => testMorningRecord(agent.id))}
    onToggle={props.onToggleRoutine ?? (async (item) => {
      const ok = await toggleRoutine(item.id, item.active);
      if (ok) setReloadKey((k) => k + 1);
      return ok;
    })}
    empty={empty}
  />;

  const identityPanel = (
    <>
      <button type="button" className="bp-edit-wide" onClick={onEdit}>{L("Edit", "تعديل")}</button>
      <div className="bp-id-cards">
        <button type="button" className="bp-id-card" data-kind="soul" onClick={() => setSub("soul")}
          aria-label={L("Soul — personality and instructions", "الروح — الشخصية والتعليمات")}>
          <span className="bp-id-kicker">ACCESS WITH CARE</span>
          <strong>SOUL</strong>
          <small>{L("Personality & instructions", "الشخصية والتعليمات")}</small>
          <span className="bp-id-date">
            {data?.soulUpdatedAt
              ? `${L("Updated", "آخر تحديث")} ${formatDate(data.soulUpdatedAt, ar)}`
              : L("Not edited yet", "لسه متعدلش")}
          </span>
        </button>
        <button type="button" className="bp-id-card" data-kind="memory" onClick={() => setSub("memory")}
          aria-label={L("Memory — what this bot remembers", "الذاكرة — اللي البوت ده فاكره")}>
          <span className="bp-id-kicker">ACCESS WITH CARE</span>
          <strong>MEMORY</strong>
          <small>{data ? L(`${data.memoryCount} memories`, `${data.memoryCount} ذكرى`) : L("What it remembers", "اللي فاكره")}</small>
          <span className="bp-id-date">
            {data?.memoryUpdatedAt
              ? `${L("Updated", "آخر تحديث")} ${formatDate(data.memoryUpdatedAt, ar)}`
              : L("Nothing saved yet", "لسه مفيش حاجة محفوظة")}
          </span>
        </button>
      </div>

      <h3 className="bp-section">{L("Skills", "المهارات")}</h3>
      <SkillsList botId={agent.id}
        initialCustom={props.brainPreview?.skills}
        initialLook={props.brainPreview ? {} : undefined} />

      <h3 className="bp-section">{L("More", "حاجات تانية")}</h3>
      <div className="bp-list">
        <button type="button" className="bp-row" onClick={() => setSub("library")}>
          <span className="bp-row-icon"><Library size={18} /></span>
          <span className="bp-row-main"><span className="bp-row-title">{L("Library", "المكتبة")}</span></span>
          <ChevronRight size={18} className="bp-row-chev" />
        </button>
        {props.onComputer && (
          <button type="button" className="bp-row" onClick={props.onComputer}>
            <span className="bp-row-icon"><Monitor size={18} /></span>
            <span className="bp-row-main"><span className="bp-row-title">{L("Computer", "الكمبيوتر")}</span></span>
            <ChevronRight size={18} className="bp-row-chev" />
          </button>
        )}
        <button type="button" className="bp-row" aria-pressed={notify}
          onClick={() => setNotify((n) => {
            const next = !n;
            try { localStorage.setItem(`ceyo_bot_notify:${agent.id}`, next ? "1" : "0"); } catch { /* storage unavailable */ }
            return next;
          })}>
          <span className="bp-row-icon"><Bell size={18} /></span>
          <span className="bp-row-main"><span className="bp-row-title">{L("Notifications", "الإشعارات")}</span></span>
          <span className="bp-chip">{notify ? L("On", "شغالة") : L("Off", "مقفولة")}</span>
        </button>
        {props.onMakePrimary && (
          <button type="button" className="bp-row" onClick={props.onMakePrimary}>
            <span className="bp-row-icon"><Star size={18} /></span>
            <span className="bp-row-main"><span className="bp-row-title">{L("Make primary bot", "اجعله البوت الأساسي")}</span></span>
          </button>
        )}
        {props.onDelete && (
          <button type="button" className="bp-row" onClick={props.onDelete}>
            <span className="bp-row-icon"><Trash2 size={18} /></span>
            <span className="bp-row-main"><span className="bp-row-title bp-danger">{L("Delete bot", "حذف البوت")}</span></span>
          </button>
        )}
      </div>
    </>
  );

  /* ------------------------------ sub-views ------------------------------ */

  const subHead = (title: string) => (
    <div className="bp-sub-head">
      <button type="button" className="bp-round" aria-label={L("Back", "رجوع")} onClick={() => setSub(null)}>
        {ar ? <ChevronRight size={21} /> : <ChevronLeft size={21} />}
      </button>
      <h2>{title}</h2>
    </div>
  );

  const soulView = (
    <>
      {subHead("SOUL")}
      <p className="bp-explain">
        {L("This is how your bot behaves: its personality and the instructions it follows. Only you can see or change it.",
           "دي طريقة تصرف البوت بتاعك: شخصيته والتعليمات اللي بيمشي عليها. إنت بس اللي تقدر تشوفها وتغيّرها.")}
      </p>
      {agent.prompt.trim()
        ? <div className="bp-persona" dir="auto">{agent.prompt}</div>
        : empty(L("No instructions yet", "لسه مفيش تعليمات"),
            L("Edit the bot to give it a personality.", "عدّل البوت عشان تديله شخصية."))}
      <div className="bp-actions" style={{ marginTop: 16 }}>
        <button type="button" className="bp-btn" data-variant="pink" onClick={onEdit}>
          <Pencil size={16} />{L("Edit personality", "تعديل الشخصية")}
        </button>
      </div>
    </>
  );

  const memoryView = (
    <>
      {subHead("MEMORY")}
      <p className="bp-explain">
        {L("What this bot remembers about you. Memories marked “All bots” are shared with your other bots; the rest belong to this bot only. You can edit or delete any of them.",
           "اللي البوت ده فاكره عنك. الذكريات اللي مكتوب عليها «كل البوتات» مشتركة مع بوتاتك التانية، والباقي خاص بالبوت ده بس. تقدر تعدّل أو تحذف أي واحدة.")}
      </p>
      <AutoExtractToggle
        ar={ar}
        value={data?.autoExtract ?? null}
        onChange={props.onSetAutoExtract ?? (async (enabled) => {
          const ok = await setAutoExtract(agent.id, enabled);
          if (ok) setLoaded((d) => (d ? { ...d, autoExtract: enabled } : d));
          return ok;
        })}
      />
      <MemoryBank botId={agent.id} initialItems={props.brainPreview?.memories} />
    </>
  );

  const libraryView = (
    <>
      {subHead(L("Library", "المكتبة"))}
      <ResourceList kind="files" botId={agent.id} primary={agent.isDefault} />
    </>
  );

  /* ------------------------------ render ------------------------------ */

  return (
    <section className="bp-page" dir={ar ? "rtl" : "ltr"} lang={ar ? "ar" : "en"}
      aria-label={L(`${agent.name} profile`, `ملف ${agent.name}`)}>
      <header className="bp-head" dir="ltr">
        <button type="button" className="bp-round" aria-label={L("Close", "إغلاق")} onClick={onBack}>
          <X size={21} />
        </button>
        <button type="button" className="bp-round" aria-label={L("Share identity card", "مشاركة بطاقة التعريف")}
          onClick={() => setShareOpen(true)}>
          <Share2 size={19} />
        </button>
      </header>

      <div className="bp-hero">
        <div className="bp-avatar-wrap">
          <BotAvatar agent={agent} size={112} state={live.status === "working" ? "tool" : live.status === "thinking" ? "thinking" : "hello"} />
          <button type="button" className="bp-avatar-edit" aria-label={L("Edit bot", "تعديل البوت")} onClick={onEdit}>
            <Pencil size={15} />
          </button>
        </div>
        <h1 className="bp-name" dir="auto">{agent.name}</h1>
        <span className="bp-status" data-live={live.status} role="status">
          <i aria-hidden />{liveLabel}
        </span>
        <p className="bp-status-detail">{liveDetail}</p>
      </div>

      {sub ? (
        <div className="bp-panel">
          {sub === "soul" ? soulView : sub === "memory" ? memoryView : libraryView}
        </div>
      ) : (
        <>
          <div className="bp-tabs" role="tablist" aria-label={L("Bot profile sections", "أقسام ملف البوت")} onKeyDown={onTabKey}>
            {PROFILE_TABS.map((t) => {
              const Icon = TAB_ICONS[t];
              return (
                <button key={t} id={`bp-tab-${t}`} type="button" role="tab"
                  aria-selected={tab === t} aria-label={TAB_LABELS[t][ar ? 1 : 0]}
                  data-active={tab === t} onClick={() => setTab(t)}>
                  <Icon size={21} aria-hidden />
                </button>
              );
            })}
          </div>
          <p className="bp-tab-label">{TAB_LABELS[tab][ar ? 1 : 0]}</p>
          <div className="bp-panel" role="tabpanel" aria-label={TAB_LABELS[tab][ar ? 1 : 0]}>
            {failedNote}
            {tab === "activity" && activityPanel}
            {tab === "approvals" && approvalsPanel}
            {tab === "browser" && browserPanel}
            {tab === "scheduled" && scheduledPanel}
            {tab === "identity" && identityPanel}
          </div>
        </>
      )}

      {shareOpen && (
        <div className="bp-scrim" onPointerDown={() => setShareOpen(false)}>
          <div className="bp-sheet" role="dialog" aria-modal="true"
            aria-label={L("Share identity card", "مشاركة بطاقة التعريف")}
            onPointerDown={(e) => e.stopPropagation()}>
            <div className="bp-share-card">
              <BotAvatar agent={agent} size={84} state="hello" />
              <strong dir="auto">{agent.name}</strong>
              <p dir="auto">{shareText.split("\n")[1]}</p>
              <small>CEYO · ceyo.si</small>
            </div>
            <p className="bp-note" style={{ textAlign: "center" }}>
              {L("Only the name and public description are shared — never instructions or memory.",
                 "الاسم والوصف العام بس اللي بيتمشاركوا — التعليمات والذاكرة لأ.")}
            </p>
            <div className="bp-sheet-actions">
              <button type="button" className="bp-btn" data-variant="pink" onClick={() => void shareCard()}>
                <Share2 size={17} />{L("Share", "مشاركة")}
              </button>
              <button type="button" className="bp-btn" onClick={() => void copyShare()}>
                <Copy size={17} />{L("Copy", "نسخ")}
              </button>
              <button type="button" className="bp-btn" onClick={() => setShareOpen(false)}>
                {L("Close", "إغلاق")}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function AutoExtractToggle({ ar, value, onChange }: {
  ar: boolean;
  value: boolean | null;
  onChange: (enabled: boolean) => Promise<boolean>;
}) {
  const L = (en: string, a: string) => (ar ? a : en);
  const [busy, setBusy] = useState(false);
  const [local, setLocal] = useState<boolean | null>(null);
  const on = local ?? value;
  useEffect(() => { setLocal(null); }, [value]);
  if (on === null) return null;
  return (
    <div className="bp-toggle-row">
      <span className="bp-row-icon"><Brain size={18} /></span>
      <span className="bp-row-main">
        <strong>{L("Automatic memory", "الحفظ التلقائي")}</strong>
        <small>{L("Save important facts from your chats automatically.",
                  "يحفظ المعلومات المهمة من كلامك تلقائيًا.")}</small>
      </span>
      <button type="button" role="switch" aria-checked={on} data-on={on} className="bp-switch"
        aria-label={L("Automatic memory", "الحفظ التلقائي")} disabled={busy}
        onClick={() => {
          const next = !on;
          setBusy(true); setLocal(next);
          void onChange(next).then((ok) => {
            if (!ok) { setLocal(on); toast.error(L("Could not save", "معرفناش نحفظ")); }
          }).finally(() => setBusy(false));
        }}>
        <i aria-hidden />
      </button>
    </div>
  );
}

function ScheduledPanel({ ar, loading, items, onToggle, empty, morning, onSaveMorning, onTestMorning }: {
  ar: boolean;
  loading: boolean;
  items: ScheduledItem[];
  onToggle: (item: ScheduledItem) => Promise<boolean>;
  empty: (title: string, body: string) => React.ReactNode;
  morning: BotProfileData["morning"];
  onSaveMorning: (settings: MorningSettings) => Promise<boolean>;
  onTestMorning: () => Promise<string>;
}) {
  const L = (en: string, a: string) => (ar ? a : en);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pausedLocal, setPausedLocal] = useState<Record<string, boolean>>({});
  const toggle = useCallback(async (item: ScheduledItem) => {
    setBusyId(item.id);
    const ok = await onToggle(item).catch(() => false);
    if (ok) setPausedLocal((m) => ({ ...m, [item.id]: item.active }));
    else toast.error(L("Could not update this routine", "معرفناش نحدّث الروتين ده"));
    setBusyId(null);
  }, [onToggle, ar]);

  return (
    <>
      {loading ? <><div className="bp-skeleton" /><div className="bp-skeleton" /></>
        : !items.length
          ? empty(L("Nothing scheduled", "مفيش حاجة مجدولة"),
              L("Routines this bot runs on a schedule will show up here.",
                "الروتينات اللي البوت ده بيشغّلها في معاد ثابت هتظهر هنا."))
          : (
            <div className="bp-list">
              {items.map((item) => {
                const paused = pausedLocal[item.id] ?? !item.active;
                const state = paused ? "paused" : item.state;
                const open = openId === item.id;
                return (
                  <div key={item.id}>
                    <button type="button" className="bp-row" aria-expanded={open}
                      onClick={() => setOpenId(open ? null : item.id)}>
                      <span className="bp-row-icon" data-active={state === "running"}><CalendarClock size={18} /></span>
                      <span className="bp-row-main">
                        <span className="bp-row-title" dir="auto">{item.title}</span>
                        <span className="bp-row-detail">
                          {[recurrenceLabel(item.recurrence, ar),
                            !paused && item.nextRunAt
                              ? `${L("Next", "الجاي")} ${formatWhen(item.nextRunAt, ar)}` : ""]
                            .filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      <span className="bp-row-meta">
                        <span className="bp-chip" data-tone={state === "running" ? "active" : state === "overdue" ? "bad" : undefined}>
                          {statusLabel(state, ar)}
                        </span>
                      </span>
                      <ChevronRight size={18} className="bp-row-chev" aria-hidden />
                    </button>
                    {open && (
                      <div className="bp-expand">
                        {item.goal && <p dir="auto">{item.goal}</p>}
                        {item.lastError && <p className="bp-err" dir="auto">{item.lastError}</p>}
                        {item.lastResult && <p dir="auto">{item.lastResult}</p>}
                        <div className="bp-actions">
                          <button type="button" className="bp-btn" disabled={busyId === item.id}
                            onClick={() => void toggle({ ...item, active: !paused })}>
                            {paused ? <Play size={16} /> : <Pause size={16} />}
                            {paused ? L("Resume", "شغّل") : L("Pause", "وقّف")}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
      <MorningRecordCard ar={ar} state={morning} onSave={onSaveMorning} onTest={onTestMorning} />
    </>
  );
}
