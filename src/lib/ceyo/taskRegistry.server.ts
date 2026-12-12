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
  looksLikePrioritizeRequest,
  taskLang,
  taskUpdateMessageId,
  toolLabel,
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
/* waiting_user / cancel / prioritize / resume from the user's reply   */
/* ------------------------------------------------------------------ */

export interface TaskControlResult {
  handled: boolean;
  action?: "cancelled" | "resumed" | "answered" | "prioritized" | "already_running";
  jobId?: string;
  /** True when jobId is a tracked record this turn should adopt + finalize. */
  tracked?: boolean;
  /** Plain instruction for the model this turn (what already happened). */
  note?: string;
}

type ControlJob = Record<string, any>;

const CONTROL_STATUSES = ["waiting_user", "tracked_waiting", "running", "queued", "tracked", "failed"];
const isTrackedJob = (job: ControlJob) =>
  job.kind === "tracked" || job.status === "tracked" || job.status === "tracked_waiting";
const jobTime = (job: ControlJob) => new Date(job.created_at || 0).getTime() || 0;
const newestFirst = (a: ControlJob, b: ControlJob) => jobTime(b) - jobTime(a);

/** "حاول تاني / try again" — the retry offer in every failure message. */
const looksLikeRetryRequest = (text: string) => {
  const t = (text || "").trim();
  return t.length <= 120
    && (/^(?:حاول تاني|حاول مرة تانية|حاول مره تانيه|جرب تاني|عيد المحاولة|كررها)(?:\s|$|[.!؟?،,])/.test(t)
      || /^(?:try again|retry|run it again)\b/i.test(t));
};

/**
 * Candidate jobs for control messages in this conversation, newest
 * first. Rich select (Phase 2 columns) with a legacy fallback so a
 * missing column never breaks cancel/resume.
 */
async function fetchControlJobs(db: Db, userId: string, conversationId: string): Promise<ControlJob[]> {
  const rich = await db.from("agent_jobs")
    .select("id,status,goal,bot_id,error,conversation_id,user_id,kind,priority,created_at,updated_at,tool_log,progress,result,lease_until,attempts,budget_steps,steps_used,deadline_at")
    .eq("user_id", userId).eq("conversation_id", conversationId)
    .in("status", CONTROL_STATUSES)
    .order("created_at", { ascending: false }).limit(20);
  if (!rich.error && Array.isArray(rich.data)) return [...rich.data].sort(newestFirst);
  const legacy = await db.from("agent_jobs")
    .select("id,status,goal,bot_id,error,conversation_id,user_id,created_at,updated_at,result")
    .eq("user_id", userId).eq("conversation_id", conversationId)
    .in("status", CONTROL_STATUSES)
    .order("created_at", { ascending: false }).limit(20);
  if (legacy.error || !Array.isArray(legacy.data)) return [];
  return [...legacy.data].sort(newestFirst);
}

/** Compact, model-facing summary of what a job already did (no raw codes). */
function jobContextNote(job: ControlJob, ar: boolean): string {
  const parts: string[] = [];
  const goal = String(job.goal || "").trim().slice(0, 1000);
  if (goal) parts.push(ar ? `الهدف الأصلي: «${goal}»` : `Original goal: "${goal}"`);
  const log = Array.isArray(job.tool_log) ? (job.tool_log as ToolRecord[]) : [];
  if (log.length) {
    const summary = log.slice(-20)
      .map((r) => `${toolLabel(r.name, ar ? "ar" : "en")}: ${r.status === "ok" && r.evidence !== false ? (ar ? "تم" : "done") : (ar ? "ما تمش" : "not done")}`)
      .join(ar ? "، " : ", ");
    parts.push(ar ? `اللي اتعمل فعلًا قبل كده: ${summary}` : `Already done before: ${summary}`);
  }
  const plan = Array.isArray(job.progress?.plan) ? job.progress.plan
    : Array.isArray(job.checkpoint?.plan) ? job.checkpoint.plan : null;
  if (plan?.length) {
    parts.push((ar ? "الخطة: " : "Plan: ") + plan.slice(0, 20).map((s: unknown) => String(s).slice(0, 160)).join(" | "));
  }
  const prior = String(job.result || "").trim().slice(0, 600);
  if (prior) parts.push(ar ? `آخر نتيجة وصلت لها: ${prior}` : `Last result reached: ${prior}`);
  return parts.join("\n");
}

/** Best-effort checkpoint fetch (plan) for the reopen note; never blocks. */
async function withCheckpoint(db: Db, job: ControlJob): Promise<ControlJob> {
  if (job.checkpoint || Array.isArray(job.progress?.plan)) return job;
  try {
    const { data, error } = await db.from("agent_jobs").select("checkpoint").eq("id", job.id).maybeSingle();
    if (!error && data?.checkpoint) return { ...job, checkpoint: data.checkpoint };
  } catch { /* plan is context, not a blocker */ }
  return job;
}

/**
 * Deterministic control handling before the model runs:
 * - cancel acts on the newest active task — waiting, RUNNING or QUEUED
 *   background work, or a tracked record — not only waiting ones;
 * - "دي الأول" bumps the latest queued background task to the front
 *   (priority only; the mechanics stay silent);
 * - waiting tasks resume/answer as before (unknown-effect pauses only
 *   on an explicit continue; approvals stay approval cards);
 * - "كمل / حاول تاني" deterministically reopens a failed or stale
 *   tracked task (same job) and injects goal + tool-log summary + plan
 *   into the control note; a failed background job reopens as queued
 *   from its checkpoint.
 * The state change happens here — never by model decision.
 */
export async function handleTaskControlMessage(
  db: Db,
  input: { userId: string; conversationId: string; text: string; origin?: string },
): Promise<TaskControlResult> {
  const detection = detectActionRequest(input.text);
  const prioritize = looksLikePrioritizeRequest(input.text);
  const continueAsk = detection.resume || looksLikeRetryRequest(input.text);
  try {
    const jobs = await fetchControlJobs(db, input.userId, input.conversationId);
    if (!jobs.length) return { handled: false };
    const ar = taskLang(input.text) === "ar";
    const waiting = jobs.find((j) => j.status === "waiting_user" || j.status === "tracked_waiting");
    const active = jobs.filter((j) => ["waiting_user", "tracked_waiting", "running", "queued", "tracked"].includes(j.status));

    /* ---- cancel: waiting, running or queued — newest active task ---- */
    if (detection.cancel) {
      const job = active[0];
      if (!job) return { handled: false };
      if (isTrackedJob(job)) {
        await db.from("agent_jobs").update({ status: "cancelled", updated_at: nowIso() }).eq("id", job.id);
        return {
          handled: true, action: "cancelled", jobId: job.id,
          note: ar
            ? "المستخدم لغى المهمة، وتم إلغاؤها فعلًا. أكد له بجملة قصيرة إنها وقفت، وما تكملش فيها."
            : "The user cancelled the task, and it has actually been cancelled. Confirm briefly that it stopped; do not continue it.",
        };
      }
      const { cancelBackgroundJob } = await import("./backgroundJobs.server");
      const result = await cancelBackgroundJob(job.id, input.userId, input.origin);
      const stopping = result.status === "cancelling";
      return {
        handled: true, action: "cancelled", jobId: job.id,
        note: stopping
          ? (ar
            ? "المستخدم طلب يوقف المهمة اللي شغالة، وطلب الإيقاف اتسجل فعلًا وهتقف عند أول نقطة آمنة وهيوصله تأكيد. قوله بجملة قصيرة إنها بتقف، وما تبدأش نفس الشغل من جديد."
            : "The user asked to stop the running task; the stop request is recorded and it will halt at the next safe point with a confirmation. Tell them briefly it is stopping; do not restart the same work.")
          : (ar
            ? "المستخدم لغى المهمة، وتم إلغاؤها فعلًا. أكد له بجملة قصيرة إنها وقفت، وما تكملش فيها."
            : "The user cancelled the task, and it has actually been cancelled. Confirm briefly that it stopped; do not continue it."),
      };
    }

    /* ---- prioritize: latest queued background task goes first ---- */
    if (prioritize) {
      const queued = jobs.filter((j) => j.status === "queued" && !isTrackedJob(j));
      const job = queued[0];
      if (!job) return { handled: false };
      const top = Math.max(0, ...jobs.map((j) => Number(j.priority) || 0));
      const bumped = Math.max(top + 100, 100);
      const { error } = await db.from("agent_jobs")
        .update({ priority: bumped, next_run_at: nowIso(), updated_at: nowIso() })
        .eq("id", job.id).eq("status", "queued");
      if (error) {
        console.warn("[task-registry] prioritize failed; continuing with the normal turn:", error.message);
        return { handled: false };
      }
      return {
        handled: true, action: "prioritized", jobId: job.id,
        note: ar
          ? "تمام، المهمة دي هتتعمل الأول فعلًا. أكد للمستخدم بجملة قصيرة إنها هتتعمل الأول، من غير ما تشرح أي ترتيب أو آلية داخلية."
          : "This task will genuinely be done first. Confirm briefly that it goes first, without explaining any internal ordering or mechanics.",
      };
    }

    /* ---- waiting task: answer / explicit resume (existing behavior) ---- */
    if (waiting) {
      const job = waiting;
      const unknownEffect = String(job.error || "").includes("unknown_effect");
      if (unknownEffect && !detection.resume) return { handled: false };
      if (isTrackedJob(job)) {
        await db.from("agent_jobs")
          .update({ status: (await registryMode(db).catch(() => "legacy")) === "phase2" ? "running" : "tracked", error: null, updated_at: nowIso() })
          .eq("id", job.id);
        const context = jobContextNote(job, ar);
        return {
          handled: true, action: "answered", jobId: job.id, tracked: true,
          note: (ar
            ? "المستخدم رد على المهمة اللي كانت واقفة مستنياه. كمل من نفس النقطة على أساس رده، وما تبدأش من الأول ولا تكرر اللي تم."
            : "The user answered the task that was waiting for them. Continue from the same point using their answer; do not restart or repeat finished work.")
            + (context ? `\n${context}` : ""),
        };
      }
      const { resumeBackgroundJob } = await import("./backgroundJobs.server");
      const resumed = await resumeBackgroundJob(job.id, input.userId, input.origin);
      if (resumed.status !== "queued") return { handled: false };
      return {
        handled: true, action: "resumed", jobId: job.id,
        note: ar
          ? "المهمة اللي في الخلفية كانت واقفة مستنية رد المستخدم، ودلوقتي استأنفت فعلًا وهتكمل لوحدها. قوله بجملة قصيرة إنها بتكمل، وما تنفذش نفس الشغل هنا تاني."
          : "The background task was waiting for the user's reply and has now actually resumed on its own. Tell them briefly it is continuing; do not redo the same work here.",
      };
    }

    /* ---- explicit continue: failed / stale-running tracked task ---- */
    if (continueAsk) {
      const staleMs = 10 * 60_000;
      const isStale = (job: ControlJob) => {
        const lease = job.lease_until ? new Date(job.lease_until).getTime() : NaN;
        if (Number.isFinite(lease)) return lease < Date.now();
        const updated = new Date(job.updated_at || job.created_at || 0).getTime();
        return Number.isFinite(updated) && Date.now() - updated > staleMs;
      };
      const tracked = jobs.find((j) => isTrackedJob(j)
        && (j.status === "failed" || ((j.status === "running" || j.status === "tracked") && isStale(j))));
      if (tracked) {
        const mode = await registryMode(db).catch(() => "legacy" as RegistryMode);
        const patch: Record<string, unknown> = {
          status: mode === "phase2" ? "running" : "tracked",
          error: null,
          updated_at: nowIso(),
        };
        if (mode === "phase2") {
          patch.progress = { ...(tracked.progress && typeof tracked.progress === "object" ? tracked.progress : {}), phase: "resumed", resumedAt: nowIso() };
          patch.last_update_at = nowIso();
        }
        const { error } = await db.from("agent_jobs").update(patch).eq("id", tracked.id);
        if (error) {
          console.warn("[task-registry] reopening tracked task failed:", error.message);
          return { handled: false };
        }
        const context = jobContextNote(await withCheckpoint(db, tracked), ar);
        return {
          handled: true, action: "resumed", jobId: tracked.id, tracked: true,
          note: (ar
            ? "المستخدم قال كمل، والمهمة اللي وقفت/فشلت اتفتحت تاني فعلًا. كملها دلوقتي من نفس النقطة: ما تبدأش من الأول، وما تكررش اللي تم فعلًا، وكمل الناقص بس."
            : "The user said continue, and the stopped/failed task has actually been reopened. Continue it now from the same point: do not restart, do not repeat what already got done, finish only what is missing.")
            + (context ? `\n${context}` : ""),
        };
      }
      const background = jobs.find((j) => !isTrackedJob(j)
        && (j.status === "failed" || (j.status === "running" && isStale(j))));
      if (background) {
        // Reopen the SAME job from its checkpoint. A previously delivered
        // final message (id = job id) is removed so the new result can
        // land; budget/deadline are extended so it does not wrap up at once.
        const patch: Record<string, unknown> = {
          status: "queued", error: null, cancel_requested_at: null,
          lease_until: null, next_run_at: nowIso(), updated_at: nowIso(),
        };
        if (background.status === "failed") {
          patch.attempts = 0;
          patch.notified_at = null;
          patch.deadline_at = new Date(Date.now() + 6 * 3_600_000).toISOString();
          const used = Number(background.steps_used) || 0;
          const budget = Number(background.budget_steps) || 0;
          if (budget && used >= budget) patch.budget_steps = budget + 200;
          await db.from("messages").delete().eq("id", background.id).eq("user_id", input.userId)
            .then(() => undefined, () => undefined);
        }
        let { error } = await db.from("agent_jobs").update(patch).eq("id", background.id);
        if (error) {
          // Legacy schema: retry with only the always-present columns.
          ({ error } = await db.from("agent_jobs")
            .update({ status: "queued", error: null, updated_at: nowIso() }).eq("id", background.id));
        }
        if (error) {
          console.warn("[task-registry] reopening background task failed:", error.message);
          return { handled: false };
        }
        const context = jobContextNote(await withCheckpoint(db, background), ar);
        return {
          handled: true, action: "resumed", jobId: background.id,
          note: (ar
            ? "المستخدم قال كمل، والمهمة اتفتحت تاني فعلًا وهتكمل لوحدها من نفس النقطة. قوله بجملة قصيرة إنها بتكمل، وما تنفذش نفس الشغل هنا تاني."
            : "The user said continue, and the task has actually been reopened and will continue on its own from the same point. Tell them briefly it is continuing; do not redo the same work here.")
            + (context ? `\n${context}` : ""),
        };
      }
      const running = active.find((j) => j.status === "running" || j.status === "queued" || j.status === "tracked");
      if (running) {
        return {
          handled: true, action: "already_running", jobId: running.id,
          note: ar
            ? "المهمة دي شغالة فعلًا دلوقتي ومش واقفة. أكد للمستخدم بجملة قصيرة إنها شغالة وهتوصله النتيجة أول ما تخلص، وما تبدأهاش من جديد."
            : "This task is already genuinely running, not stopped. Confirm briefly that it is underway and the result will arrive when ready; do not start it again.",
        };
      }
    }

    return { handled: false };
  } catch (error) {
    console.warn("[task-registry] task control handling failed; continuing with the normal turn", error);
    return { handled: false };
  }
}
