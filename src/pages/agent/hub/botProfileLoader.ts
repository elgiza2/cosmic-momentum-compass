/**
 * Phase 6 — loads the bot profile tabs from real tables, fail-soft per
 * source: one missing table (phase SQL not applied yet) empties only its
 * own tab and is reported in sourcesFailed, never faked and never fatal.
 * Approvals come from the /api/bot-profile server projection so approval
 * payloads never reach the browser.
 */
import { supabase } from "@/integrations/supabase/client";
import {
  activityFromJobs, activityFromTeamItems, activityFromUpdates,
  browserFromRows, mergeActivity, scheduledFromRoutines,
  EMPTY_PROFILE_DATA, type BotProfileData,
} from "./botProfileData";

const db = supabase as unknown as { from: (t: string) => any };
type Row = Record<string, unknown>;

async function rows(promise: PromiseLike<{ data: unknown; error: unknown }>): Promise<Row[] | null> {
  try {
    const { data, error } = await promise;
    if (error) return null;
    return Array.isArray(data) ? (data as Row[]) : [];
  } catch {
    return null;
  }
}

async function approvalsProjection(botId: string): Promise<{ approvals: BotProfileData["approvals"]; browserSession: BotProfileData["browser"]; autoExtract: boolean | null; morning: BotProfileData["morning"] | null } | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return null;
    const res = await fetch("/api/bot-profile", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ botId }),
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    if (!json || !Array.isArray(json.approvals)) return null;
    return {
      approvals: json.approvals,
      browserSession: Array.isArray(json.browserSession) ? json.browserSession : [],
      autoExtract: typeof json.autoExtract === "boolean" ? json.autoExtract : null,
      morning: json.morning && typeof json.morning === "object" ? json.morning : null,
    };
  } catch {
    return null;
  }
}

export async function setAutoExtract(botId: string, enabled: boolean): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return false;
    const res = await fetch("/api/bot-profile", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ botId, action: "autoExtract", enabled }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function loadBotProfileData(botId: string, primary: boolean): Promise<BotProfileData> {
  const failed: string[] = [];
  const note = <T,>(name: string, value: T | null, fallback: T): T => {
    if (value === null) { failed.push(name); return fallback; }
    return value;
  };

  const conversations = note("conversations", await rows(
    db.from("conversations").select("id").eq("bot_id", botId).limit(300),
  ), []);
  const conversationIds = new Set(conversations.map((c) => String(c.id)));

  // Phase-2 columns (progress/waiting_detail) may not exist yet: try the
  // rich select, fall back to the base columns before giving up.
  let jobs = await rows(db.from("agent_jobs")
    .select("id,goal,status,bot_id,created_at,updated_at,progress,waiting_detail")
    .or(primary ? `bot_id.eq.${botId},bot_id.is.null` : `bot_id.eq.${botId}`)
    .order("updated_at", { ascending: false }).limit(40));
  if (jobs === null) {
    jobs = await rows(db.from("agent_jobs")
      .select("id,goal,status,bot_id,created_at,updated_at")
      .or(primary ? `bot_id.eq.${botId},bot_id.is.null` : `bot_id.eq.${botId}`)
      .order("updated_at", { ascending: false }).limit(40));
  }

  const [teamItems, updates, browserTasks, routines, botRow, memories, projection] =
    await Promise.all([
      rows(db.from("team_task_items").select("id,slice,status,bot_id,created_at,updated_at")
        .eq("bot_id", botId).order("updated_at", { ascending: false }).limit(30)),
      rows(db.from("messages").select("id,content,bot_id,created_at,metadata")
        .eq("bot_id", botId).eq("role", "assistant")
        .order("created_at", { ascending: false }).limit(120)),
      rows(db.from("agent_browser_tasks").select("id,title,host,status,bot_id,created_at,updated_at")
        .eq("bot_id", botId).order("updated_at", { ascending: false }).limit(40)),
      conversationIds.size
        ? rows(db.from("agent_routines")
          .select("id,title,goal,active,next_run_at,lease_until,interval_minutes,interval_hours,schedule_anchor_at,time_zone,last_error,last_result,conversation_id")
          .in("conversation_id", [...conversationIds])
          .order("next_run_at", { ascending: true }).limit(60))
        : Promise.resolve([] as Row[]),
      rows(db.from("bots").select("id,updated_at").eq("id", botId).limit(1)),
      rows(db.from("agent_memories").select("id,updated_at,bot_id")
        .or(`bot_id.is.null,bot_id.eq.${botId}`)
        .order("updated_at", { ascending: false }).limit(300)),
      approvalsProjection(botId),
    ]);

  const activity = mergeActivity(
    activityFromJobs(note("jobs", jobs, []), botId, primary),
    activityFromTeamItems(note("team", teamItems, []), botId),
    activityFromUpdates(note("updates", updates, []), botId),
  );
  const browser = [
    ...(projection?.browserSession ?? []),
    ...browserFromRows(note("browser", browserTasks, []), botId),
  ].filter((item, i, all) => !(item.id === "browser:session" && all.some((x) => x.status === "running" && x.id !== item.id)));
  const memoryRows = note("memory", memories, []);
  const botRows = note("bot", botRow, []);

  return {
    ...EMPTY_PROFILE_DATA,
    activity,
    approvals: projection?.approvals ?? [],
    browser,
    scheduled: scheduledFromRoutines(note("routines", routines, []), conversationIds),
    soulUpdatedAt: typeof botRows[0]?.updated_at === "string" ? botRows[0].updated_at : null,
    memoryUpdatedAt: typeof memoryRows[0]?.updated_at === "string" ? memoryRows[0].updated_at : null,
    memoryCount: memoryRows.length,
    autoExtract: projection?.autoExtract ?? null,
    morning: projection?.morning ?? EMPTY_PROFILE_DATA.morning,
    sourcesFailed: projection === null ? [...failed, "approvals"] : failed,
  };
}

/** Pause/resume a routine with the same guarded update ResourceList uses. */
export async function toggleRoutine(id: string, active: boolean): Promise<boolean> {
  try {
    const { data, error } = await supabase.from("agent_routines")
      .update({ active: !active }).eq("id", id).eq("active", active).select("id").maybeSingle();
    return !error && Boolean(data);
  } catch {
    return false;
  }
}

/** Save morning-record settings through the owner-verified server route.
 *  This explicit save is the only way the record gets enabled/disabled. */
export async function saveMorningRecord(
  botId: string,
  settings: import("@/lib/ceyo/morningRecord").MorningSettings,
): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return false;
    const res = await fetch("/api/bot-profile", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ botId, action: "morningRecord", morning: settings }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** One explicit test record for today, delivered into the bot chat. */
export async function testMorningRecord(botId: string): Promise<string> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return "failed";
    const res = await fetch("/api/bot-profile", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ botId, action: "morningTest" }),
    });
    if (!res.ok) return "failed";
    const json = await res.json().catch(() => null);
    return String(json?.morningTest?.status || "failed");
  } catch {
    return "failed";
  }
}
