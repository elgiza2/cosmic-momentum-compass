import { getCachedUser } from "@/lib/cachedUser";
import { useMyProfile } from "@/lib/profile/myProfile";
import { askConfirm, askText } from "@/components/common/CeyoConfirm";
import { toast } from "sonner";
import { SubscriptionStar } from "@/components/common/SubscriptionStar";
import { GlassButton } from "@/components/liquid-glass";
/** Grok-style home for Ceyo bots and multi-bot groups, backed by real AgentSky chats. */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { backToPrevious } from "@/hooks/useSmartBack";
import { capturePhonePrompt, phoneBotIdentity } from "@/lib/native/assistantBridge";
import { captureVoiceCallIntent } from "@/lib/calls/voiceIntent";
import {
  ChevronDown,
  ChevronRight,
  EyeOff,
  Pin,
  Star,
  MoreHorizontal,
  Crown,
  Gift,
  Ticket,
  Trash2,
  Plus,
  Search,
  Monitor,
  Library,
  Pencil,
  Archive,
  Bell,
  BellOff,
  MailOpen,
  Settings,
  X,
} from "lucide-react";
import { clampDrawerP, drawerDragLocked, drawerSnapTarget, drawerWidthPx } from "./hub/drawerDrag";

// First-paint glass fallback for the homepage glass controls (owner-
// approved trial lg=home, 2 Jan 2027): the WebGL glass only takes over
// once the shared engine has compiled and drawn, so without this the
// controls sat on flat stock surfaces for a moment -- the "glass takes
// time to load" gap. Inline styles paint the final glass signature
// from the first frame (translucent fill, rim border, top highlight,
// blurred backdrop); colours come from --lg-fb-* vars scoped on
// .hub-home in home-trial.css so light mode keeps its light face.
// theme-fixed on each control stops the index.css bg/border remap
// (!important) from overriding them. No background-image: it is not
// transitionable and would snap off at data-glass-ready, so the swap
// is only a short background-color/box-shadow crossfade. Sizes and
// handlers are unchanged from the previous plain buttons.
const LG_FB_BTN: CSSProperties = {
  color: "var(--lg-fb-ink)",
  border: "1px solid var(--lg-fb-border)",
  backgroundColor: "var(--lg-fb-btn-bg)",
  boxShadow: "var(--lg-fb-btn-shadow)",
  backdropFilter: "blur(16px) saturate(1.45)",
  WebkitBackdropFilter: "blur(16px) saturate(1.45)",
  transition: "background-color .35s ease-out, border-color .35s ease-out, box-shadow .35s ease-out",
};
import SEOHead from "@/components/common/SEOHead";
import { Button } from "@/components/ui/button";
import "@/styles/subscriptions.css";
import { cachedOwner, readCache, writeCache } from "@/lib/offlineCache";
import { agentApi, type AgentInfo, type SessionInfo } from "@/lib/agentsky/client";
import { loadWorkspace, useWorkspaceStore, workspace } from "@/lib/agentsky/store";
import { dedupeById, sessionActivity, sortChatRows, sortSessions } from "@/lib/agentsky/chatOrder";
// HubChat is lazy: it drags markdown/KaTeX, AttachMenu and the integrations
// catalogue (~2MB of deps) and the chat only opens on a tap. Importing it
// statically made first paint of the bot home pay for all of it (ANR on
// weak/emulated CPUs, Dec 22 2026). Content already renders in <Suspense>.
const loadHubChat = () => import("./hub/HubChat");
const HubChat = lazyWithRetry(() => loadHubChat().then((m) => ({ default: m.HubChat })));
import { PermissionPromptQueue, permissionQueueReady } from "@/components/permissions/PermissionPromptSheet";
import { setBotLook } from "./hub/botLooks";
import type { AgentFormValue } from "./hub/HubPanels";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { runOnIdle } from "@/lib/lazyOnIdle";

// Phase 7 code splitting: profile/people/panels/welcome are NOT needed for
// first paint (home list + chat are). They load on demand, with an idle
// warm-up for the two most likely next hops (bot profile, create panels)
// and hover/focus preload on the create button — never all screens at boot.
const loadPanels = () => import("./hub/HubPanels");
const loadBotProfile = () => import("./hub/BotProfilePage");
const AgentForm = lazyWithRetry(() => loadPanels().then((m) => ({ default: m.AgentForm })));
const GroupForm = lazyWithRetry(() => loadPanels().then((m) => ({ default: m.GroupForm })));
const ProfilePanel = lazyWithRetry(() => loadPanels().then((m) => ({ default: m.ProfilePanel })));
const SearchOverlay = lazyWithRetry(() => loadPanels().then((m) => ({ default: m.SearchOverlay })));
const BotProfilePage = lazyWithRetry(() => loadBotProfile().then((m) => ({ default: m.BotProfilePage })));
const preloadCreate = () => { void loadPanels().catch(() => {}); };
import { EMPTY_PROFILE_DATA } from "./hub/botProfileData";
import { BotAvatar, GroupRowAvatar, HubIconButton, type HubLang } from "./hub/HubParts";
import {
  EMPTY_HUB_LOCAL,
  itemKey,
  loadHubLocal,
  makeGroup,
  saveHubLocal,
  voiceFor,
  type AgentGroup,
  type HubLocalState,
} from "./hub/hubStorage";

const DEMO_AGENTS: AgentInfo[] = [
  { id: "demo-main", name: "Ceyo", description: "Your main assistant", color: "mono", prompt: "", isDefault: true, createdAt: "" },
  { id: "demo-helper", name: "Helper", description: "Organizes tasks and replies", color: "ember", prompt: "", isDefault: false, createdAt: "" },
  { id: "demo-analyst", name: "Analyst", description: "Research and data analysis", color: "mint", prompt: "", isDefault: false, createdAt: "" },
  { id: "demo-lead", name: "Trading Lead", description: "Group coordinator", color: "rose", prompt: "", isDefault: false, createdAt: "" },
];
const DEMO_GROUP: AgentGroup = { id: "demo-group", name: "Trading Lead", coordinatorId: "demo-lead", memberIds: ["demo-main", "demo-analyst", "demo-helper"], category: "Trading", createdAt: "" };
const DEMO_SESSIONS: SessionInfo[] = [
  { id: "demo-session-1", agentId: "demo-lead", title: "Transfer order approved", status: "idle", createdAt: new Date().toISOString() },
  { id: "demo-session-2", agentId: "demo-helper", title: "Cleanup done, next step agreed", status: "idle", createdAt: new Date(Date.now() - 720000).toISOString() },
];

function relativeTime(iso: string | undefined, lang: HubLang) {
  if (!iso) return "";
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return lang === "ar" ? "دلوقتي" : "now";
  if (minutes < 60) return lang === "ar" ? `${minutes} د` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return lang === "ar" ? `${hours} س` : `${hours}h`;
  return new Date(iso).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-US", { month: "short", day: "numeric" });
}

function parseTarget(value: string | null): { kind: "bot" | "group"; id: string } | null {
  if (!value) return null;
  const [kind, ...rest] = value.split(":");
  const id = rest.join(":");
  return (kind === "bot" || kind === "group") && id ? { kind, id } : null;
}

export default function AgentHubPage({ demo = false }: { demo?: boolean }) {
  const live = useWorkspaceStore();
  const rawWs = demo
    ? { ready: true, error: null, agents: DEMO_AGENTS, tier: "pro" as const, models: [], sessions: DEMO_SESSIONS }
    : live;
  const safeAgents = useMemo(() => dedupeById((rawWs.agents || []).filter((a): a is AgentInfo => !!a && typeof a.id === "string")), [rawWs.agents]);
  const safeSessions = useMemo(() => sortSessions((rawWs.sessions || []).filter((x) => !!x && typeof x.id === "string")), [rawWs.sessions]);
  const ws = { ...rawWs, agents: safeAgents, sessions: safeSessions };
  const lang = "en" as HubLang;
  const ar = lang === "ar";
  const nav = useNavigate();
  const navSettings = (to: string) => { if (demo) { toast(ar ? "المعاينة: الإعدادات مش متاحة هنا" : "Preview: settings are not available here"); return; } nav(to); };
  const [params, setParams] = useSearchParams();
  const [userId, setUserId] = useState(() => (demo ? "demo" : cachedOwner() || ""));
  const [userAvatar, setUserAvatar] = useState("");
  const [userInitial, setUserInitial] = useState("C");
  const myProfile = useMyProfile();
  const [local, setLocal] = useState<HubLocalState>(demo ? { ...EMPTY_HUB_LOCAL, groups: [DEMO_GROUP] } : EMPTY_HUB_LOCAL);
  const [storageReady, setStorageReady] = useState(demo);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [plusOpen, setPlusOpen] = useState(false);
  const [appsOpen, setAppsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false); // Dec28: back opens side menu, no homepage
  const [drawerQuery, setDrawerQuery] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const drawerAnimTimer = useRef<number | null>(null);
  // Menu v5: --drawer-p (0..1) drives drawer + chat shift/scale/rounding.
  // Written straight to the DOM during a drag so the chat never re-renders
  // per finger move; React state only tracks open/dragging/animating.
  const drawerRaf = useRef(0);
  const drawerLatestP = useRef(0);
  const setDrawerP = useCallback((p: number) => {
    // Coalesce finger moves to one style write per frame, always with the
    // latest position; no React re-render while dragging.
    drawerLatestP.current = p;
    if (drawerRaf.current) return;
    drawerRaf.current = requestAnimationFrame(() => {
      drawerRaf.current = 0;
      rootRef.current?.style.setProperty("--drawer-p", String(drawerLatestP.current));
    });
  }, []);
  const setDrawerPNow = useCallback((p: number) => {
    if (drawerRaf.current) cancelAnimationFrame(drawerRaf.current);
    drawerRaf.current = 0;
    rootRef.current?.style.setProperty("--drawer-p", String(p));
  }, []);
  const snapDrawer = useCallback((open: boolean) => {
    const root = rootRef.current;
    const wasDragging = !!root?.classList.contains("drawer-dragging");
    root?.classList.remove("drawer-dragging");
    // Tapped open/close must animate from the settled end, not from
    // wherever a previous drag left --drawer-p (the visible jump).
    if (!wasDragging) setDrawerPNow(open ? 0 : 1);
    root?.classList.add("drawer-anim");
    root?.classList.toggle("drawer-closing", !open);
    if (open) setDrawerOpen(true);
    else { setDrawerQuery(""); }
    // Next frame so the transition starts from the finger position.
    requestAnimationFrame(() => setDrawerPNow(open ? 1 : 0));
    if (drawerAnimTimer.current) window.clearTimeout(drawerAnimTimer.current);
    drawerAnimTimer.current = window.setTimeout(() => {
      root?.classList.remove("drawer-anim", "drawer-closing");
      if (!open) setDrawerOpen(false);
    }, 440);
  }, [setDrawerPNow]);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  // Idle warm-up of likely next hops only (profile + panels + chat), well
  // after first paint: a 4s forced idle deadline fired while the home list
  // was still mounting on weak CPUs and competed with it (ANR, Dec 22 2026).
  useEffect(() => { if (!demo) runOnIdle(() => { void loadHubChat().catch(() => {}); void loadBotProfile().catch(() => {}); void loadPanels().catch(() => {}); }, 15000); }, [demo]);
  useEffect(() => { try { const saved: unknown = JSON.parse(localStorage.getItem("ceyo_hub_collapsed") || "[]"); if (Array.isArray(saved)) setCollapsed(new Set(saved.filter((v): v is string => typeof v === "string"))); } catch { /* optional preference */ } }, []);
  const toggleCategory = (category: string) => setCollapsed((current) => {
    const next = new Set(current);
    if (next.has(category)) next.delete(category); else next.add(category);
    try { localStorage.setItem("ceyo_hub_collapsed", JSON.stringify([...next])); } catch { /* optional preference */ }
    return next;
  });
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const [rowMenu, setRowMenu] = useState<{ kind: "bot" | "group"; id: string; x: number; y: number } | null>(null);
  const pressTimer = useRef<number | null>(null);
  const plusRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!plusOpen) return;
    const onDown = (e: PointerEvent) => { if (plusRef.current && !plusRef.current.contains(e.target as Node)) setPlusOpen(false); };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [plusOpen]);
  const pressed = useRef(false);

  useEffect(() => {
    if (!demo) void loadWorkspace();
  }, [demo]);

  useEffect(() => {
    if (demo) return;
    let active = true;
    void getCachedUser().then((u) => {
      if (!active) return;
      setUserId(u?.id || "device");
      const meta = (u?.user_metadata || {}) as Record<string, string>;
      setUserAvatar(meta.avatar_url || meta.picture || meta.photo_url || "");
      setUserInitial(((meta.full_name || meta.name || u?.email || "C")[0] || "C").toUpperCase());
    });
    return () => { active = false; };
  }, [demo]);

  useEffect(() => {
    if (!userId || demo) return;
    setLocal(loadHubLocal(userId));
    setStorageReady(true);
    let active = true;
    const refreshGroups = () => {
      void agentApi.groups().then((groups) => {
        if (!active) return;
        setLocal((current) => ({ ...current, groups: dedupeById([...current.groups.filter((g) => !!g && typeof g.id === "string" && g.id.startsWith("group-")), ...(Array.isArray(groups) ? groups : []).filter((g): g is AgentGroup => !!g && typeof g.id === "string" && typeof g.coordinatorId === "string").map((g) => ({ ...g, memberIds: Array.isArray(g.memberIds) ? g.memberIds.filter((id) => typeof id === "string") : [] }))]) }));
        // Non-forced: the mount load just fetched this; the store's
        // freshness window dedupes instead of refetching bots+sessions.
        void loadWorkspace();
      }).catch(() => {});
    };
    refreshGroups();
    let hiddenAt = 0;
    const onFocus = () => { if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return; } if (hiddenAt && Date.now() - hiddenAt > 120_000) refreshGroups(); hiddenAt = 0; };
    document.addEventListener("visibilitychange", onFocus);
    const timer = 0;
    const onChange = () => { refreshGroups(); void loadWorkspace(true); };
    window.addEventListener("ceyo-workspace-changed", onChange);
    return () => { active = false; void timer; document.removeEventListener("visibilitychange", onFocus); window.removeEventListener("ceyo-workspace-changed", onChange); };
  }, [userId, demo]);

  const updateLocal = useCallback((recipe: (current: HubLocalState) => HubLocalState) => {
    setLocal((current) => {
      const next = recipe(current);
      if (!demo && userId) saveHubLocal(userId, next);
      return next;
    });
  }, [demo, userId]);

  const coordinatorIds = useMemo(() => new Set(local.groups.map((group) => group.coordinatorId)), [local.groups]);
  // Every real bot belongs in the list — being a group coordinator must not
  // hide a bot (the primary bot vanished from the list that way).
  const directoryAgents = useMemo(
    () => ws.agents.filter((agent) => !agent.isTemplate && !agent.mediaOnly),
    [ws.agents],
  );
  const primary = directoryAgents.find((agent) => agent.isDefault) || directoryAgents[0] || null;
  useEffect(() => { if (primary) try { localStorage.setItem("ceyo_primary_bot", JSON.stringify(primary)); } catch {} }, [primary?.id]);
  useEffect(() => {
    if (demo || !ws.ready) return;
    phoneBotIdentity({ name: primary?.name || "Ceyo", path: primary ? "/?chat=" + encodeURIComponent("bot:" + primary.id) : "/" });
  }, [demo, ws.ready, primary?.id, primary?.name]);
  const orderedAgents = [...directoryAgents].sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  const groupMembersAgents = demo ? DEMO_AGENTS.filter((agent) => agent.id !== "demo-lead") : ws.agents.filter((agent) => !agent.isTemplate && !agent.mediaOnly);

  const chatTarget = parseTarget(params.get("chat"));
  const profileTarget = parseTarget(params.get("profile"));
  const editTarget = parseTarget(params.get("edit"));
  const newKind = params.get("new");
  const activeTarget = profileTarget || editTarget || chatTarget;
  const activeGroup = activeTarget?.kind === "group" ? local.groups.find((group) => group.id === activeTarget.id) : undefined;
  const activeAgent = activeTarget
    ? ws.agents.find((agent) => agent.id === (activeTarget.kind === "group" ? activeGroup?.coordinatorId : activeTarget.id))
    : null;
  const activeSessions = activeAgent ? ws.sessions.filter((session) => session.agentId === activeAgent.id) : [];
  const [resolvedThread, setResolvedThread] = useState<{ botId: string; id: string } | null>(() => {
    if (demo || !activeAgent) return null;
    const id = readCache<string>("thread:" + activeAgent.id);
    return typeof id === "string" ? { botId: activeAgent.id, id } : null;
  });
  const selectedSession = chatTarget && resolvedThread?.botId === activeAgent?.id ? resolvedThread.id : null;
  useEffect(() => {
    if (demo || !chatTarget || !activeAgent) return;
    let active = true;
    const known = readCache<string>("thread:" + activeAgent.id);
    if (typeof known === "string") setResolvedThread((cur) => cur?.botId === activeAgent.id ? cur : { botId: activeAgent.id, id: known });
    void agentApi.openBotThread(activeAgent.id).then(({ session }) => {
      if (!active) return;
      workspace.upsertSession(session);
      setResolvedThread({ botId: activeAgent.id, id: session.id });
      writeCache("thread:" + activeAgent.id, session.id);
    }).catch((error) => { if (active) toast.error(error instanceof Error ? error.message : "Could not open your chat"); });
    return () => { active = false; };
  }, [demo, chatTarget?.kind, chatTarget?.id, activeAgent?.id]);
  const go = useCallback((next: Record<string, string>, replace = false) => {
    setPlusOpen(false);
    setAppsOpen(false);
    setSearchOpen(false);
    setFormError("");
    setParams(next, { replace });
  }, [setParams]);

  const goHome = useCallback(() => {
    // Leaving a chat means you have seen it: stamp it read. Otherwise a
    // session created after the chat was opened (its createdAt is later than
    // the seen stamp from openChat) shows a blue unread dot on the home list
    // — e.g. a just-created bot you just chatted with.
    if (chatTarget) {
      const key = itemKey(chatTarget.kind, chatTarget.id);
      updateLocal((current) => ({ ...current, unread: current.unread.filter((k) => k !== key), seen: { ...current.seen, [key]: new Date().toISOString() } }));
    }
    go({}, true);
  }, [go, chatTarget, updateLocal]);

  // Back buttons: return to the actual previous screen (home list, profile,
  // wherever the user came from) — same as hardware back. Pushing home here
  // made hardware back reopen the chat, trapping the user. Only a deep link
  // with no in-app history falls back to the home list.
  const backHome = useCallback(() => {
    if (chatTarget) {
      const key = itemKey(chatTarget.kind, chatTarget.id);
      updateLocal((current) => ({ ...current, unread: current.unread.filter((k) => k !== key), seen: { ...current.seen, [key]: new Date().toISOString() } }));
    }
    go({}, true);
  }, [chatTarget, updateLocal, go]);

  // A chat that no longer exists (deleted bot/group, stale link) drops back to the home list.
  useEffect(() => {
    if (!activeTarget || !ws.ready || !storageReady) return;
    if (!activeAgent) goHome();
  }, [activeTarget, activeAgent, goHome, storageReady, ws.ready]);

  const openChat = useCallback((kind: "bot" | "group", id: string, latest = true, sessionId?: string | null, replace = false) => {
    const next: Record<string, string> = { chat: itemKey(kind, id) };
    const group = kind === "group" ? local.groups.find((item) => item.id === id) : undefined;
    const agentId = group?.coordinatorId || id;
    const latestSession = latest ? ws.sessions.find((session) => session.agentId === agentId) : null;
    const chosen = sessionId === undefined ? latestSession?.id : sessionId;
    if (chosen) next.session = chosen;
    const key = itemKey(kind, id);
    updateLocal((current) => ({ ...current, unread: current.unread.filter((k) => k !== key), seen: { ...current.seen, [key]: new Date().toISOString() } }));
    go(next, replace);
  }, [go, local.groups, ws.sessions, updateLocal, snapDrawer]);

  // Homepage trial (separate repo, owner-approved): the app opens on the
  // bots homepage. A chat opens only when its row is tapped (or an explicit
  // phone/voice intent asks for the primary bot, below).

  // Assistant/widget prompts continue the same bot thread.
  const phonePrompt = useRef<boolean | null>(null);
  if (phonePrompt.current === null) phonePrompt.current = !demo && !!capturePhonePrompt();
  useEffect(() => {
    if (!phonePrompt.current || !ws.ready || !storageReady || !primary) return;
    phonePrompt.current = false;
    if (!chatTarget) openChat("bot", primary.id);
  }, [ws.ready, storageReady, primary, chatTarget, openChat]);

  // `/chat?voice=1` (Android assistant / Dynamic Island): CallHost starts
  // the call; open the primary bot's full-page chat behind the floating
  // call so the spoken turns land in the chat the user is looking at.
  const voiceIntent = useRef<boolean | null>(null);
  if (voiceIntent.current === null) voiceIntent.current = !demo && captureVoiceCallIntent();
  useEffect(() => {
    if (demo || !ws.ready || !storageReady || !primary || chatTarget) return;
    // First mount (captured above) or an in-app navigation to ?voice=1
    // while the home list was already mounted.
    if (!voiceIntent.current && !captureVoiceCallIntent()) return;
    voiceIntent.current = false;
    openChat("bot", primary.id);
  }, [demo, ws.ready, storageReady, primary, chatTarget, openChat, params]);

  const latestFor = useCallback((agentId: string) => ws.sessions.find((session) => session.agentId === agentId), [ws.sessions]);

  const toggleHidden = (key: string, hide: boolean) => {
    updateLocal((current) => ({ ...current, hidden: hide ? [...new Set([...current.hidden, key])] : current.hidden.filter((item) => item !== key) }));
    if (hide) goHome();
  };

  const saveAgent = async (value: AgentFormValue, initial?: AgentInfo | null) => {
    if (demo) { setFormError("Design preview"); return; }
    setBusy(true);
    setFormError("");
    try {
      const payload = { name: value.name, description: value.description, prompt: value.prompt, color: value.color, voiceSettings: value.voice, look: value.look };
      const result = initial ? await agentApi.updateAgent(initial.id, payload) : await agentApi.createAgent(payload);
      if (initial) workspace.updateAgent(result.agent); else workspace.addAgent(result.agent);
      const id = result.agent.id;
      if (value.look) setBotLook(id, value.look);
      updateLocal((current) => ({
        ...current,
        categories: { ...current.categories, [itemKey("bot", id)]: value.category },
        voices: { ...current.voices, [id]: value.voice },
      }));
      openChat("bot", id, false);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : ar ? "معرفناش نحفظ البوت." : "Could not save the bot.");
    } finally {
      setBusy(false);
    }
  };

  const saveGroup = async (value: { name: string; memberIds: string[]; category: string }, initial?: AgentGroup | null) => {
    if (demo) { setFormError("Design preview"); return; }
    setBusy(true);
    setFormError("");
    try {
      // Phase 5: the coordinator is a real member (the first one), never a
      // hidden ghost bot. Saving a legacy ghost group migrates it.
      const coordinatorId = value.memberIds[0];
      if (!coordinatorId) throw new Error(ar ? "اختار أعضاء الجروب الأول" : "Choose the group members first");
      const draft = makeGroup({ id: initial?.id, createdAt: initial?.createdAt, name: value.name, coordinatorId, memberIds: value.memberIds, category: value.category });
      const group = await agentApi.saveGroup(draft);
      if (initial && initial.coordinatorId !== coordinatorId && !value.memberIds.includes(initial.coordinatorId)) {
        // Legacy ghost coordinator: remove the hidden bot (best effort —
        // its chats may keep it alive; the group no longer depends on it).
        await agentApi.deleteAgent(initial.coordinatorId).then(() => workspace.removeAgent(initial.coordinatorId)).catch(() => undefined);
      }
      updateLocal((current) => ({ ...current, groups: [...current.groups.filter((item) => item.id !== group.id), group] }));
      openChat("group", group.id, false);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : ar ? "معرفناش نحفظ الجروب." : "Could not save the group.");
    } finally {
      setBusy(false);
    }
  };

  const deleteBot = async (agent: AgentInfo) => {
    if (demo) return;
    if (!(await askConfirm({ title: ar ? `تمسح ${agent.name}؟` : `Delete ${agent.name}?`, body: ar ? "البوت وتعليماته هيتمسحوا نهائيًا." : "This bot and its instructions will be deleted for good.", confirm: ar ? "مسح" : "Delete", cancel: ar ? "إلغاء" : "Cancel", danger: true }))) return;
    try {
      await agentApi.deleteAgent(agent.id);
      workspace.removeAgent(agent.id);
      updateLocal((current) => ({
        ...current,
        groups: current.groups.map((group) => ({ ...group, memberIds: group.memberIds.filter((id) => id !== agent.id) })),
        categories: Object.fromEntries(Object.entries(current.categories).filter(([key]) => key !== itemKey("bot", agent.id))),
        hidden: current.hidden.filter((key) => key !== itemKey("bot", agent.id)),
      }));
      goHome();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : ar ? "الحذف مكملش." : "Could not delete the bot.");
    }
  };

  const deleteGroup = async (group: AgentGroup) => {
    if (demo) return;
    if (!(await askConfirm({ title: ar ? `تمسح جروب ${group.name}؟` : `Delete ${group.name}?`, body: ar ? "الجروب هيتمسح نهائيًا، والأعضاء نفسهم هيفضلوا موجودين." : "The group will be deleted for good; its members stay.", confirm: ar ? "مسح" : "Delete", cancel: ar ? "إلغاء" : "Cancel", danger: true }))) return;
    try {
      await agentApi.deleteGroup(group.id);
      // Legacy ghost coordinator (not a member) goes with the group.
      if (!group.memberIds.includes(group.coordinatorId)) {
        await agentApi.deleteAgent(group.coordinatorId).then(() => workspace.removeAgent(group.coordinatorId)).catch(() => undefined);
      }
      updateLocal((current) => ({ ...current, groups: current.groups.filter((item) => item.id !== group.id), hidden: current.hidden.filter((key) => key !== itemKey("group", group.id)) }));
      goHome();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : ar ? "الحذف مكملش." : "Could not delete the group.");
    }
  };

  const categoryFor = (kind: "bot" | "group", id: string, group?: AgentGroup) => group?.category || local.categories[itemKey(kind, id)] || "Unassigned";
  const categories = new Set<string>(["Unassigned"]);
  orderedAgents.forEach((agent) => { if (!agent.isDefault) categories.add(categoryFor("bot", agent.id)); });
  local.groups.forEach((group) => categories.add(categoryFor("group", group.id, group)));

  const isUnread = (key: string, at?: string) => !(local.muted?.includes(key)) && (local.unread.includes(key) || (!!at && !!local.seen[key] && at > local.seen[key]));
  const pressProps = (kind: "bot" | "group", id: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      // Intent warm-up: finger-down starts the chat chunk download before
      // the tap completes, so opening a chat paints sooner on slow links.
      void loadHubChat().catch(() => {});
      pressed.current = false;
      const x = e.clientX, y = e.clientY;
      pressTimer.current = window.setTimeout(() => { pressed.current = true; setRowMenu({ kind, id, x, y }); }, 450);
    },
    onPointerUp: () => { if (pressTimer.current) window.clearTimeout(pressTimer.current); },
    onPointerLeave: () => { if (pressTimer.current) window.clearTimeout(pressTimer.current); },
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); setRowMenu({ kind, id, x: e.clientX, y: e.clientY }); },
    onClickCapture: (e: React.MouseEvent) => { if (pressed.current) { e.stopPropagation(); e.preventDefault(); pressed.current = false; } },
  });
  // One ordering for every section: pinned, latest activity, name.
  // Groups no longer always precede bots, categories no longer reshuffle.
  const rowOrder = (kind: "bot" | "group", id: string, name: string, agentId: string) => ({
    key: itemKey(kind, id), name, pinned: local.pinned.includes(itemKey(kind, id)),
    activity: latestFor(agentId) ? sessionActivity(latestFor(agentId)!) : 0,
  });
  const sortRows = (bots: AgentInfo[], groups: AgentGroup[]) => sortChatRows<{ key: string; name: string; pinned: boolean; activity: number; group?: AgentGroup; agent?: AgentInfo }>([
    ...groups.map((group) => ({ ...rowOrder("group", group.id, group.name, group.coordinatorId), group })),
    ...bots.map((agent) => ({ ...rowOrder("bot", agent.id, agent.name, agent.id), agent })),
  ]);

  // Menu v5 search: the expanding field filters the real bot/group list.
  const drawerQ = drawerQuery.trim().toLowerCase();
  const matchesDrawer = (name: string, extra = "") => !drawerQ || name.toLowerCase().includes(drawerQ) || extra.toLowerCase().includes(drawerQ);
  const visibleAgents = orderedAgents.filter((agent) => matchesDrawer(agent.name, agent.description || ""));
  const visibleGroups = local.groups.filter((group) => matchesDrawer(group.name));
  const drawerNoResults = !!drawerQ && ws.ready && !visibleAgents.length && !visibleGroups.length;

  // Menu v5 drag: finger-following drawer. Dragging the chat right opens,
  // dragging the drawer/scrim left closes; velocity + position snap.
  // Message rows are excluded so swipe-to-reply keeps owning them.
  const dragRef = useRef<{ id: number; sx: number; sy: number; startP: number; locked: boolean; lastX: number; lastT: number; vel: number; p: number } | null>(null);
  const suppressClickRef = useRef(false);
  const drawerDragProps = (mode: "chat" | "drawer" | "scrim") => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === "mouse" || window.innerWidth > 860) return;
      if (mode === "chat" ? drawerOpen || !chatTarget : !drawerOpen) return;
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, select")) return;
      if (mode === "chat" && e.clientX > 32 && target.closest(".cx-row, .pp-row")) return; // edge swipe opens; swipe-to-reply keeps the rest
      const startP = drawerOpen ? 1 : 0;
      dragRef.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, startP, locked: false, lastX: e.clientX, lastT: performance.now(), vel: 0, p: startP };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.sx;
      const dy = e.clientY - drag.sy;
      const now = performance.now();
      const dt = now - drag.lastT;
      if (dt >= 8) {
        drag.vel = drag.vel * 0.6 + ((e.clientX - drag.lastX) / dt) * 0.4;
        drag.lastX = e.clientX;
        drag.lastT = now;
      }
      if (!drag.locked) {
        if (!drawerDragLocked(dx, dy)) {
          if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) dragRef.current = null; // vertical scroll wins
          return;
        }
        if (mode === "chat" ? dx < 0 : dx > 0) { dragRef.current = null; return; }
        drag.locked = true;
        rootRef.current?.classList.add("drawer-dragging");
        if (pressTimer.current) window.clearTimeout(pressTimer.current); // no long-press menu mid-drag
        if (rowMenu) setRowMenu(null);
        try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* already released */ }
      }
      drag.p = clampDrawerP(drag.startP + dx / drawerWidthPx(window.innerWidth));
      setDrawerP(drag.p);
    },
    onPointerUp: (e: React.PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || e.pointerId !== drag.id) return;
      dragRef.current = null;
      if (!drag.locked) return;
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 350);
      snapDrawer(drawerSnapTarget(drag.p, drag.vel, drag.startP) === 1);
    },
    onPointerCancel: (e: React.PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || e.pointerId !== drag.id) return;
      dragRef.current = null;
      if (drag.locked) snapDrawer(drag.startP === 1);
    },
  });

  const renderBotRow = (agent: AgentInfo, hidden = false, pinned = false) => {
    const latest = latestFor(agent.id);
    const key = itemKey("bot", agent.id);
    return (
      <div className={"hub-list-row" + (pinned ? " hub-pinned-row" : "")} key={key} data-active={chatTarget?.kind === "bot" && chatTarget.id === agent.id}>
        <button type="button" className="hub-list-row-main" {...pressProps("bot", agent.id)} data-unread={isUnread(key, latest?.updatedAt || latest?.createdAt)} onClick={() => openChat("bot", agent.id)} aria-label={`Open ${agent.name}`}>
          <span className="hub-row-avatar-wrap"><BotAvatar agent={agent} size={36} /></span>
          <span className="hub-row-copy"><span className="hub-row-title"><strong>{local.pinned.includes(key) && <Pin size={12} className="hub-pin" />}{agent.name}</strong><time>{relativeTime(latest?.createdAt || latest?.updatedAt, lang)}</time></span><span className="hub-row-preview">{latest?.title || agent.description || "Start a conversation"}</span></span>
        </button>
        {hidden && <HubIconButton label="Unhide" onClick={() => toggleHidden(key, false)}><EyeOff size={16} /></HubIconButton>}
      </div>
    );
  };

  const renderGroupRow = (group: AgentGroup, hidden = false) => {
    const latest = latestFor(group.coordinatorId);
    const key = itemKey("group", group.id);
    const members = group.memberIds.map((id) => ws.agents.find((agent) => agent.id === id)).filter((agent): agent is AgentInfo => !!agent);
    return (
      <div className="hub-list-row" key={key} data-active={chatTarget?.kind === "group" && chatTarget.id === group.id}>
        <button type="button" className="hub-list-row-main" {...pressProps("group", group.id)} data-unread={isUnread(key, latest?.updatedAt || latest?.createdAt)} onClick={() => openChat("group", group.id)} aria-label={`${ar ? "افتح" : "Open"} ${group.name}`}>
          <GroupRowAvatar label={group.name} portraits={members.map((member) => <BotAvatar key={member.id} agent={member} size={22} />)} />
          <span className="hub-row-copy"><span className="hub-row-title"><strong>{local.pinned.includes(key) && <Pin size={12} className="hub-pin" />}{group.name}</strong><time>{relativeTime(latest?.createdAt || latest?.updatedAt, lang)}</time></span><span className="hub-row-preview">{members.length ? members.map((member) => member.name).join(" · ") : latest?.title || ""}</span></span>
        </button>
        {hidden && <HubIconButton label={ar ? "إظهار" : "Unhide"} onClick={() => toggleHidden(key, false)}><EyeOff size={16} /></HubIconButton>}
      </div>
    );
  };

  const listContent = (
    <aside className="hub-home hub-homepage" id="hub-homepage" aria-label="Bots and groups">
      <header className="hub-home-header">
        <GlassButton aria-label="Account" title="Account" className="hub-user-avatar theme-fixed" style={{ ...LG_FB_BTN, width: 44, height: 44, minWidth: 44, minHeight: 44, padding: 0, borderRadius: "50%", overflow: "hidden" }} onClick={() => navSettings("/settings")}>{(myProfile?.avatarUrl || userAvatar) ? <img src={myProfile?.avatarUrl || userAvatar} alt="" /> : <span>{(myProfile?.displayName?.[0] || userInitial).toUpperCase()}</span>}</GlassButton>
        <div className="hub-plus-wrap" ref={plusRef}>
          <span onMouseEnter={preloadCreate} onFocus={preloadCreate}><GlassButton aria-label="Create" title="Create" data-active={plusOpen} className="hub-lg-btn theme-fixed" style={{ ...LG_FB_BTN, width: 44, height: 44, minWidth: 44, minHeight: 44, padding: 0, borderRadius: "50%" }} onClick={() => { setAppsOpen(false); setPlusOpen((open) => !open); }}><Plus size={22} /></GlassButton></span>
          {plusOpen && <div className="hub-menu hub-plus-menu" role="menu"><button type="button" role="menuitem" onClick={() => go({ new: "bot" })}>New Bot</button><button type="button" role="menuitem" onClick={() => go({ new: "group" })}>New Group</button></div>}
        </div>
      </header>

      <button type="button" className="ceyo-desktop-only ceyo-desktop-search" onClick={() => setSearchOpen(true)}><Search size={17} /><span>Search</span></button>
      {!demo && permissionQueueReady(ws.ready, true) && <PermissionPromptQueue ar={ar} ready={ws.ready} />}
      <div className="hub-home-scroll">
        {primary && matchesDrawer(primary.name, primary.description || "") ? (
          <button type="button" className="hub-primary-button" onClick={() => openChat("bot", primary.id)}>
            <span className="hub-primary-character"><BotAvatar agent={primary} size={104} state="idle" /><i className="hub-primary-star"><Star size={13} fill="currentColor" strokeWidth={0} /></i></span>
            <strong>{isUnread(itemKey("bot", primary.id), latestFor(primary.id)?.createdAt) && <span className="hub-unread-dot" />}{primary.name}</strong>
          </button>
        ) : !ws.ready ? <div className="hub-primary-skeleton" aria-hidden /> : null}
        {/* Discount placeholder removed (2 Jan 2027): no real offer backs the coming-soon copy Hamza flagged on the live homepage. */}

        {ws.error && <div className="hub-workspace-error"><p>{ar ? "البوتات مش متاحة دلوقتي. المحادثة الأساسية لسه شغالة." : "Your bots are unavailable right now. Quick Chat still works."}</p><button type="button" onClick={() => void loadWorkspace(true)}>{ar ? "حاول تاني" : "Try again"}</button></div>}

        {/* Never a silent blank list: a ready workspace with no bots says
            so and offers both recovery paths (reload, create). */}
        {ws.ready && !ws.error && !demo && directoryAgents.length === 0 && (
          <div className="hub-workspace-error">
            <p>{ar ? "مش لاقيين بوتات في حسابك دلوقتي." : "No bots found in your account right now."}</p>
            <button type="button" onClick={() => void loadWorkspace(true)}>{ar ? "حمّل البوتات تاني" : "Reload my bots"}</button>
            <button type="button" onClick={() => go({ new: "bot" })}>{ar ? "اعمل بوت جديد" : "Create a bot"}</button>
          </div>
        )}

        {ws.ready && (() => {
          const botsU = visibleAgents.filter((agent) => agent.id !== primary?.id && categoryFor("bot", agent.id) === "Unassigned" && !local.hidden.includes(itemKey("bot", agent.id)));
          const groupsU = visibleGroups.filter((group) => categoryFor("group", group.id, group) === "Unassigned" && !local.hidden.includes(itemKey("group", group.id)));
          if (!botsU.length && !groupsU.length) return null;
          const hasSections = [...categories].some((c) => c !== "Unassigned" && (visibleAgents.some((a) => a.id !== primary?.id && categoryFor("bot", a.id) === c && !local.hidden.includes(itemKey("bot", a.id))) || visibleGroups.some((g) => categoryFor("group", g.id, g) === c && !local.hidden.includes(itemKey("group", g.id)))));
          const rowsU = <div className="hub-category-rows hub-flat-rows">{sortRows(botsU, groupsU).map((row) => row.group ? renderGroupRow(row.group) : renderBotRow(row.agent!))}</div>;
          const unCollapsed = collapsed.has("Unassigned");
          return hasSections ? <section className="hub-category" data-collapsed={unCollapsed}><button type="button" className="hub-category-title" onClick={(e) => { e.stopPropagation(); toggleCategory("Unassigned"); }} aria-expanded={!unCollapsed}><span>Unassigned</span><ChevronDown size={14} /></button>{!unCollapsed && rowsU}</section> : rowsU;
        })()}

        {ws.ready && [...categories].filter((category) => category !== "Unassigned").sort((a, b) => a.localeCompare(b)).map((category) => {
          const bots = visibleAgents.filter((agent) => agent.id !== primary?.id && categoryFor("bot", agent.id) === category && !local.hidden.includes(itemKey("bot", agent.id)));
          const groups = visibleGroups.filter((group) => categoryFor("group", group.id, group) === category && !local.hidden.includes(itemKey("group", group.id)));
          if (!bots.length && !groups.length) return null;
          const isCollapsed = collapsed.has(category);
          return (
            <section className="hub-category" key={category} data-collapsed={isCollapsed}>
              <button type="button" className="hub-category-title" onClick={(e) => { e.stopPropagation(); toggleCategory(category); }} aria-expanded={!isCollapsed}><span>{category}</span><ChevronDown size={14} /></button>
              {!isCollapsed && <div className="hub-category-rows">{sortRows(bots, groups).map((row) => row.group ? renderGroupRow(row.group) : renderBotRow(row.agent!))}</div>}
            </section>
          );
        })}

        {drawerNoResults && <p className="hub-no-results">No bots match your search.</p>}

        {!drawerQ && local.hidden.length > 0 && (
          <section className="hub-hidden-section">
            <button type="button" className="hub-hidden-title" onClick={() => setHiddenOpen((open) => !open)}><span>Hidden chats<small>{local.hidden.length}</small></span><ChevronRight size={15} /></button>
            {hiddenOpen && <div className="hub-category-rows">{sortRows(orderedAgents.filter((agent) => local.hidden.includes(itemKey("bot", agent.id))), local.groups.filter((group) => local.hidden.includes(itemKey("group", group.id)))).map((row) => row.group ? renderGroupRow(row.group, true) : renderBotRow(row.agent!, true))}</div>}
          </section>
        )}
      </div>

      <nav className="ceyo-desktop-only ceyo-desktop-hub-footer" aria-label={ar ? "أقسام سيو" : "Ceyo sections"}>
        <div className="ceyo-desktop-footer-links">
          <button type="button" onClick={() => nav("/library")}><Library size={17} />{ar ? "المكتبة" : "Library"}</button>
        </div>
        <button type="button" className="ceyo-desktop-profile" onClick={() => navSettings("/settings")} aria-label={ar ? "الحساب والإعدادات" : "Account and settings"}>
          <span className="ceyo-desktop-profile-avatar">{(myProfile?.avatarUrl || userAvatar) ? <img src={myProfile?.avatarUrl || userAvatar} alt="" /> : <span>{(myProfile?.displayName?.[0] || userInitial).toUpperCase()}</span>}</span>
          <span className="ceyo-desktop-profile-copy"><strong>{myProfile?.displayName || "Ceyo"}</strong><small>{ar ? "الإعدادات" : "Settings"}</small></span>
          <Settings size={18} />
        </button>
      </nav>
      <div className="hub-home-bottom">
        <div className="hub-apps-wrap">
          <div className="hub-subscription-tools">
            <GlassButton aria-label="Subscriptions" title="Subscriptions" className="hub-subscription-star hub-lg-btn theme-fixed" style={{ ...LG_FB_BTN, padding: 0, borderRadius: "50%" }} onClick={() => { setAppsOpen(false); navSettings("/settings/plans"); }}><SubscriptionStar /></GlassButton>
            <GlassButton aria-label="More" title="More" data-active={appsOpen} className="hub-apps-btn hub-lg-btn theme-fixed" style={{ ...LG_FB_BTN, padding: 0, borderRadius: "50%" }} onClick={() => { setPlusOpen(false); setAppsOpen((open) => !open); }}><MoreHorizontal size={22} strokeWidth={1.8} /></GlassButton>
          </div>
          {appsOpen && <div className="hub-backdrop" onPointerDown={() => setAppsOpen(false)} />}
          {appsOpen && (
            <div className="hub-menu hub-apps-menu" role="menu">
              <button type="button" role="menuitem" onClick={() => { setAppsOpen(false); navSettings("/settings/plans"); }}><span className="hub-menu-glyph" data-tone="lime"><Crown size={17} /></span><span className="hub-menu-label">Ceyo Pro</span></button>
              <button type="button" role="menuitem" onClick={() => { setAppsOpen(false); navSettings("/settings/referrals"); }}><span className="hub-menu-glyph" data-tone="pink"><Gift size={17} /></span><span className="hub-menu-label">Win Pro</span></button>
              <button type="button" role="menuitem" onClick={() => { setAppsOpen(false); navSettings("/settings/gift-cards"); }}><span className="hub-menu-glyph" data-tone="violet"><Ticket size={17} /></span><span className="hub-menu-label">Gift cards</span></button>
            </div>
          )}
        </div>
        <GlassButton aria-label="Search" className="hub-search-trigger theme-fixed" style={{ ...LG_FB_BTN, height: 44, borderRadius: 999 }} onClick={() => setSearchOpen(true)}><Search size={18} /><span>Search</span></GlassButton>
      </div>
      {rowMenu && <div className="hub-backdrop" onPointerDown={() => setRowMenu(null)} />}
      {rowMenu && (() => {
        const key = itemKey(rowMenu.kind, rowMenu.id);
        const group = rowMenu.kind === "group" ? local.groups.find((g) => g.id === rowMenu.id) : undefined;
        const agent = rowMenu.kind === "bot" ? ws.agents.find((a) => a.id === rowMenu.id) : undefined;
        const close = () => setRowMenu(null);
        const top = Math.min(rowMenu.y, (typeof window !== "undefined" ? window.innerHeight : 800) - 330);
        const rowName = group?.name || agent?.name || "";
        const renameRow = async () => {
          close();
          const name = (await askText({ title: group ? "Rename group" : "Rename bot", placeholder: group ? "Group name" : "Bot name", value: rowName, confirm: "Rename", cancel: "Cancel" }))?.trim();
          if (!name || name === rowName) return;
          try {
            if (group) await saveGroup({ name, memberIds: group.memberIds, category: group.category || "Unassigned" }, group);
            else if (agent) {
              const result = await agentApi.updateAgent(agent.id, { name, description: agent.description, prompt: agent.prompt, color: agent.color, voiceSettings: agent.voiceSettings, look: agent.look });
              workspace.updateAgent(result.agent);
            }
            toast.success("Renamed");
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not rename");
          }
        };
        return (
          <div className="hub-menu hub-row-menu" role="menu" style={{ top: Math.max(12, top) }}>
            <>
              <div className="hub-row-menu-head">{rowName}</div>
              <button type="button" role="menuitem" onClick={() => { updateLocal((c) => ({ ...c, unread: c.unread.filter((k) => k !== key), seen: { ...c.seen, [key]: new Date().toISOString() } })); close(); }}><MailOpen size={20} />Mark as Read</button>
              <button type="button" role="menuitem" onClick={() => { updateLocal((c) => ({ ...c, pinned: c.pinned.includes(key) ? c.pinned.filter((k) => k !== key) : [...c.pinned, key] })); close(); }}><Pin size={20} />{local.pinned.includes(key) ? "Unpin" : "Pin"}</button>
              <button type="button" role="menuitem" onClick={() => { updateLocal((c) => ({ ...c, muted: (c.muted ?? []).includes(key) ? (c.muted ?? []).filter((k) => k !== key) : [...(c.muted ?? []), key] })); close(); }}>{(local.muted ?? []).includes(key) ? <Bell size={20} /> : <BellOff size={20} />}{(local.muted ?? []).includes(key) ? "Unmute" : "Mute"}</button>
              <div className="hub-row-menu-sep" />
              <button type="button" role="menuitem" onClick={() => { toggleHidden(key, true); close(); }}><Archive size={20} />Archive chat</button>
              <div className="hub-row-menu-sep" />
              <button type="button" role="menuitem" onClick={() => void renameRow()}><Pencil size={20} />Rename</button>
              {!demo && !(agent?.isDefault) && <><button type="button" role="menuitem" data-danger="true" onClick={() => { close(); if (group) void deleteGroup(group); else if (agent) void deleteBot(agent); }}><Trash2 size={20} />Delete</button></>}
            </>
          </div>
        );
      })()}
    </aside>
  );

  let content: ReactNode = null;

  if (newKind === "bot") content = <AgentForm lang={lang} busy={busy} error={formError} onSubmit={(value) => void saveAgent(value)} onCancel={backHome} />;
  else if (newKind === "group") content = <GroupForm lang={lang} agents={groupMembersAgents} busy={busy} error={formError} onSubmit={(value) => void saveGroup(value)} onCancel={backHome} />;
  else if (profileTarget?.kind === "bot" && activeAgent) content = <BotProfilePage initialTab={params.get("tab") === "scheduled" ? "scheduled" : undefined} agent={activeAgent} data={demo ? EMPTY_PROFILE_DATA : undefined} onBack={() => backToPrevious(() => chatTarget ? openChat(chatTarget.kind, chatTarget.id, false, selectedSession, true) : go({}, true))} onEdit={() => go({ edit: itemKey("bot", activeAgent.id) })} onSaveSoul={async (prompt) => { const r = await agentApi.updateAgent(activeAgent.id, { name: activeAgent.name, description: activeAgent.description, prompt, color: activeAgent.color, voiceSettings: activeAgent.voiceSettings, look: activeAgent.look }); workspace.updateAgent(r.agent); return true; }} onOpenChat={() => openChat("bot", activeAgent.id)} onMakePrimary={!demo && !activeAgent.isDefault ? () => { void askConfirm({ title: `Make ${activeAgent.name} your primary bot?`, body: "Your other bots and chat history stay saved.", confirm: "Replace" }).then(async (yes) => { if (!yes) return; try { await agentApi.makePrimary(activeAgent.id); await loadWorkspace(true); toast.success("Primary bot updated"); } catch (error) { toast.error(error instanceof Error ? error.message : "Could not replace primary bot"); } }); } : undefined} onComputer={() => navSettings("/settings/computer")} onDelete={!demo && !activeAgent.isDefault ? () => void deleteBot(activeAgent) : undefined} />;
  else if (profileTarget && activeAgent) content = <ProfilePanel lang={lang} agent={activeAgent} group={activeGroup} agents={ws.agents} sessions={activeSessions} onBack={() => backToPrevious(() => chatTarget ? openChat(chatTarget.kind, chatTarget.id, false, selectedSession, true) : go({}, true))} onEdit={() => go({ edit: itemKey(profileTarget.kind, profileTarget.id) })} onOpenChat={() => openChat(profileTarget.kind, profileTarget.id)} onRename={activeGroup ? (name) => void saveGroup({ name, memberIds: activeGroup.memberIds, category: activeGroup.category || "Unassigned" }, activeGroup) : undefined} onMakePrimary={!demo && !activeGroup && !activeAgent.isDefault ? () => { void askConfirm({ title: `Make ${activeAgent.name} your primary bot?`, body: "Your other bots and chat history stay saved.", confirm: "Replace" }).then(async (yes) => { if (!yes) return; try { await agentApi.makePrimary(activeAgent.id); await loadWorkspace(true); toast.success("Primary bot updated"); } catch (error) { toast.error(error instanceof Error ? error.message : "Could not replace primary bot"); } }); } : undefined} onComputer={() => navSettings("/settings/computer")} onDelete={!demo && !activeAgent.isDefault ? () => activeGroup ? void deleteGroup(activeGroup) : void deleteBot(activeAgent) : undefined} />;
  else if (editTarget?.kind === "bot" && activeAgent) content = <AgentForm lang={lang} initial={activeAgent} category={categoryFor("bot", activeAgent.id)} voice={activeAgent.voiceSettings || voiceFor(local, activeAgent.id)} busy={busy} error={formError} onSubmit={(value) => void saveAgent(value, activeAgent)} onCancel={() => backToPrevious(() => go({ profile: itemKey("bot", activeAgent.id) }, true))} />;
  else if (editTarget?.kind === "group" && activeGroup) content = <GroupForm lang={lang} initial={activeGroup} agents={groupMembersAgents} busy={busy} error={formError} onSubmit={(value) => void saveGroup(value, activeGroup)} onCancel={() => backToPrevious(() => go({ profile: itemKey("group", activeGroup.id) }, true))} />;
  else if (chatTarget && activeAgent) content = <HubChat lang={lang} voiceSettings={activeAgent.voiceSettings || voiceFor(local, activeAgent.id)} voicePreferences={local.voices} agent={activeAgent} group={activeGroup} agents={ws.agents} sessionId={demo ? "demo" : selectedSession} tier={ws.tier} models={ws.models} demo={demo} onSession={(id) => openChat(chatTarget.kind, chatTarget.id, false, id, true)} onBack={backHome} onProfile={() => go({ profile: itemKey(chatTarget.kind, chatTarget.id) })} onDelete={!demo && !activeAgent.isDefault ? () => activeGroup ? void deleteGroup(activeGroup) : void deleteBot(activeAgent) : undefined} onMarkUnread={() => { const k = itemKey(chatTarget.kind, chatTarget.id); updateLocal((c) => ({ ...c, unread: [...new Set([...c.unread, k])] })); }}  />;
  const contentOpen = content !== null;

  return (
    <div
      ref={rootRef}
      className="agent-hub hub-homepage-root"
      data-first-screen-ready={ws.ready && storageReady}
      data-content-open={contentOpen}
      dir="ltr"
      onClickCapture={(e) => { if (suppressClickRef.current) { suppressClickRef.current = false; e.preventDefault(); e.stopPropagation(); } }}
    >
      <SEOHead path="/" title={ar ? "Ceyo — بوتاتك وجروباتك" : "Ceyo — Your bots and groups"} description={ar ? "اتكلم مع Ceyo واعمل بوتات وجروبات ذكية لكل شغلك." : "Chat with Ceyo and create personal bots and coordinated groups for your work."} />
      {listContent}
      <main className="hub-content"><Suspense fallback={<div className="hub-primary-skeleton" aria-hidden />}>{content || <div className="hub-primary-skeleton" aria-hidden />}</Suspense></main>
      {(activeAgent || primary) && <aside className="ceyo-desktop-inspector" aria-label={ar ? "البوت والروتين" : "Bot and routines"}>
        <div className="ceyo-inspector-head"><BotAvatar agent={(activeAgent || primary)!} size={42} /><span><strong>{(activeGroup?.name || (activeAgent || primary)!.name)}</strong><small>{ar ? "كمبيوتر البوت والروتين" : "Bot computer and routines"}</small></span></div>
        <div className="ceyo-inspector-screen"><Monitor size={30} /><p>{ar ? "لما البوت يستخدم الكمبيوتر أو المتصفح، خطواته وشاشته بيظهروا في كروت جوه الشات — مش في اللوحة دي." : "When your bot uses its computer or browser, its steps and screen appear as cards inside the chat — not in this panel."}</p></div>
        <section className="ceyo-inspector-routines"><h2>{ar ? "الروتين" : "Routines"}</h2><p>{ar ? "مهام متكررة البوت ده بينفذها على جدول ثابت." : "Routines are recurring tasks this bot runs on a schedule."}</p><button type="button" onClick={() => go({ profile: itemKey(chatTarget?.kind || "bot", chatTarget?.id || (activeAgent || primary)!.id), tab: "scheduled" })}>{ar ? "عرض أو إنشاء روتين" : "View or create routines"}</button></section>
      </aside>}
      {searchOpen && <Suspense fallback={null}><SearchOverlay lang={lang} agents={orderedAgents} groups={local.groups} sessions={ws.sessions} onClose={() => setSearchOpen(false)} onBot={(id) => openChat("bot", id)} onGroup={(id) => openChat("group", id)} onSession={(session) => { const group = local.groups.find((item) => item.coordinatorId === session.agentId); openChat(group ? "group" : "bot", group?.id || session.agentId, false, session.id); }} /></Suspense>}
    </div>
  );
}

export function AgentHubNewPage() {
  const navigate = useNavigate();
  useEffect(() => { navigate("/?new=bot", { replace: true }); }, [navigate]);
  return null;
}
