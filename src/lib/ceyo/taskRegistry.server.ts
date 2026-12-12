/**
 * Phase 2 — durable task registry + bot updates in the chat.
 *
 * Every action request the SERVER detects (chat, group, Telegram/X — see
 * taskReliability.detectActionRequest) is recorded in agent_jobs before
 * the model runs, so a task exists on record whether or not the model
 * remembers to start one. Tracked records (kind='tracked') are the
 * inline work of one turn; background jobs (kind='background', the
 * existing sliced queue in backgroundJobs.server.ts) execute later.
 * The scheduler only ever executes background jobs — tracked rows are
 * never claimed by a tick.
 *
 * Fail-soft until the Phase 2 SQL lands
 * (docs/sql/20261212-task-reliability-phase2.sql), honestly:
 * - Phase 2 columns present  -> kind/source/priority/progress/tool_log.
 * - No schema at all yet     -> legacy columns only, status 'tracked' /
 *   'tracked_waiting' (the scheduler ignores both; progress lives in the
 *   reply transcript). Registration still happens and is real.
 * - Phase 0/1 applied but Phase 2 not -> the status constraint would
 *   reject 'tracked', so registration is SKIPPED and logged, and callers
 *   get registered:false. Nothing ever claims a record that was not saved.
 */
import {
  botTaskUpdateText,
  detectActionRequest,
  taskLang,
  taskUpdateMessageId,
  type TaskSource,
  type TaskUpdateKind,
  type ToolRecord,
} from "./taskReliability";

type Db = any;
const nowIso = () => new Date().toISOString();

/* ------------------------------------------------------------------ */
/* Schema probes (cached per process, like backgroundSlicingReady)     */
/* ------------------------------------------------------------------ */

let phase2Probe: Promise<boolean> | null = null;
export function taskRegistryReady(db: Db): Promise<boolean> {
  phase2Probe ??= (async () => {
    try {
      const { error } = await db.from("agent_jobs").select("kind,source,priority,progress,tool_log").limit(0);
      if (error) {
        console.warn("[task-registry] phase-2 schema not applied yet (docs/sql/20261212-task-reliability-phase2.sql); tracked tasks use legacy fail-soft mode:", error.message);
        return false;
      }
      return true;
    } catch (error) {
      console.warn("[task-registry] phase-2 probe failed; legacy fail-soft mode", error);
      return false;
    }
  })();
  return phase2Probe;
}
/** Test seam: forget the cached schema probe. */
export function resetTaskRegistryProbe(): void {
  phase2Probe = null;
}

async function slicingApplied(db: Db): Promise<boolean> {
  const { backgroundSlicingReady } = await import("./backgroundJobs.server");
  return backgroundSlicingReady(db);
}

export type RegistryMode = "phase2" | "legacy" | "unavailable";
async function registryMode(db: Db): Promise<RegistryMode> {
  if (await taskRegistryReady(db)) return "phase2";
  // Phase 0/1 without Phase 2: the status CHECK constraint exists and
  // would reject legacy 'tracked' rows — skip rather than lie.
  if (await slicingApplied(db)) return "unavailable";
  return "legacy";
}

/* ------------------------------------------------------------------ */
/* Registration                                                        */
/* ------------------------------------------------------------------ */

export interface TrackedTask {
  registered: boolean;
  jobId?: string;
  mode?: RegistryMode;
  kind?: "quick" | "long" | "background";
  existing?: boolean;
  reason?: "not_action" | "control_message" | "schema_pending" | "save_failed";
}

const ACTIVE_TRACKED = ["running", "waiting_user", "tracked", "tracked_waiting"];

/**
 * Record one detected action request. Returns registered:false (never a
 * fake id) when the message is not an action, is a cancel/resume control
 * message, or the schema state cannot hold the record yet.
 */
export async function registerActionTask(
  db: Db,
  input: {
    userId: string;
    botId: string | null;
    conversationId: string;
    text: string;
    source: TaskSource;
    systemPrompt?: string;
    cursorAt?: string;
  },
): Promise<TrackedTask> {
  const detection = detectActionRequest(input.text);
  if (detection.cancel || detection.resume) return { registered: false, reason: "control_message" };
  if (!detection.isAction) return { registered: false, reason: "not_action" };
  const mode = await registryMode(db).catch(() => "unavailable" as RegistryMode);
  if (mode === "unavailable") {
    console.warn("[task-registry] phase-0/1 schema applied but phase-2 pending; action task NOT registered (apply docs/sql/20261212-task-reliability-phase2.sql)");
    return { registered: false, mode, reason: "schema_pending" };
  }
  const goal = input.text.trim().slice(0, 4000);
  try {
    // The same ask repeated while it is still active joins the record
    // instead of creating a duplicate task.
    const { data: existing } = await db.from("agent_jobs")
      .select("id,status")
      .eq("user_id", input.userId).eq("conversation_id", input.conversationId).eq("goal", goal)
      .in("status", ACTIVE_TRACKED)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (existing) return { registered: true, jobId: existing.id, mode, kind: detection.kind, existing: true };

    const row: Record<string, unknown> = {
      user_id: input.userId,
      conversation_id: input.conversationId,
      bot_id: input.botId,
      goal,
      system_prompt: (input.systemPrompt || "").slice(0, 2000),
      cursor_at: input.cursorAt || nowIso(),
      status: mode === "phase2" ? "running" : "tracked",
    };
    if (mode === "phase2") {
      row.kind = "tracked";
      row.source = input.source;
      row.priority = detection.priority;
      row.progress = { phase: "started", taskKind: detection.kind, source: input.source, startedAt: nowIso() };
      row.tool_log = [];
      row.last_update_at = nowIso();
    }
    const { data, error } = await db.from("agent_jobs").insert(row).select("id").single();
    if (error || !data) {
      console.warn("[task-registry] could not register action task; continuing unregistered:", error?.message);
      return { registered: false, mode, reason: "save_failed" };
    }
    return { registered: true, jobId: data.id, mode, kind: detection.kind };
  } catch (error) {
    console.warn("[task-registry] registration failed; continuing unregistered", error);
    return { registered: false, mode, reason: "save_failed" };
  }
}

/* ------------------------------------------------------------------ */
/* Lifecycle updates                                                   */
/* ------------------------------------------------------------------ */

export interface TrackedTaskUpdate {
  status: "completed" | "failed" | "cancelled" | "waiting_user" | "running";
  result?: string;
  error?: string;
  waitingDetail?: string;
  toolLog?: ToolRecord[];
  progress?: Record<string, unknown>;
}

/** Move a tracked record through its lifecycle. Fail-soft, never throws. */
export async function updateTrackedTask(db: Db, task: TrackedTask, update: TrackedTaskUpdate): Promise<boolean> {
  if (!task.registered || !task.jobId) return false;
  const mode = task.mode ?? (await registryMode(db).catch(() => "unavailable" as RegistryMode));
  const patch: Record<string, unknown> = { updated_at: nowIso() };
  patch.status = mode === "legacy"
    ? update.status === "running" ? "tracked" : update.status === "waiting_user" ? "tracked_waiting" : update.status
    : update.status;
  if (update.result !== undefined) patch.result = update.result.slice(0, 20_000);
  if (update.error !== undefined) patch.error = update.error.slice(0, 1000);
  if (mode === "phase2") {
    if (update.toolLog) patch.tool_log = update.toolLog.slice(-100);
    if (update.waitingDetail !== undefined) patch.waiting_detail = update.waitingDetail || null;
    if (update.progress) patch.progress = update.progress;
    patch.last_update_at = nowIso();
  } else if (update.waitingDetail) {
    // Legacy has no waiting_detail column; the error column carries it.
    patch.error = `waiting:${update.waitingDetail}`.slice(0, 1000);
  }
  try {
    const { error } = await db.from("agent_jobs").update(patch).eq("id", task.jobId);
    if (error) {
      console.warn("[task-registry] tracked task update failed:", error.message);
      return false;
    }
    return true;
  } catch (error) {
    console.warn("[task-registry] tracked task update failed", error);
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Bot updates in the same chat (+ push for the important ones)        */
/* ------------------------------------------------------------------ */

/**
 * Post one short bot update message into the task's own chat. The
 * message id is deterministic per (job, kind, discriminator), so a
 * retried tick can never duplicate it. Push only when asked (waiting /
 * failed / finished moments), never for milestones.
 */
export async function postBotTaskUpdate(
  db: Db,
  job: { id: string; user_id: string; conversation_id: string; bot_id?: string | null; goal?: string } | any,
  kind: TaskUpdateKind,
  opts: { detail?: string; discriminator?: string; push?: boolean; text?: string } = {},
): Promise<boolean> {
  const text = opts.text || botTaskUpdateText(kind, taskLang(job.goal || ""), opts.detail || "");
  const id = taskUpdateMessageId(job.id, kind, opts.discriminator || opts.detail || "");
  try {
    const { error } = await db.from("messages").upsert(
      {
        id,
        user_id: job.user_id,
        conversation_id: job.conversation_id,
        bot_id: job.bot_id ?? null,
        role: "assistant",
        content: text,
        metadata: { fromJob: job.id, taskUpdate: kind, ...(opts.detail ? { waiting: opts.detail } : {}) },
      },
      { onConflict: "id", ignoreDuplicates: true },
    );
    if (error) {
      console.error("[task-registry] bot task update could not be saved:", error.message);
      return false;
    }
    await db.from("conversations").update({ updated_at: nowIso() }).eq("id", job.conversation_id);
    if (opts.push) {
      const { sendPhonePush } = await import("./phonePush.server");
      await sendPhonePush(job.user_id, {
        kind: "message",
        id,
        botName: "Ceyo",
        text,
        path: job.bot_id ? "/?chat=" + encodeURIComponent("bot:" + job.bot_id) : "/",
      }).catch(() => undefined);
    }
    return true;
  } catch (error) {
    console.error("[task-registry] bot task update failed", error);
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* waiting_user / cancel / resume from the user's reply                */
/* ------------------------------------------------------------------ */

export interface TaskControlResult {
  handled: boolean;
  action?: "cancelled" | "resumed" | "answered";
  jobId?: string;
  /** Plain instruction for the model this turn (what already happened). */
  note?: string;
}

/**
 * Deterministic control handling before the model runs: if the user's
 * message cancels or resumes/answers a waiting task in this conversation,
 * the state change happens here — not by model decision. Unknown-effect
 * pauses only resume on an explicit "كمل/continue" (the user reviewed
 * the outcome); ordinary replies never acknowledge them implicitly.
 * Sensitive approvals are NOT decided here: they stay approval cards.
 */
export async function handleTaskControlMessage(
  db: Db,
  input: { userId: string; conversationId: string; text: string; origin?: string },
): Promise<TaskControlResult> {
  const detection = detectActionRequest(input.text);
  try {
    const { data: waiting } = await db.from("agent_jobs")
      .select("id,status,goal,bot_id,error,conversation_id,user_id")
      .eq("user_id", input.userId).eq("conversation_id", input.conversationId)
      .in("status", ["waiting_user", "tracked_waiting"])
      .order("created_at").limit(1).maybeSingle();
    if (!waiting) return { handled: false };
    const job = waiting as Record<string, any>;
    const tracked = job.status === "tracked_waiting";
    const ar = taskLang(input.text) === "ar";

    if (detection.cancel) {
      if (tracked) {
        await db.from("agent_jobs").update({ status: "cancelled", updated_at: nowIso() }).eq("id", job.id);
      } else {
        const { cancelBackgroundJob } = await import("./backgroundJobs.server");
        await cancelBackgroundJob(job.id, input.userId);
      }
      return {
        handled: true,
        action: "cancelled",
        jobId: job.id,
        note: ar
          ? "المستخدم لغى المهمة اللي كانت واقفة مستنية رده، وتم إلغاؤها فعلًا. أكد له بجملة قصيرة إنها وقفت، وما تكملش فيها."
          : "The user cancelled the task that was waiting for their reply, and it has actually been cancelled. Confirm briefly that it stopped; do not continue it.",
      };
    }

    const unknownEffect = String(job.error || "").includes("unknown_effect");
    if (unknownEffect && !detection.resume) return { handled: false };

    if (tracked) {
      // The answer arrived in this turn: the tracked task is running again
      // and this very reply continues it.
      await db.from("agent_jobs")
        .update({ status: (await registryMode(db).catch(() => "legacy")) === "phase2" ? "running" : "tracked", error: null, updated_at: nowIso() })
        .eq("id", job.id);
      return {
        handled: true,
        action: "answered",
        jobId: job.id,
        note: ar
          ? "المستخدم رد على المهمة اللي كانت واقفة مستنياه. كمل من نفس النقطة على أساس رده، وما تبدأش من الأول ولا تكرر اللي تم."
          : "The user answered the task that was waiting for them. Continue from the same point using their answer; do not restart or repeat finished work.",
      };
    }

    const { resumeBackgroundJob } = await import("./backgroundJobs.server");
    const resumed = await resumeBackgroundJob(job.id, input.userId, input.origin);
    if (resumed.status !== "queued") return { handled: false };
    return {
      handled: true,
      action: "resumed",
      jobId: job.id,
      note: ar
        ? "المهمة اللي في الخلفية كانت واقفة مستنية رد المستخدم، ودلوقتي استأنفت فعلًا وهتكمل لوحدها. قوله بجملة قصيرة إنها بتكمل، وما تنفذش نفس الشغل هنا تاني."
        : "The background task was waiting for the user's reply and has now actually resumed on its own. Tell them briefly it is continuing; do not redo the same work here.",
    };
  } catch (error) {
    console.warn("[task-registry] task control handling failed; continuing with the normal turn", error);
    return { handled: false };
  }
}
