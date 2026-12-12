/**
 * Phase 6 — bot profile page data shaping (pure, no IO).
 *
 * Everything here turns real rows (agent_jobs, team_task_items, task-update
 * messages, approval projections, browser tasks, routines) into the five
 * profile tabs. Rules that must never break:
 * - Only THIS bot's rows survive the mappers (another bot's or another
 *   user's data is dropped here even if a query returned it).
 * - Live status is derived from actual job/approval state, never invented.
 * - The share card carries name + public description only — never the
 *   persona/instructions, memory, ids or payloads.
 */
import { routineRecurrenceText, routineState } from "@/lib/ceyo/routineStatus";
import type { MorningLastDelivery, MorningSettings } from "@/lib/ceyo/morningRecord";

export type { MorningLastDelivery, MorningSettings };

/** Morning-record state for the Scheduled tab. settings=null means the
 *  user never enabled it — the card shows the opt-in form, nothing sends. */
export interface MorningRecordState {
  settings: MorningSettings | null;
  lastDelivery: MorningLastDelivery | null;
  /** Connected-account availability for calendar/email (server-checked). */
  availability: { calendar: boolean; email: boolean };
}

export type ProfileTab = "activity" | "approvals" | "browser" | "scheduled" | "identity";
export const PROFILE_TABS: ProfileTab[] = ["activity", "approvals", "browser", "scheduled", "identity"];

export type LiveStatus = "working" | "thinking" | "available";

export interface ActivityItem {
  id: string;
  title: string;
  detail: string;
  at: string;
  status: string;
  kind: "job" | "team" | "update";
}
export interface ApprovalItem {
  id: string;
  title: string;
  detail: string;
  at: string;
  status: string;
}
export interface BrowserTaskItem {
  id: string;
  title: string;
  host: string;
  status: string;
  at: string;
}
export interface ScheduledItem {
  id: string;
  title: string;
  detail: string;
  goal: string;
  nextRunAt: string;
  recurrence: string;
  state: "paused" | "running" | "overdue" | "scheduled";
  active: boolean;
  lastError: string;
  lastResult: string;
}

export interface BotProfileData {
  activity: ActivityItem[];
  approvals: ApprovalItem[];
  browser: BrowserTaskItem[];
  scheduled: ScheduledItem[];
  /** bots.updated_at — when the persona/identity last changed. */
  soulUpdatedAt: string | null;
  /** Newest agent_memories.updated_at visible to this bot (own + shared). */
  memoryUpdatedAt: string | null;
  memoryCount: number;
  /** app_metadata.memory_auto_extract !== false; null = unknown (load failed). */
  autoExtract: boolean | null;
  morning: MorningRecordState;
  /** Source names that failed to load, so the UI can say so honestly. */
  sourcesFailed: string[];
}

export const EMPTY_PROFILE_DATA: BotProfileData = {
  activity: [], approvals: [], browser: [], scheduled: [],
  soulUpdatedAt: null, memoryUpdatedAt: null, memoryCount: 0,
  autoExtract: null,
  morning: { settings: null, lastDelivery: null, availability: { calendar: false, email: false } },
  sourcesFailed: [],
};

const clip = (s: unknown, n = 140) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const iso = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null);

/* ---------------- live status (derived, never claimed) ---------------- */

const WORKING = new Set(["running"]);
const THINKING = new Set(["queued", "tracked", "tracked_waiting", "waiting_user"]);

export function deriveLiveStatus(data: Pick<BotProfileData, "activity" | "approvals">): { status: LiveStatus; detailKey: string } {
  const running = data.activity.find((a) => WORKING.has(a.status));
  if (running) return { status: "working", detailKey: "workingOn" };
  const waiting = data.activity.find((a) => a.status === "waiting_user" || a.status === "tracked_waiting");
  if (waiting) return { status: "thinking", detailKey: "waitingYou" };
  const queued = data.activity.find((a) => THINKING.has(a.status));
  // Internal queueing is silent: to the user this bot is simply working.
  if (queued) return { status: "working", detailKey: "queued" };
  if (data.approvals.some((a) => a.status === "pending")) return { status: "thinking", detailKey: "waitingApproval" };
  return { status: "available", detailKey: "available" };
}

/* ---------------- activity mappers (own bot only) ---------------- */

type Row = Record<string, unknown>;

export function activityFromJobs(rows: Row[], botId: string, primary: boolean): ActivityItem[] {
  return rows
    .filter((r) => r.bot_id === botId || (primary && (r.bot_id === null || r.bot_id === undefined)))
    .map((r) => ({
      id: `job:${String(r.id)}`,
      title: clip(r.goal) || "—",
      detail: clip((r.progress as Row | null)?.label ?? r.waiting_detail ?? "", 100),
      at: iso(r.updated_at) || iso(r.created_at) || new Date(0).toISOString(),
      status: String(r.status || ""),
      kind: "job" as const,
    }));
}

export function activityFromTeamItems(rows: Row[], botId: string): ActivityItem[] {
  return rows
    .filter((r) => r.bot_id === botId)
    .map((r) => ({
      id: `team:${String(r.id)}`,
      title: clip(r.slice) || "—",
      detail: "",
      at: iso(r.updated_at) || iso(r.created_at) || new Date(0).toISOString(),
      status: r.status === "done" ? "completed" : String(r.status || ""),
      kind: "team" as const,
    }));
}

export function activityFromUpdates(rows: Row[], botId: string): ActivityItem[] {
  const out: ActivityItem[] = [];
  for (const r of rows) {
    if (r.bot_id !== botId) continue;
    const meta = (r.metadata ?? {}) as Row;
    const kind = typeof meta.taskUpdate === "string" ? meta.taskUpdate : null;
    if (!kind) continue;
    out.push({
      id: `update:${String(r.id)}`,
      title: clip(r.content),
      detail: "",
      at: iso(r.created_at) || new Date(0).toISOString(),
      status: kind,
      kind: "update",
    });
  }
  return out;
}

export function mergeActivity(...lists: ActivityItem[][]): ActivityItem[] {
  const seen = new Set<string>();
  return lists.flat()
    .filter((a) => a.title && !seen.has(a.id) && (seen.add(a.id), true))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 60);
}

/* ---------------- browser tasks ---------------- */

export function browserFromRows(rows: Row[], botId: string): BrowserTaskItem[] {
  return rows
    .filter((r) => r.bot_id === botId)
    .map((r) => ({
      id: `browser:${String(r.id)}`,
      title: clip(r.title) || clip(r.host) || "—",
      host: clip(r.host, 80),
      status: String(r.status || ""),
      at: iso(r.updated_at) || iso(r.created_at) || new Date(0).toISOString(),
    }))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 40);
}

/** A live browser session (agent_browser_contexts) is real even before the
 *  browser-tasks table exists; surface it as one honest running item. */
export function browserFromSession(row: Row | null, botId: string, now = Date.now()): BrowserTaskItem[] {
  if (!row || row.bot_id !== botId || !row.session_id) return [];
  const lease = iso(row.lease_until);
  const expires = iso(row.session_expires_at);
  const live = (lease && Date.parse(lease) > now) || (expires && Date.parse(expires) > now);
  if (!live) return [];
  return [{
    id: "browser:session",
    title: "",
    host: "",
    status: "running",
    at: iso(row.updated_at) || new Date(now).toISOString(),
  }];
}

/* ---------------- scheduled (routines) ---------------- */

export function scheduledFromRoutines(rows: Row[], botConversationIds: Set<string>, now = Date.now()): ScheduledItem[] {
  return rows
    .filter((r) => botConversationIds.has(String(r.conversation_id)))
    .map((r) => ({
      id: String(r.id),
      title: clip(r.title) || "—",
      detail: clip(r.goal, 100),
      goal: clip(r.goal, 400),
      nextRunAt: iso(r.next_run_at) || "",
      recurrence: routineRecurrenceText(r as never),
      state: routineState(
        { active: Boolean(r.active), lease_until: iso(r.lease_until), next_run_at: iso(r.next_run_at) || "" },
        now,
      ),
      active: Boolean(r.active),
      lastError: clip(r.last_error, 200),
      lastResult: clip(r.last_result, 400),
    }))
    .sort((a, b) => (a.nextRunAt || "9999").localeCompare(b.nextRunAt || "9999"));
}

/** Arabic rendering of routineRecurrenceText's English patterns. */
export function recurrenceLabel(recurrence: string, ar: boolean): string {
  if (!ar || !recurrence) return recurrence;
  const days: Record<string, string> = {
    Sunday: "الأحد", Monday: "الاتنين", Tuesday: "التلات", Wednesday: "الأربع",
    Thursday: "الخميس", Friday: "الجمعة", Saturday: "السبت",
  };
  return recurrence
    .replace(/^Every (\d+) minutes$/, "كل $1 دقيقة")
    .replace(/^Every hour$/, "كل ساعة")
    .replace(/^Every (\d+) hours$/, "كل $1 ساعات")
    .replace(/^Daily at /, "كل يوم الساعة ")
    .replace(/^Every (\w+) at /, (_m, d: string) => `كل ${days[d] || d} الساعة `);
}

/* ---------------- labels & time ---------------- */

const STATUS_LABELS: Record<string, [string, string]> = {
  running: ["Working", "شغال"],
  queued: ["In progress", "جاري"],
  tracked: ["In progress", "بيتقدم"],
  tracked_waiting: ["Waiting for you", "مستنيك"],
  waiting_user: ["Waiting for you", "مستنيك"],
  waiting: ["Waiting for you", "مستنيك"],
  started: ["Started", "بدأ"],
  completed: ["Done", "خلص"],
  completed_partial: ["Partly done", "خلص جزئيًا"],
  partial: ["Partly done", "خلص جزئيًا"],
  failed: ["Failed", "فشل"],
  cancelled: ["Cancelled", "اتلغى"],
  pending: ["Waiting for approval", "مستني موافقتك"],
  approved: ["Approved", "اتوافق عليه"],
  rejected: ["Rejected", "اترفض"],
  done: ["Done", "خلص"],
  skipped_budget: ["Skipped", "اتخطى"],
  pass: ["Passed", "عدّى"],
  paused: ["Paused", "موقوف"],
  overdue: ["Due now", "معاده جه"],
  scheduled: ["Scheduled", "مجدول"],
};

export function statusLabel(status: string, ar: boolean): string {
  const pair = STATUS_LABELS[status];
  return pair ? pair[ar ? 1 : 0] : status;
}

export function isActiveStatus(status: string): boolean {
  return WORKING.has(status) || THINKING.has(status) || status === "pending" || status === "started";
}

export function formatWhen(at: string, ar: boolean, now = Date.now()): string {
  const t = Date.parse(at);
  if (Number.isNaN(t)) return "";
  const d = new Date(t);
  const today = new Date(now);
  const sameDay = d.toDateString() === today.toDateString();
  const yesterday = new Date(now - 86_400_000).toDateString() === d.toDateString();
  const time = new Intl.DateTimeFormat(ar ? "ar-EG" : "en-US", { hour: "numeric", minute: "2-digit" }).format(d);
  if (sameDay) return time;
  if (yesterday) return ar ? `امبارح ${time}` : `Yesterday ${time}`;
  const date = new Intl.DateTimeFormat(ar ? "ar-EG" : "en-US", { month: "short", day: "numeric" }).format(d);
  return `${date} · ${time}`;
}

export function formatDate(at: string | null, ar: boolean): string {
  if (!at || Number.isNaN(Date.parse(at))) return "";
  return new Intl.DateTimeFormat(ar ? "ar-EG" : "en-US", { month: "short", day: "numeric", year: "numeric" })
    .format(new Date(at));
}

export interface DayGroup { key: "today" | "yesterday" | "earlier"; items: ActivityItem[] }

export function groupActivityByDay(items: ActivityItem[], now = Date.now()): DayGroup[] {
  const today = new Date(now).toDateString();
  const yesterday = new Date(now - 86_400_000).toDateString();
  const groups: DayGroup[] = [
    { key: "today", items: [] }, { key: "yesterday", items: [] }, { key: "earlier", items: [] },
  ];
  for (const item of items) {
    const day = new Date(item.at).toDateString();
    groups[day === today ? 0 : day === yesterday ? 1 : 2].items.push(item);
  }
  return groups.filter((g) => g.items.length);
}

/* ---------------- share card (public fields only) ---------------- */

/**
 * The shareable identity card text: bot name + public description + Ceyo.
 * The persona/instructions and memory are never inputs here, and a
 * description that merely repeats the name (or is empty) falls back to a
 * generic line instead of leaking anything private.
 */
export function shareCardText(bot: { name: string; description: string }, ar: boolean): string {
  const name = clip(bot.name, 60) || "Ceyo";
  let desc = clip(bot.description, 160);
  if (!desc || desc.toLowerCase() === name.toLowerCase() || desc === `${name} — Ceyo agent`) {
    desc = ar ? "بوت شخصي على Ceyo" : "A personal bot on Ceyo";
  }
  return `${name}\n${desc}\n— Ceyo · ceyo.si`;
}
