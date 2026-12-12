/** Free built-in background jobs (replaces Inngest).
 *
 * A job is a persisted agent_jobs row. With the slicing schema applied
 * (checkpoint/lease/effects columns + agent_job_effects, requested from
 * Lovable — see ~/workspace/ceyo-longtasks-lovable-request.md), a job is a
 * queue of bounded execution slices on the same scheduler: each tick claims
 * the job with a lease, runs one slice (~4 minutes / 15 steps), saves a
 * checkpoint, and the next tick resumes exactly there. Effectful tools are
 * ledgered in agent_job_effects so a resume never repeats an external
 * action; an unknown outcome pauses the job as waiting_user instead of
 * guessing. Defaults: 200 steps total, 6-hour deadline, one RUNNING job
 * per user with later asks queued behind it (priority, then FIFO — never
 * swallowed), user cancellation with a chat confirmation, bot updates in
 * the same chat (queued/started/milestone/waiting/failed/cancelled), and
 * completion notice by chat message + push + email (voice call only when
 * the user opted in). Terminal failures are explicit in chat + push.
 *
 * Until that schema lands, everything degrades fail-soft to the previous
 * behavior: one claimed run (40 steps / 8 minutes), delivered once with the
 * job id as the message id, interrupted work marked failed for review.
 * Nothing here needs a new worker: the signed self-trigger starts the first
 * slice and chains the next, and the scheduled routines endpoint is the
 * backstop that picks up anything queued, expired or waiting on a reply. */
import { runAgentLoop, runAgentLoopSlice, normalizeLoopCheckpoint, type LoopCheckpoint, type LoopEvent, type LoopSliceOutcome } from "./agentLoop.server";
import { needsBrowserLogin } from "./taskOutcome";
import { JOB_SILENCE_LIMIT_MS } from "./jobHealth";
import { schedulerSecret } from "./runtimeCredentials.server";
import { startJobHeartbeat } from "./jobHeartbeat";
import { disabledTools } from "./botSkills";
import { botTaskUpdateText, compareQueuedTasks, completionGate, detectActionRequest, isGateReplacedText, ledgerReport, taskLang, toolLedgerFromEvents, type ToolRecord } from "./taskReliability";
import { postBotTaskUpdate, taskRegistryReady } from "./taskRegistry.server";

export const JOB_SLICE_MAX_STEPS = 15;
export const JOB_SLICE_DEADLINE_MS = 4 * 60_000;
export const JOB_BUDGET_STEPS = 200;
export const JOB_DEADLINE_MS = 6 * 3_600_000;
export const JOB_LEASE_MS = 10 * 60_000;
export const JOB_MAX_ATTEMPTS = 3;
const TICK_JOB_LIMIT = 3;
const ACTIVE_STATUSES = ["queued", "running", "waiting_user"];

type Db = any;
type JobRow = Record<string, any>;
/** Checkpoint column payload: loop state plus delivery bookkeeping. */
type StoredCheckpoint = LoopCheckpoint & {
  transcript?: LoopEvent[];
  quotaNotified?: boolean;
  /** Phase 2 milestone bookkeeping: bot updates already sent for this job. */
  taskProgress?: { lastMilestonePlanDone?: number; lastMilestoneStepBucket?: number };
};

async function adminDb(): Promise<Db> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as Db;
}

export async function backgroundReady(): Promise<boolean> {
  return Boolean(await schedulerSecret());
}

/**
 * Whether the slicing schema is live. Probed once per process, fail-soft:
 * a missing column/table (Lovable request not applied yet) means legacy
 * single-run behavior, never a broken tick.
 */
let slicingProbe: Promise<boolean> | null = null;
export function backgroundSlicingReady(db?: Db): Promise<boolean> {
  slicingProbe ??= (async () => {
    try {
      const client = db ?? (await adminDb());
      const cols = await client.from("agent_jobs").select("checkpoint,lease_until,next_run_at").limit(0);
      if (cols.error) {
        console.warn("[background-jobs] task-slice schema not applied yet (docs/sql/20261212-task-slices-agent-plans.sql); running legacy single-run mode:", cols.error.message);
        return false;
      }
      const effects = await client.from("agent_job_effects").select("id").limit(0);
      if (effects.error) console.warn("[background-jobs] agent_job_effects missing; running legacy single-run mode:", effects.error.message);
      return !effects.error;
    } catch (error) {
      console.warn("[background-jobs] slice schema probe failed; running legacy single-run mode", error);
      return false;
    }
  })();
  return slicingProbe;
}
/** Test seam: forget the cached schema probe. */
export function resetBackgroundSlicingProbe(): void {
  slicingProbe = null;
}

const isArabic = (text: string) => /[\u0600-\u06FF]/.test(text);
/** Tracked inline records (kind='tracked') are registry rows, never jobs. */
const isBackgroundRow = (row: JobRow) => !row.kind || row.kind === "background";
const nowIso = () => new Date().toISOString();

async function triggerJob(origin: string | undefined, jobId: string): Promise<void> {
  if (!origin) return;
  const secret = await schedulerSecret().catch(() => null);
  if (!secret) return;
  // Fire the signed trigger; if it is lost, the scheduler tick picks the job up.
  void fetch(`${origin}/api/public/ceyo-jobs`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify({ jobId }),
  }).catch(() => undefined);
}

/** Chat message + push for a job that paused for the user (once per pause). */
async function notifyWaiting(db: Db, job: JobRow, detail: string): Promise<void> {
  await postBotTaskUpdate(db, job, "waiting", { detail, push: true });
}

/** Completion notice: push + email always, voice call only on opt-in. */
async function notifyCompleted(db: Db, job: JobRow, text: string): Promise<void> {
  const { data: bot } = job.bot_id ? await db.from("bots").select("name").eq("id", job.bot_id).maybeSingle() : { data: null };
  const { sendPhonePush } = await import("./phonePush.server");
  await sendPhonePush(job.user_id, { kind: "message", id: job.id, botName: bot?.name || "Ceyo", text, path: job.bot_id ? "/?chat=" + encodeURIComponent("bot:" + job.bot_id) : "/" }).catch(() => undefined);
  try {
    const { data: authUser } = await db.auth.admin.getUserById(job.user_id);
    const email = authUser?.user?.email;
    if (email) {
      const ar = isArabic(job.goal || "");
      const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
      await sendTemplateEmail("task_completed", email, {
        idempotencyKey: `job-${job.id}`,
        templateData: {
          eyebrow: ar ? "المهمة خلصت" : "Task finished",
          title: ar ? "نتيجة مهمتك جاهزة" : "Your task result is ready",
          message: text.slice(0, 600),
          actionLabel: ar ? "شوف النتيجة" : "View result",
        },
      });
    }
  } catch (error) {
    console.error("Task completion email could not be sent", error);
  }
  if (job.notify_call === true) {
    const { error: callError } = await db.from("agent_calls").upsert({ id: job.id, user_id: job.user_id, bot_id: job.bot_id, conversation_id: job.conversation_id, kind: "voice", status: "ringing", reason: `You finished the task the user gave you: "${String(job.goal).slice(0, 200)}". Tell them it's done and summarize the result briefly: ${text.slice(0, 900)}` }, { onConflict: "id", ignoreDuplicates: true });
    if (callError) console.error("Task finished, but its completion call could not be saved");
  }
}

/**
 * Deliver the final answer once and claim the completion notice.
 * status "failed" is the honest budget/deadline ending: the user still
 * gets the partial result + ledger report in the chat, with a push —
 * never a silent hang and never a fake "completed".
 */
async function deliverFinal(db: Db, job: JobRow, text: string, transcript: LoopEvent[], providerInfo?: { provider: string; model: string }, status: "completed" | "failed" = "completed", origin?: string, opts: { error?: string; taskUpdate?: string } = {}): Promise<boolean> {
  const { error } = await db.from("messages").upsert(
    { id: job.id, user_id: job.user_id, conversation_id: job.conversation_id, bot_id: job.bot_id, role: "assistant", content: text, metadata: { fromJob: job.id, transcript: transcript as never, taskUpdate: opts.taskUpdate ?? (status === "completed" ? "completed" : "completed_partial"), ...(providerInfo ? { provider: providerInfo.provider, model: providerInfo.model } : {}) } },
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (error) throw new Error(error.message);
  const { data: claimed, error: stateError } = await db.from("agent_jobs")
    .update({ status, result: text, error: status === "failed" ? (opts.error ?? "budget_exhausted") : null, lease_until: null, notified_at: nowIso(), updated_at: nowIso() })
    .eq("id", job.id).eq("status", "running").is("notified_at", null).select("id").maybeSingle();
  if (stateError) throw new Error("Could not save task completion");
  await db.from("conversations").update({ updated_at: nowIso() }).eq("id", job.conversation_id);
  if (claimed && status === "completed") await notifyCompleted(db, job, text);
  if (claimed && status === "failed") {
    const { sendPhonePush } = await import("./phonePush.server");
    await sendPhonePush(job.user_id, { kind: "message", id: job.id, botName: "Ceyo", text: text.slice(0, 600), path: job.bot_id ? "/?chat=" + encodeURIComponent("bot:" + job.bot_id) : "/" }).catch(() => undefined);
  }
  if (claimed) await promoteNextQueued(db, job.user_id, origin);
  return Boolean(claimed);
}

/**
 * A terminal job frees the user's slot: start the next queued task
 * (priority, then FIFO) instead of leaving it for the scheduler tick.
 * The tick remains the backstop when no origin is known here.
 */
async function promoteNextQueued(db: Db, userId: string, origin?: string): Promise<void> {
  try {
    const { data: activeRows } = await db.from("agent_jobs").select("id,kind")
      .eq("user_id", userId).in("status", ["running", "waiting_user"]).limit(10);
    if ((activeRows || []).some(isBackgroundRow)) return;
    const { data: queued } = await db.from("agent_jobs").select("id,priority,created_at,kind")
      .eq("user_id", userId).eq("status", "queued").is("cancel_requested_at", null).limit(20);
    const next = [...(queued || [])].filter(isBackgroundRow).sort(compareQueuedTasks)[0];
    if (!next) return;
    await db.from("agent_jobs").update({ next_run_at: nowIso(), updated_at: nowIso() }).eq("id", next.id).eq("status", "queued");
    if (origin) await triggerJob(origin, next.id);
  } catch (error) {
    console.warn("[background-jobs] promoting the next queued task failed; scheduler tick will pick it up", error);
  }
}

function cappedTranscript(events: LoopEvent[]): LoopEvent[] {
  return events.slice(-150).map((event) => {
    const part = (event as { part?: { result?: unknown } }).part;
    if (part && typeof part.result === "string" && part.result.length > 1_500) {
      return { ...event, part: { ...part, result: part.result.slice(0, 1_500) } } as LoopEvent;
    }
    return event;
  });
}


/**
 * Completion-gate verdict for a finished background answer. The loop
 * already gates with its full ledger; here we (a) recognise the gate's
 * no-evidence replacement text and (b) re-check semantically against
 * the transcript ledger (JSON failures / approval cards the loop's
 * status-only ledger cannot see). Blocked = deliver as FAILED with the
 * honest note, never completed, and no finished notice (no completion
 * email/call/done push). An empty ledger trusts the loop's own gate.
 */
function gateBackgroundFinal(job: JobRow, text: string, transcript: LoopEvent[], outcomeLedger?: ToolRecord[]): { blocked: boolean; text: string } {
  const lang = taskLang(job.goal || "");
  if (isGateReplacedText(text)) return { blocked: true, text };
  const ledger = toolLedgerFromEvents(transcript as never);
  const effective = ledger.length ? ledger : (outcomeLedger ?? []);
  if (!effective.length) return { blocked: false, text };
  const gate = completionGate({ text, ledger: effective, actionAsk: true, lang });
  if (!gate.allowed) return { blocked: true, text: gate.text };
  return { blocked: false, text: gate.text };
}

/** One slice of a claimed job; the job row must already be ours (running). */
async function runJobSlice(db: Db, job: JobRow, origin?: string): Promise<string> {
  const stored = (job.checkpoint && typeof job.checkpoint === "object" ? job.checkpoint : null) as StoredCheckpoint | null;
  const resume = normalizeLoopCheckpoint(stored);
  const budgetSteps = Number.isFinite(job.budget_steps) && job.budget_steps > 0 ? Number(job.budget_steps) : JOB_BUDGET_STEPS;
  const deadlineAt = job.deadline_at ? new Date(job.deadline_at).getTime() : new Date(job.created_at).getTime() + JOB_DEADLINE_MS;
  const stepsUsed = resume?.stepsUsed ?? (Number.isFinite(job.steps_used) ? Number(job.steps_used) : 0);
  const wrapUp = stepsUsed >= budgetSteps || Date.now() >= deadlineAt;
  const sliceSteps = wrapUp ? 2 : Math.max(1, Math.min(JOB_SLICE_MAX_STEPS, budgetSteps - stepsUsed));

  let cursor = job.cursor_at;
  const poll = async () => {
    const { data } = await db.from("messages").select("content,created_at").eq("conversation_id", job.conversation_id).eq("user_id", job.user_id).eq("role", "user").gt("created_at", cursor).order("created_at").limit(200);
    if (data?.length) cursor = data[data.length - 1].created_at;
    return (data || []).map((m: { content: string }) => m.content);
  };
  let cancelCheckedAt = 0;
  let cancelSeen = false;
  const shouldStop = async (): Promise<"cancel" | null> => {
    if (cancelSeen) return "cancel";
    if (Date.now() - cancelCheckedAt < 5_000) return null;
    cancelCheckedAt = Date.now();
    const { data } = await db.from("agent_jobs").select("cancel_requested_at").eq("id", job.id).maybeSingle();
    if (data?.cancel_requested_at) { cancelSeen = true; return "cancel"; }
    return null;
  };
  const saveCheckpoint = async (checkpoint: LoopCheckpoint, transcript: LoopEvent[], extra: Partial<StoredCheckpoint> = {}): Promise<boolean> => {
    const payload: StoredCheckpoint = { ...checkpoint, transcript: cappedTranscript(transcript), quotaNotified: stored?.quotaNotified, ...extra };
    const { error } = await db.from("agent_jobs").update({
      checkpoint: payload, steps_used: checkpoint.stepsUsed, cursor_at: cursor,
      lease_until: new Date(Date.now() + JOB_LEASE_MS).toISOString(), updated_at: nowIso(),
    }).eq("id", job.id).eq("status", "running");
    if (error) { console.error("Background checkpoint could not be saved"); return false; }
    return true;
  };
  const stopHeartbeat = startJobHeartbeat(async () => {
    const { error } = await db.from("agent_jobs").update({ updated_at: nowIso(), lease_until: new Date(Date.now() + JOB_LEASE_MS).toISOString() }).eq("id", job.id).eq("status", "running");
    if (error) throw new Error("Could not save task heartbeat");
  }, () => console.error("Could not save task heartbeat"));

  const transcript: LoopEvent[] = [...(stored?.transcript ?? [])];
  // Bot update at actual start — only when the live reply did not already
  // cover it: a job that waited in the queue (or was created outside a
  // live turn) announces itself in the chat when it really begins.
  // Deterministic message id: a retried slice never repeats it.
  if (stepsUsed === 0 && Date.now() - new Date(job.created_at).getTime() > 90_000) {
    await postBotTaskUpdate(db, job, "started");
  }
  const signal = AbortSignal.timeout(JOB_SLICE_DEADLINE_MS + 8 * 60_000);
  try {
    const [{ workspaceTools }, { data: bot }, { data: profile }] = await Promise.all([
      import("./workspaceTools.server"),
      job.bot_id ? db.from("bots").select("name,look").eq("id", job.bot_id).maybeSingle() : Promise.resolve({ data: null }),
      db.from("profiles").select("primary_bot_id").eq("id", job.user_id).maybeSingle(),
    ]);
    const emit = (event: LoopEvent) => { if (event.type !== "agent.reasoning") transcript.push(event); };
    const tools = workspaceTools({
      db, userId: job.user_id, botId: job.bot_id, conversationId: job.conversation_id,
      primary: Boolean(job.bot_id) && profile?.primary_bot_id === job.bot_id,
      emit, signal, poll, origin, background: true,
    });
    // Nested loops break slice accounting; auth.uid() RPCs cannot run under
    // the service-role client. Everything else matches interactive chat.
    const disabled = new Set<string>([...(disabledTools(bot?.look) ?? []), "delegate_to_bot", "message_person", "create_team", "create_bot_group"]);
    const outcome = await runAgentLoopSlice(
      job.system_prompt + "\nYou are completing a background task the user asked for. It runs in parts and your progress is saved between parts, so keep working until the goal is delivered; use update_plan for multi-part work. Only perform account actions explicitly authorized in the user's goal. If sign-in, approval or the user's answer is required, the task pauses and the user is notified — never claim completion instead. Export produced files before finishing.",
      [{ role: "user", content: job.goal }],
      emit, signal, poll,
      {
        usageOwner: job.user_id, botId: job.bot_id, conversationId: job.conversation_id,
        disabledTools: disabled, chatModel: true, extras: tools, planDb: db,
        deadlineMs: JOB_SLICE_DEADLINE_MS + 8 * 60_000,
        slice: {
          maxSteps: sliceSteps,
          deadlineMs: JOB_SLICE_DEADLINE_MS,
          resume,
          wrapUp,
          resumeNote: wrapUp
            ? "This background task reached its step/time budget. Deliver the final answer now with everything you have, clearly marking anything unfinished. Do not start new work."
            : `Background task progress: ${stepsUsed} of up to ${budgetSteps} steps used. Continue from where you stopped; never repeat an action that already succeeded.`,
          onCheckpoint: async (checkpoint) => { await saveCheckpoint(checkpoint, transcript); },
          shouldStop,
          effects: {
            check: async (fingerprint) => {
              const { data } = await db.from("agent_job_effects").select("status,result").eq("job_id", job.id).eq("fingerprint", fingerprint).maybeSingle();
              if (!data) return null;
              if (data.status === "done") return { status: "done", result: String(data.result ?? "") };
              // The user reviewed this unknown outcome and resumed: never
              // repeat it blind, but let the task verify state and move on.
              if (data.status === "acknowledged") return { status: "done", result: "[The user reviewed this step: it may already have happened. Verify the current state yourself before repeating anything.]" };
              return { status: "unknown" };
            },
            start: async (fingerprint, toolName) => {
              await db.from("agent_job_effects").insert({ job_id: job.id, fingerprint, tool_name: toolName, status: "started" });
            },
            done: async (fingerprint, result) => {
              await db.from("agent_job_effects").update({ status: "done", result, updated_at: nowIso() }).eq("job_id", job.id).eq("fingerprint", fingerprint);
            },
          },
        },
      },
    );

    if (outcome.done) {
      const text = outcome.text.trim();
      if (!text) throw new Error("No completed answer");
      const gated = gateBackgroundFinal(job, text, transcript, outcome.toolLedger);
      if (gated.blocked) {
        await deliverFinal(db, job, gated.text, cappedTranscript(transcript), outcome.provider ? { provider: outcome.provider, model: outcome.model ?? "" } : undefined, "failed", origin, { error: "completion_gate_no_evidence", taskUpdate: "failed" });
        return "failed";
      }
      await deliverFinal(db, job, gated.text, cappedTranscript(transcript), outcome.provider ? { provider: outcome.provider, model: outcome.model ?? "" } : undefined, "completed", origin);
      return "completed";
    }
    const paused = outcome as Extract<LoopSliceOutcome, { done: false }>;

    // Milestone update from the bot, only on real progress: a plan item
    // newly marked done, or a coarse step bucket crossed on a long job.
    // Deterministic ids keep retries from repeating the message.
    const planDone = paused.checkpoint.plan.filter((step) => /^\s*\[x\]/i.test(step)).length;
    const stepBucket = Math.floor(paused.stepsUsed / 50);
    const prevProgress = stored?.taskProgress ?? {};
    const milestone = paused.reason === "slice" && (
      planDone > (prevProgress.lastMilestonePlanDone ?? 0)
      || (stepBucket > 0 && stepBucket > (prevProgress.lastMilestoneStepBucket ?? 0))
    );
    if (milestone) {
      await postBotTaskUpdate(db, job, "milestone", { discriminator: `plan-${planDone}-steps-${stepBucket}` });
    }
    const saved = await saveCheckpoint(paused.checkpoint, transcript, {
      ...(paused.reason === "quota" ? { quotaNotified: true } : {}),
      taskProgress: {
        lastMilestonePlanDone: Math.max(planDone, prevProgress.lastMilestonePlanDone ?? 0),
        lastMilestoneStepBucket: Math.max(stepBucket, prevProgress.lastMilestoneStepBucket ?? 0),
      },
    });
    if (paused.reason === "cancelled") {
      const { data: moved } = await db.from("agent_jobs").update({ status: "cancelled", lease_until: null, updated_at: nowIso() }).eq("id", job.id).eq("status", "running").select("id").maybeSingle();
      if (moved) {
        await postBotTaskUpdate(db, job, "cancelled");
        await promoteNextQueued(db, job.user_id, origin);
      }
      return "cancelled";
    }
    if (paused.reason === "waiting_user") {
      const { data: moved } = await db.from("agent_jobs")
        .update({ status: "waiting_user", error: `waiting:${paused.detail || "user"}`, lease_until: null, updated_at: nowIso() })
        .eq("id", job.id).eq("status", "running").select("id").maybeSingle();
      if (moved) await notifyWaiting(db, job, paused.detail || "user");
      return "waiting_user";
    }
    if (paused.reason === "quota") {
      const tomorrow = new Date(); tomorrow.setUTCHours(24, 5, 0, 0);
      await db.from("agent_jobs").update({ status: "queued", next_run_at: tomorrow.toISOString(), lease_until: null, updated_at: nowIso() }).eq("id", job.id).eq("status", "running");
      if (!stored?.quotaNotified) {
        await postBotTaskUpdate(db, job, "waiting", { detail: "quota", push: true });
      }
      return "quota_paused";
    }
    // Plain slice boundary. A wrap-up slice that still did not finish
    // delivers what it has instead of slicing forever.
    if (wrapUp) {
      // Budget/deadline ending: honest report from the tool ledger (what
      // actually ran), never a fake completion and never a hang.
      const partial = paused.checkpoint.answer.trim();
      const lang = taskLang(job.goal || "");
      const ledger = paused.checkpoint.toolLedger?.length ? paused.checkpoint.toolLedger : toolLedgerFromEvents(transcript);
      const text = [partial, ledgerReport(ledger, lang), botTaskUpdateText("completed_partial", lang)]
        .filter(Boolean).join("\n\n");
      await deliverFinal(db, job, text, cappedTranscript(transcript), paused.provider ? { provider: paused.provider, model: paused.model ?? "" } : undefined, "failed", origin);
      return "completed_partial";
    }
    await db.from("agent_jobs").update({ status: "queued", next_run_at: nowIso(), lease_until: null, updated_at: nowIso() }).eq("id", job.id).eq("status", "running");
    // Chain the next slice immediately when progress is safely checkpointed;
    // the scheduler tick remains the backstop if this trigger is lost.
    if (saved) await triggerJob(origin, job.id);
    return "slice_done";
  } catch (error) {
    // Every model source is down: never fail the task for that. Requeue
    // for the soonest breaker expiry (bounded), tell the user plainly via
    // the bot's own update, and do not burn a retry attempt.
    const { isAllProvidersDown } = await import("./providerFailover");
    if (isAllProvidersDown(error)) {
      const delayMs = Math.min(30 * 60_000, Math.max(60_000, error.retryAfterMs ?? 5 * 60_000));
      const { data: moved } = await db.from("agent_jobs").update({
        status: "queued", next_run_at: new Date(Date.now() + delayMs).toISOString(),
        lease_until: null, error: "waiting:providers_down", updated_at: nowIso(),
      }).eq("id", job.id).eq("status", "running").select("id").maybeSingle();
      if (moved) await postBotTaskUpdate(db, job, "waiting", { detail: "quota", push: true });
      return "retry_queued";
    }
    const attempts = (Number.isFinite(job.attempts) ? Number(job.attempts) : 0) + 1;
    const { count: unknownEffects } = await db.from("agent_job_effects")
      .select("id", { count: "exact", head: true }).eq("job_id", job.id).eq("status", "started");
    if (!unknownEffects && attempts <= JOB_MAX_ATTEMPTS) {
      const backoffMs = Math.min(30, 2 ** attempts) * 60_000;
      await db.from("agent_jobs").update({
        status: "queued", attempts, next_run_at: new Date(Date.now() + backoffMs).toISOString(),
        lease_until: null, error: "Task interrupted; retrying automatically.", updated_at: nowIso(),
      }).eq("id", job.id).eq("status", "running");
      return "retry_queued";
    }
    if (!unknownEffects) {
      // Attempts exhausted with no unknown side effect: terminal failure,
      // told to the user explicitly in the chat + push, in plain words,
      // with a retry offer. Never a silent failure, never a fake wait.
      const detail = error instanceof Error ? error.message : String(error);
      const { data: moved } = await db.from("agent_jobs").update({
        status: "failed", attempts, error: detail.slice(0, 500), lease_until: null, updated_at: nowIso(),
      }).eq("id", job.id).eq("status", "running").select("id").maybeSingle();
      if (moved) {
        await postBotTaskUpdate(db, job, "failed", { detail, push: true });
        await promoteNextQueued(db, job.user_id, origin);
      }
      console.error("Background slice failed terminally", error);
      return "failed";
    }
    const { data: moved } = await db.from("agent_jobs").update({
      status: "waiting_user", attempts, error: "waiting:unknown_effect", lease_until: null, updated_at: nowIso(),
    }).eq("id", job.id).eq("status", "running").select("id").maybeSingle();
    if (moved) await notifyWaiting(db, job, "unknown_effect");
    console.error("Background slice failed", error);
    return "waiting_user";
  } finally {
    await stopHeartbeat();
  }
}

/** Claim one due job (queued, due, not cancelled) and run its next slice. */
async function runSlicedJob(db: Db, jobId: string, origin?: string): Promise<string> {
  const now = nowIso();
  // Queue discipline: one background task runs per user; later asks wait
  // in line (priority, then FIFO) instead of being swallowed or running
  // over the first. Enforced here so a direct trigger cannot jump it.
  const { data: self } = await db.from("agent_jobs").select("id,user_id,status,priority,created_at,kind").eq("id", jobId).maybeSingle();
  if (!self || self.status !== "queued" || !isBackgroundRow(self)) return "skipped";
  const { data: siblings } = await db.from("agent_jobs")
    .select("id,status,priority,created_at,kind,cancel_requested_at")
    .eq("user_id", self.user_id).in("status", ACTIVE_STATUSES).limit(20);
  const others = (siblings || []).filter((row: JobRow) => row.id !== jobId && isBackgroundRow(row) && !row.cancel_requested_at);
  if (others.some((row: JobRow) => row.status === "running" || row.status === "waiting_user")) return "queued_behind";
  if (others.some((row: JobRow) => row.status === "queued" && compareQueuedTasks(row, self) < 0)) return "queued_behind";
  const { data: job, error } = await db.from("agent_jobs")
    .update({ status: "running", lease_until: new Date(Date.now() + JOB_LEASE_MS).toISOString(), updated_at: now })
    .eq("id", jobId).eq("status", "queued").is("cancel_requested_at", null)
    .or(`next_run_at.is.null,next_run_at.lte.${now}`)
    .select("*").maybeSingle();
  if (error) throw new Error("Could not claim background task");
  if (!job) return "skipped";
  if (!job.deadline_at) {
    job.deadline_at = new Date(new Date(job.created_at).getTime() + JOB_DEADLINE_MS).toISOString();
    await db.from("agent_jobs").update({ deadline_at: job.deadline_at }).eq("id", job.id);
  }
  return runJobSlice(db, job, origin);
}

/** Legacy single run, used until the slicing schema is applied. */
async function runJobLegacy(db: Db, jobId: string): Promise<string> {
  const { data: job, error: claimError } = await db
    .from("agent_jobs")
    .update({ status: "running" })
    .eq("id", jobId)
    .eq("status", "queued")
    .select("*")
    .maybeSingle();
  if (claimError) throw new Error("Could not claim background task");
  if (!job) return "skipped";
  let cursor = job.cursor_at;
  const poll = async () => {
    const { data } = await db.from("messages").select("content,created_at").eq("conversation_id", job.conversation_id).eq("user_id", job.user_id).eq("role", "user").gt("created_at", cursor).order("created_at").limit(200);
    if (data?.length) cursor = data[data.length - 1].created_at;
    return (data || []).map((m: { content: string }) => m.content);
  };
  const stopHeartbeat = startJobHeartbeat(async () => {
    const { error } = await db.from("agent_jobs").update({ updated_at: nowIso() }).eq("id", job.id).eq("status", "running");
    if (error) throw new Error("Could not save task heartbeat");
  }, () => console.error("Could not save task heartbeat"));
  try {
    const transcript: LoopEvent[] = [];
    let providerInfo: { provider: string; model: string } | undefined;
    const text = await runAgentLoop(
      job.system_prompt + "\nComplete this background task and export produced files. Only perform account actions explicitly authorized in the user's goal. If login is required, hand off and stop. No workspace or integration API actions are available; do not claim them.",
      [{ role: "user", content: job.goal }], (event) => { if (event.type !== "agent.reasoning") transcript.push(event); }, AbortSignal.timeout(8 * 60000), poll, { usageOwner: job.user_id, botId: job.bot_id, maxSteps: 40, onProvider: (info) => { providerInfo = info; } },
    );
    const waiting = needsBrowserLogin(transcript);
    if (!text.trim() && !waiting) throw new Error("No completed answer");
    // Same completion gate as sliced mode: a no-evidence claim delivers
    // as failed with the honest note — no finished push/call below.
    const gated = waiting ? { blocked: false, text } : gateBackgroundFinal(job, text, transcript);
    const finalText = gated.text;
    const { error } = await db.from("messages").upsert(
      { id: job.id, user_id: job.user_id, conversation_id: job.conversation_id, bot_id: job.bot_id, role: "assistant", content: finalText, metadata: { fromJob: job.id, transcript: transcript as never, ...(providerInfo ? { provider: providerInfo.provider, model: providerInfo.model } : {}) } },
      { onConflict: "id", ignoreDuplicates: true },
    );
    if (error) throw new Error(error.message);
    const failed = waiting || gated.blocked;
    const { error: stateError } = await db.from("agent_jobs").update({ status: failed ? "failed" : "completed", result: finalText, error: waiting ? "Sign-in required; send the task again after login" : gated.blocked ? "completion_gate_no_evidence" : null }).eq("id", job.id).eq("status", "running");
    if (stateError) throw new Error("Could not save task completion");
    await db.from("conversations").update({ updated_at: nowIso() }).eq("id", job.conversation_id);
    if (waiting) return "login_required";
    if (gated.blocked) {
      const { sendPhonePush } = await import("./phonePush.server");
      await sendPhonePush(job.user_id, { kind: "message", id: job.id, botName: "Ceyo", text: finalText.slice(0, 600), path: job.bot_id ? "/?chat=" + encodeURIComponent("bot:" + job.bot_id) : "/" }).catch(() => undefined);
      return "failed";
    }
    // Reach the phone even when the app is closed; the in-app watcher covers open sessions.
    const { data: bot } = job.bot_id ? await db.from("bots").select("name").eq("id", job.bot_id).maybeSingle() : { data: null };
    const { sendPhonePush } = await import("./phonePush.server");
    await sendPhonePush(job.user_id, { kind: "message", id: job.id, botName: bot?.name || "Ceyo", text: finalText, path: job.bot_id ? "/?chat=" + encodeURIComponent("bot:" + job.bot_id) : "/" });
    // Ring the user the moment the task is done; the bot opens the call with the result.
    const { error: callError } = await db.from("agent_calls").upsert({ id: job.id, user_id: job.user_id, bot_id: job.bot_id, conversation_id: job.conversation_id, kind: "voice", status: "ringing", reason: `You finished the task the user gave you: "${job.goal.slice(0, 200)}". Tell them it's done and summarize the result briefly: ${finalText.slice(0, 900)}` }, { onConflict: "id", ignoreDuplicates: true });
    if (callError) console.error("Task finished, but its completion call could not be saved");
    return "completed";
  } catch (e) {
    const { data: moved, error: failureError } = await db.from("agent_jobs").update({ status: "failed", error: "Task stopped. Review its result before trying again." }).eq("id", job.id).eq("status", "running").select("id").maybeSingle();
    if (failureError) console.error("Could not save background failure");
    // Explicit failure in the chat + push, plain words, retry offer —
    // legacy mode included. No silent failures anywhere.
    if (moved) await postBotTaskUpdate(db, job, "failed", { detail: e instanceof Error ? e.message : String(e), push: true });
    throw e;
  } finally {
    await stopHeartbeat();
  }
}

export async function runJob(jobId: string, origin?: string): Promise<string> {
  if (!/^[a-f0-9-]{36}$/i.test(jobId)) throw new Error("Invalid job");
  const db = await adminDb();
  return (await backgroundSlicingReady(db)) ? runSlicedJob(db, jobId, origin) : runJobLegacy(db, jobId);
}

/**
 * Scheduler tick for background jobs: recover expired leases (resume from
 * checkpoint; unknown effects pause for the user), honour cancellations,
 * resume waiting jobs the user replied to, then run one slice each for up
 * to TICK_JOB_LIMIT due jobs (one per user) concurrently.
 */
export async function runDueJobs(origin?: string): Promise<{ id: string; status: string }[]> {
  const db = await adminDb();
  if (!(await backgroundSlicingReady(db))) {
    // Never blindly replay abandoned work: an external side effect may have happened.
    const expired = new Date(Date.now() - JOB_SILENCE_LIMIT_MS).toISOString();
    const { error: recoveryError } = await db.from("agent_jobs").update({ status: "failed", error: "Task interrupted. Review any delivered result before starting it again." }).eq("status", "running").lt("updated_at", expired);
    if (recoveryError) throw new Error("Could not recover interrupted tasks");
    const before = new Date(Date.now() - 60_000).toISOString();
    const { data, error: queueError } = await db.from("agent_jobs").select("id,user_id").eq("status", "queued").lt("created_at", before).order("created_at").limit(12);
    if (queueError) throw new Error("Could not read queued tasks");
    const out: { id: string; status: string }[] = [];
    const seenLegacyUsers = new Set<string>();
    for (const j of data || []) {
      if (seenLegacyUsers.has(j.user_id) || out.length >= 3) continue;
      seenLegacyUsers.add(j.user_id);
      try { out.push({ id: j.id, status: await runJobLegacy(db, j.id) }); } catch { out.push({ id: j.id, status: "failed" }); }
    }
    return out;
  }

  const now = nowIso();
  // Cancelled while queued/waiting: close without running, confirm in chat.
  const { data: cancelledRows } = await db.from("agent_jobs").select("id,user_id,conversation_id,bot_id,goal,kind")
    .in("status", ["queued", "waiting_user"]).not("cancel_requested_at", "is", null).limit(10);
  await db.from("agent_jobs").update({ status: "cancelled", lease_until: null, updated_at: now })
    .in("status", ["queued", "waiting_user"]).not("cancel_requested_at", "is", null);
  for (const row of cancelledRows || []) {
    if (!isBackgroundRow(row)) continue;
    await postBotTaskUpdate(db, row, "cancelled");
    await promoteNextQueued(db, row.user_id, origin);
  }
  // Expired leases: the slice worker died. Resume from checkpoint unless an
  // effect outcome is unknown — then pause for the user instead of repeating.
  const { data: expiredJobs } = await db.from("agent_jobs").select("*")
    .eq("status", "running").lt("lease_until", now).limit(10);
  for (const job of expiredJobs || []) {
    if (!isBackgroundRow(job)) continue;
    // A cancel requested while the slice worker died still wins: the job
    // closes as cancelled (confirmed in chat), never resumes.
    if (job.cancel_requested_at) {
      const { data: moved } = await db.from("agent_jobs")
        .update({ status: "cancelled", lease_until: null, updated_at: now })
        .eq("id", job.id).eq("status", "running").select("id").maybeSingle();
      if (moved) {
        await postBotTaskUpdate(db, job, "cancelled");
        await promoteNextQueued(db, job.user_id, origin);
      }
      continue;
    }
    const { count: unknownEffects } = await db.from("agent_job_effects")
      .select("id", { count: "exact", head: true }).eq("job_id", job.id).eq("status", "started");
    if (unknownEffects) {
      const { data: moved } = await db.from("agent_jobs")
        .update({ status: "waiting_user", error: "waiting:unknown_effect", lease_until: null, updated_at: now })
        .eq("id", job.id).eq("status", "running").select("id").maybeSingle();
      if (moved) await notifyWaiting(db, job, "unknown_effect");
    } else {
      await db.from("agent_jobs")
        .update({ status: "queued", next_run_at: now, lease_until: null, updated_at: now })
        .eq("id", job.id).eq("status", "running");
    }
  }
  // Waiting jobs resume when the user replied in the chat (sign-in done,
  // approval given, question answered) — except unknown-effect pauses,
  // which need the explicit resume action that acknowledges the ledger.
  const { data: waitingJobs } = await db.from("agent_jobs").select("id,conversation_id,user_id,cursor_at,error,kind")
    .eq("status", "waiting_user").is("cancel_requested_at", null).limit(10);
  for (const job of waitingJobs || []) {
    if (!isBackgroundRow(job)) continue;
    if (String(job.error || "").includes("unknown_effect")) continue;
    const { data: replies } = await db.from("messages").select("id")
      .eq("conversation_id", job.conversation_id).eq("user_id", job.user_id).eq("role", "user")
      .gt("created_at", job.cursor_at).limit(1);
    if (replies?.length) {
      await db.from("agent_jobs").update({ status: "queued", next_run_at: now, error: null, updated_at: now })
        .eq("id", job.id).eq("status", "waiting_user");
    }
  }
  const phase2 = await taskRegistryReady(db).catch(() => false);
  let dueQuery = db.from("agent_jobs").select("id,user_id,priority,created_at,kind")
    .eq("status", "queued").is("cancel_requested_at", null)
    .or(`next_run_at.is.null,next_run_at.lte.${now}`);
  dueQuery = phase2 ? dueQuery.order("priority", { ascending: false }).order("created_at") : dueQuery.order("created_at");
  const { data: due, error: queueError } = await dueQuery.limit(20);
  if (queueError) throw new Error("Could not read queued tasks");
  // A user whose head task is running/waiting keeps the rest queued.
  const { data: activeRows } = await db.from("agent_jobs").select("user_id,kind")
    .in("status", ["running", "waiting_user"]).is("cancel_requested_at", null).limit(50);
  const busyUsers = new Set((activeRows || []).filter(isBackgroundRow).map((row: JobRow) => row.user_id));
  const seenUsers = new Set<string>();
  const picked: string[] = [];
  for (const job of [...(due || [])].filter(isBackgroundRow).sort(compareQueuedTasks)) {
    if (seenUsers.has(job.user_id) || busyUsers.has(job.user_id)) continue;
    seenUsers.add(job.user_id);
    picked.push(job.id);
    if (picked.length >= TICK_JOB_LIMIT) break;
  }
  const settled = await Promise.allSettled(picked.map((id) => runSlicedJob(db, id, origin)));
  return picked.map((id, i) => ({ id, status: settled[i].status === "fulfilled" ? settled[i].value : "failed" }));
}

/** Back-compat name used by the scheduler route. */
export const runStaleJobs = runDueJobs;

export interface StartBackgroundTaskResult {
  jobId: string;
  /** Legacy field: true only when an identical ask joined its record. */
  existing: boolean;
  slicing: boolean;
  /** True when another task is ahead: this one is queued, not lost. */
  queued?: boolean;
  /** 1-based place in line when queued. */
  position?: number;
}

export async function startLongTask(payload: { origin: string; system: string; goal: string; userId: string; conversationId: string; botId: string | null; cursorAt: string; notifyCall?: boolean; source?: string }): Promise<StartBackgroundTaskResult> {
  const secret = await schedulerSecret();
  if (!secret) throw new Error("Background jobs are not configured");
  const db = await adminDb();
  const { data: conv } = await db.from("conversations").select("id").eq("id", payload.conversationId).eq("user_id", payload.userId).maybeSingle();
  if (!conv) throw new Error("Conversation not found");
  const slicing = await backgroundSlicingReady(db);
  const phase2 = slicing ? await taskRegistryReady(db).catch(() => false) : false;
  // Queue, never swallow: one background task runs per user, a second ask
  // is saved behind it (urgent first, then FIFO) and starts on its own
  // when the head finishes. The bot tells the user it is queued.
  const { data: activeRows } = await db.from("agent_jobs")
    .select("id,status,kind,priority,created_at,cancel_requested_at")
    .eq("user_id", payload.userId).in("status", ACTIVE_STATUSES).limit(20);
  const ahead = (activeRows || []).filter((row: JobRow) => isBackgroundRow(row) && !row.cancel_requested_at);
  const queued = ahead.length > 0;
  const row: Record<string, unknown> = { user_id: payload.userId, conversation_id: payload.conversationId, bot_id: payload.botId, goal: payload.goal, system_prompt: payload.system, cursor_at: payload.cursorAt, status: "queued" };
  if (slicing) {
    row.budget_steps = JOB_BUDGET_STEPS;
    row.deadline_at = new Date(Date.now() + JOB_DEADLINE_MS).toISOString();
    row.next_run_at = nowIso();
    row.notify_call = payload.notifyCall === true;
  }
  if (phase2) {
    row.kind = "background";
    row.source = payload.source || "chat";
    row.priority = detectActionRequest(payload.goal).priority;
    row.progress = { phase: queued ? "queued" : "started", queuedBehind: ahead.length };
    row.tool_log = [];
    row.last_update_at = nowIso();
  }
  const { data: job, error } = await db.from("agent_jobs").insert(row).select("id").single();
  if (error || !job) throw new Error("Could not save job");
  if (queued) {
    await postBotTaskUpdate(db, { id: job.id, user_id: payload.userId, conversation_id: payload.conversationId, bot_id: payload.botId, goal: payload.goal }, "queued");
    return { jobId: job.id, existing: false, slicing, queued: true, position: ahead.length + 1 };
  }
  await triggerJob(payload.origin, job.id);
  return { jobId: job.id, existing: false, slicing, queued: false };
}

/**
 * User cancellation: queued/waiting jobs close now (confirmed by a bot
 * message in the chat, next queued task promoted); a running slice stops
 * at its next boundary and the confirmation lands then — the same
 * deterministic message id, so it can never appear twice.
 */
export async function cancelBackgroundJob(jobId: string, userId: string, origin?: string): Promise<{ status: string }> {
  const db = await adminDb();
  const { data: job } = await db.from("agent_jobs").select("id,status,user_id,conversation_id,bot_id,goal").eq("id", jobId).eq("user_id", userId).maybeSingle();
  if (!job) throw new Error("Not found");
  if (!ACTIVE_STATUSES.includes(job.status)) return { status: job.status };
  if (await backgroundSlicingReady(db)) {
    const patch: Record<string, unknown> = { cancel_requested_at: nowIso(), updated_at: nowIso() };
    if (job.status !== "running") { patch.status = "cancelled"; patch.lease_until = null; }
    await db.from("agent_jobs").update(patch).eq("id", jobId).eq("user_id", userId);
    if (job.status !== "running") {
      await postBotTaskUpdate(db, job, "cancelled");
      await promoteNextQueued(db, userId, origin);
    }
    return { status: job.status === "running" ? "cancelling" : "cancelled" };
  }
  const { data: moved } = await db.from("agent_jobs").update({ status: "cancelled" }).eq("id", jobId).eq("user_id", userId).in("status", ACTIVE_STATUSES).select("id").maybeSingle();
  if (moved) await postBotTaskUpdate(db, job, "cancelled");
  return { status: "cancelled" };
}

/**
 * Explicit resume after a waiting_user pause. Acknowledges unknown-effect
 * ledger rows: the user reviewed the outcome, so the model is told through
 * its transcript not to repeat blindly and the job continues.
 */
export async function resumeBackgroundJob(jobId: string, userId: string, origin?: string): Promise<{ status: string }> {
  const db = await adminDb();
  const { data: job } = await db.from("agent_jobs").select("id,status").eq("id", jobId).eq("user_id", userId).maybeSingle();
  if (!job) throw new Error("Not found");
  if (job.status !== "waiting_user" || !(await backgroundSlicingReady(db))) return { status: job.status };
  await db.from("agent_job_effects").update({ status: "acknowledged", updated_at: nowIso() })
    .eq("job_id", jobId).eq("status", "started");
  const { data: moved } = await db.from("agent_jobs")
    .update({ status: "queued", next_run_at: nowIso(), error: null, cancel_requested_at: null, updated_at: nowIso() })
    .eq("id", jobId).eq("user_id", userId).eq("status", "waiting_user").select("id").maybeSingle();
  if (moved) await triggerJob(origin, jobId);
  return { status: moved ? "queued" : job.status };
}
