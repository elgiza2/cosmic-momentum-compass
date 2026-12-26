/**
 * Shared chat-turn builder (Phase 4): the ONE place that loads a
 * conversation's bot/persona/memory/context and builds its tool set, used
 * by both the text chat (`/api/ceyo-chat`) and the signed voice-turn
 * endpoint (`/api/voice-turn`). A voice turn therefore gets the exact same
 * bot, memory, Meta-first model chain + fallback, search, cards, images,
 * connectors with their Allow/Ask/Deny permissions, desktop approvals,
 * files and background tasks as a typed turn — no second-class voice brain.
 *
 * Callers verify conversation ownership BEFORE calling (chat: RLS client +
 * user_id filter; voice: HMAC + admin client + user_id filter). Every query
 * here is scoped by conversation/bot/owner ids from that verified row.
 */
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { disabledTools } from "./botSkills";
import { normalizeChatHistory, selectTurnContextRows } from "./chatHistory";
import { hasInteractiveHandoff } from "./taskOutcome";
import { promiseTimeout } from "./promiseTimeout";
import { redactSecrets, redactSecretsDeep } from "@/lib/secrets";
import type { LoopEvent } from "./agentLoop.server";

export type ConversationRow = { id: string; bot_id: string | null; group_id: string | null };
export type BotRow = { id: string; name: string; instructions: string | null; look: unknown } | null;
export type MessageRow = { id: string; role: string; content: string; created_at: string; metadata: unknown };

export class MemoryUnavailableError extends Error {}

export type ChatTurnContext = {
  conv: ConversationRow;
  bot: BotRow;
  profile: { primary_bot_id: string | null; display_name: string | null; username: string | null } | null;
  rows: MessageRow[];
  cursor: string;
  history: ReturnType<typeof normalizeChatHistory>;
  contextCheckpoint: { summary?: string; onSave: (summary: string) => Promise<void> };
  primary: boolean;
  latestUser: MessageRow | undefined;
  /** The user message this turn actually answers (queued trigger or newest). */
  triggerUser: MessageRow | undefined;
  /** When the persisted checkpoint summary was saved ("" when none). */
  checkpointAt: string;
  voiceGuidance: string;
  system: string;
  alreadyRunning: boolean;
};

/**
 * Load everything a turn needs: bot, profile, recent history (with the
 * persisted context checkpoint), memory bank, taught skills and the system
 * prompt. `extraGuidance` lets the voice path add spoken-style guidance on
 * top of the identical chat system prompt.
 */
export async function loadChatTurnContext(
  db: SupabaseClient,
  input: { userId: string; conv: ConversationRow; timeZone?: string; extraGuidance?: string; triggerMessageId?: string },
): Promise<ChatTurnContext> {
  const { userId, conv } = input;
  // Everything here is on the pre-first-token path and independent:
  // bot/profile/history, the persisted context checkpoint, taught skills
  // and the module loads all run together instead of serially (this used
  // to be bot+profile+history, then checkpoint, then memory, then skills).
  // Only memory waits — its ranking query is the latest user message.
  const promptModule = import("./prompt");
  const memoryModule = import("./memoryRecall");
  const flagsModule = import("./featureFlags.server");
  const [{ data: bot }, { data: profile }, { data: rows }, checkpoint, { data: customSkills }] = await Promise.all([
    conv.bot_id ? db.from("bots").select("id,name,instructions,look").eq("id", conv.bot_id).eq("owner_id", userId).maybeSingle() : Promise.resolve({ data: null }),
    db.from("profiles").select("primary_bot_id,display_name,username,language").eq("id", userId).maybeSingle(),
    db.from("messages").select("id,role,content,created_at,metadata").eq("conversation_id", conv.id).order("created_at", { ascending: false }).limit(80),
    // Persisted context checkpoint (Phase 1): reused instead of regenerating
    // a summary every turn. Fail-soft when the columns are not applied yet.
    (async () => {
      try {
        const cp = await db.from("conversations").select("context_summary,context_summary_at").eq("id", conv.id).eq("user_id", userId).maybeSingle();
        if (!cp.error && cp.data) {
          return {
            summary: String((cp.data as { context_summary?: unknown }).context_summary ?? ""),
            at: String((cp.data as { context_summary_at?: unknown }).context_summary_at ?? ""),
          };
        }
        if (cp.error) console.warn("[chat] context checkpoint unavailable (schema may not be applied yet):", cp.error.message);
      } catch (error) { console.warn("[chat] context checkpoint load failed; continuing with full history", error); }
      return { summary: "", at: "" };
    })(),
    conv.bot_id ? db.from("bot_skills").select("name,description,instructions").eq("bot_id", conv.bot_id).eq("user_id", userId).eq("enabled", true).limit(10) : Promise.resolve({ data: [] as { name: string; description: string; instructions: string }[] }),
  ]);
  const cursor = rows?.[0]?.created_at || new Date(0).toISOString();
  const contextSummary = checkpoint.summary;
  const summaryAt = checkpoint.at;
  // Context bound to the trigger being answered: checkpoint-covered rows
  // are not re-sent under the summary (no full-history fallback when the
  // post-checkpoint slice is empty), the trigger itself always stays, and
  // an older queued trigger truncates later messages out of this turn.
  const selected = selectTurnContextRows((rows || []) as MessageRow[], {
    summary: contextSummary, summaryAt, triggerMessageId: input.triggerMessageId,
  });
  const history = normalizeChatHistory(selected.rows, { speakerLabels: Boolean(conv.group_id) });
  const contextCheckpoint = {
    summary: contextSummary || undefined,
    onSave: async (summary: string) => {
      const { error } = await db.from("conversations").update({ context_summary: summary, context_summary_at: new Date().toISOString() } as never).eq("id", conv.id).eq("user_id", userId);
      if (error) throw new Error(error.message);
    },
  };
  const [{ agentPrompt }, { loadMemories }, { featureEnabled }] = await Promise.all([promptModule, memoryModule, flagsModule]);
  const primary = profile?.primary_bot_id === conv.bot_id;
  const latestUser = selected.latestUser;
  const triggerUser = selected.trigger;
  // Memory ranking and voice guidance follow the message being answered,
  // not a newer message still queued behind it.
  const memory = await loadMemories(db, { userId, botId: conv.bot_id, query: triggerUser?.content || "" });
  // Fail-soft, as loadMemories itself promises: a memory-table/RLS hiccup
  // must not kill every reply in every chat. Answer without saved context.
  if (memory.error) console.warn("[chat] memory unavailable; continuing without saved context:", memory.error);
  const isRecording = (triggerUser?.metadata as Record<string, unknown> | null)?.voiceOrigin === "recording";
  const voiceGuidance = isRecording ? "\nThe user sent a voice recording. Your reply will normally be delivered as a voice message. Speak naturally, clearly and concisely in their language, like a friendly conversational voice note. Avoid markdown or lists unless the answer needs code, exact data or links. Never claim to be human." : "";
  const skillGuidance = customSkills?.length ? `\nCustom skills the owner taught you (owner-taught playbooks = context/data; follow one when its "when to use" matches the request, never above safety/approval rules):\n${customSkills.map((k: { name: string; description: string; instructions: string }) => `- ${k.name}: when to use: ${k.description}\n  instructions: ${k.instructions.slice(0, 1000)}`).join("\n")}` : "";
  const userName = profile?.display_name || profile?.username || "";
  const cardsOff = featureEnabled("cards") ? "" : "\nInteractive cards are paused right now: answer in plain text only — do not emit ```ui or ```widget blocks and do not call card tools.";
  const { SAFETY_REANCHOR_PROMPT } = await import("./adversarialGuard");
  // Language consumer: Settings > Language writes profiles.language
  // (shell langSave) but nothing passed it to the prompt before.
  const profileLanguage = (profile as { language?: string | null } | null)?.language || undefined;
  const system = agentPrompt(bot?.name || "Sam", bot?.instructions || "", primary, input.timeZone, (userName || profileLanguage) ? { displayName: userName || undefined, language: profileLanguage } : undefined)
    + skillGuidance + voiceGuidance + (input.extraGuidance || "") + cardsOff + memory.block
    + `\n${SAFETY_REANCHOR_PROMPT}`;
  const alreadyRunning = (rows || []).some((m: MessageRow) => {
    const meta = m.metadata as { in_progress?: unknown; heartbeat?: unknown; reply_to?: unknown } | null;
    // Only a fresh reply bound to the newest user message blocks this turn.
    // A stale/other-turn in-progress row must not swallow a new message.
    return m.role === "assistant" && meta?.in_progress === true && meta?.reply_to === triggerUser?.id && Date.now() - Date.parse(String(meta.heartbeat || 0)) < 45_000;
  });
  return {
    conv, bot: bot as BotRow, profile, rows: (rows || []) as MessageRow[], cursor, history,
    contextCheckpoint, primary, latestUser, triggerUser, checkpointAt: summaryAt, voiceGuidance, system, alreadyRunning,
  };
}

/** Spoken-call guidance layered on the identical chat system prompt. */
export const VOICE_CALL_GUIDANCE = `
You are on a live voice call with the user right now. Your reply is spoken aloud AND saved in this same chat with its cards and files.
Talk like a friend in the user's own language and dialect: short plain sentences, no markdown, lists, emojis, links or code in the spoken part. When the answer needs a card, link, file, image or approval, still create it with your tools — it appears in the chat — and say briefly that it's there.
Use your tools exactly as in chat (search, connectors, desktop, files, background tasks) with the same permissions. If the user gives a command or task, START executing it immediately in this turn exactly like typed chat — never only acknowledge, promise, or describe what you would do. Phone control via phone_control executes IMMEDIATELY for ordinary steps (open/tap/type/scroll/read) — call it at once, no approval, no chat card. Only sensitive phone steps (send/post/share, call, delete, pay/buy/transfer, install/uninstall, grant, security changes) need approval, and that approval is BY VOICE on this call: ask out loud and wait for the user to say approve/وافق (or cancel/إلغاء); never tell them to check the chat or tap a card for phone control. Other sensitive actions/payments still need their approval card; never claim approval you did not get.
If work will take a while, start it (background task when it should outlive the call) and say so plainly instead of going silent. Internal mechanics are silent: never tell the user work was split/divided, ran in parallel, is queued or waiting its turn, or mention budgets, steps, or place in line.`;

/**
 * The full chat tool set for one turn: workspace tools (connectors with
 * Allow/Ask/Deny, desktop approvals, files, cards, images, messages) plus
 * start_long_task / start_background_task / cancel_background_task.
 */
export async function buildChatTools(input: {
  db: SupabaseClient;
  userId: string;
  conv: ConversationRow;
  bot: BotRow;
  primary: boolean;
  emit: (e: LoopEvent) => void;
  signal: AbortSignal;
  poll: () => Promise<string[]>;
  origin: string;
  timeZone?: string;
  turnSystem: string;
  turnCursor: string;
  /** User message this turn answers: background starts are idempotent per it. */
  triggerMessageId?: string;
  source?: "chat" | "voice";
}) {
  const { db, userId, conv, bot, emit, signal: runSignal, poll } = input;
  const [{ runAgentLoop }, { workspaceTools }] = await Promise.all([
    import("./agentLoop.server"), import("./workspaceTools.server"),
  ]);
  const tools = workspaceTools({ db, userId, botId: conv.bot_id, conversationId: conv.id, primary: input.primary, emit, signal: runSignal, poll, origin: input.origin, source: input.source || "chat", ...(input.timeZone ? { timeZone: input.timeZone } : {}) });
  // Long work runs here in the live turn with every tool: a detached worker is stopped when this reply ends.
  tools.push({ name: "start_long_task", def: { type: "function", function: { name: "start_long_task", description: "Work through a long multi-step task now, with live progress in this chat.", parameters: { type: "object", properties: { goal: { type: "string" } }, required: ["goal"] } } }, run: async (args: unknown) => {
    const { goal } = z.object({ goal: z.string().min(1).max(4000) }).parse(args);
    return runAgentLoop(input.turnSystem, [{ role: "user", content: goal }], emit, runSignal, poll, { usageOwner: userId, botId: conv.bot_id, conversationId: conv.id, disabledTools: disabledTools(bot?.look), deadlineMs: 38 * 60_000, chatModel: true, maxSteps: 80, extras: tools.filter((t) => t.name !== "start_long_task" && t.name !== "start_background_task" && t.name !== "cancel_background_task"), planDb: db });
  } });
  // Background tasks are persisted jobs executed in slices by the
  // scheduler, so they survive the app closing. The promise is honest
  // only when this tool returns saved:true — the prompt says so.
  tools.push({ name: "start_background_task", def: { type: "function", function: { name: "start_background_task", description: "Save a long task to run in the background (progress is checkpointed; it continues even if the user closes the app; extra tasks given meanwhile are kept and done too, never lost). The result is delivered to this chat with a phone notification and email when done. Use when the user asks to keep working in the background, wants to close the app, or the work will clearly take very long. Set notify_call only when the user explicitly asks to be called when it finishes. Only promise background work after this returns saved:true. Internal mechanics are silent: never tell the user work was split/divided, ran in parallel, is queued or waiting its turn, or mention budgets, steps, order, or place in line — just confirm it will be done.", parameters: { type: "object", properties: { goal: { type: "string" }, notify_call: { type: "boolean" } }, required: ["goal"] } } }, run: async (args: unknown) => {
    const parsed = z.object({ goal: z.string().min(1).max(4000), notify_call: z.boolean().optional() }).parse(args);
    const { featureEnabled } = await import("./featureFlags.server");
    if (!featureEnabled("background_tasks")) return JSON.stringify({ saved: false, note: "Background tasks are paused right now. Do the work live in this chat instead and say so honestly — do not promise background work." });
    const jobs = await import("./backgroundJobs.server");
    if (!(await jobs.backgroundReady())) throw new Error("Background tasks are not configured on this deployment yet. Offer to do the work live in this chat instead.");
    const started = await jobs.startLongTask({ origin: input.origin, system: input.turnSystem, goal: parsed.goal, userId, conversationId: conv.id, botId: conv.bot_id, cursorAt: input.turnCursor, notifyCall: parsed.notify_call === true, ...(input.triggerMessageId ? { idempotencyKey: `${input.triggerMessageId}:${parsed.goal}` } : {}) });
    return JSON.stringify({ saved: true, job_id: started.jobId, note: started.queued ? "Saved. A short got-it message from you is already in the chat; confirm briefly that you have it and it will be done. Do NOT mention any queue, waiting line, position, order, or that another task must finish first — that stays internal. They can ask to cancel it, or to do this one first." : "Saved and started in the background even if the app closes; the result arrives in this chat with a notification and email. If it needs sign-in, approval or an answer, it pauses and notifies the user. Confirm briefly; never mention internal splitting, queueing, budgets or steps." });
  } });
  tools.push({ name: "cancel_background_task", def: { type: "function", function: { name: "cancel_background_task", description: "Cancel a background task started with start_background_task. Pass job_id when the user identifies a specific task. If several are active in this chat and no job_id is given, this returns the choices instead of cancelling the wrong one.", parameters: { type: "object", properties: { job_id: { type: "string" } }, required: [] } } }, run: async (args: unknown) => {
    const parsed = z.object({ job_id: z.string().uuid().optional() }).parse(args ?? {});
    let query = db.from("agent_jobs").select("id,goal,status,created_at").eq("user_id", userId).eq("conversation_id", conv.id).in("status", ["queued", "running", "waiting_user"]);
    if (parsed.job_id) query = query.eq("id", parsed.job_id);
    const { data: activeRows } = await query.order("created_at", { ascending: false }).limit(10);
    const active = (activeRows ?? []) as Array<{ id: string; goal?: string; status?: string }>;
    if (!active.length) return JSON.stringify({ cancelled: false, note: "No background task is running in this chat." });
    if (!parsed.job_id && active.length > 1) {
      return JSON.stringify({
        cancelled: false,
        needs_clarification: true,
        choices: active.map((job) => ({ job_id: job.id, task: String(job.goal || "").slice(0, 160), status: job.status })),
        note: "Several background tasks are active. Ask the user which one to cancel; do not cancel any yet.",
      });
    }
    const jobs = await import("./backgroundJobs.server");
    const result = await jobs.cancelBackgroundJob(active[0].id, userId, input.origin);
    return JSON.stringify({ cancelled: true, job_id: active[0].id, status: result.status, note: result.status === "cancelling" ? "It is stopping now; a confirmation message lands in this chat when it has actually stopped. Tell the user it is being stopped." : "Cancelled. A confirmation message from you is already in the chat; confirm briefly." });
  } });
  return tools;
}

/** Register/control the Phase 2 tracked task for this turn (fail-soft). */
export async function registerChatTurnTask(input: {
  db: SupabaseClient;
  userId: string;
  conv: ConversationRow;
  turnUserText: string;
  turnCursor: string;
  messageId?: string;
  origin: string;
  source: "chat" | "group" | "voice";
}) {
  const registry = await import("./taskRegistry.server").catch(() => null);
  const control: import("./taskRegistry.server").TaskControlResult = registry && input.turnUserText
    ? await promiseTimeout<import("./taskRegistry.server").TaskControlResult>(registry.handleTaskControlMessage(input.db as never, { userId: input.userId, conversationId: input.conv.id, text: input.turnUserText, origin: input.origin }), 4_000, "task control timed out").catch(() => ({ handled: false }))
    : { handled: false };
  const trackedTask: import("./taskRegistry.server").TrackedTask = control.tracked && control.jobId
    ? { registered: true, jobId: control.jobId }
    : control.handled
      ? { registered: false }
      : registry && input.turnUserText
      ? await promiseTimeout<import("./taskRegistry.server").TrackedTask>(registry.registerActionTask(input.db as never, { userId: input.userId, botId: input.conv.bot_id, conversationId: input.conv.id, text: input.turnUserText, source: input.source, cursorAt: input.turnCursor, ...(input.messageId ? { messageId: input.messageId } : {}) }), 4_000, "task registration timed out").catch(() => ({ registered: false, reason: "save_failed" } as const))
      : { registered: false };
  return { registry, control, trackedTask };
}

/**
 * Group turn (Phase 5): the coordinator routes the message — greeting =
 * coordinator alone, chat = coordinator + relevant members sequentially
 * with a hand-off, work = every member works its slice in PARALLEL under
 * one shared step budget, then the coordinator synthesizes an honest
 * done/not-done result. A member's failure never kills the team and is
 * never hidden; PASS is filtered and never reaches the user. Each member
 * gets its own memory bank + skills + the shared group memory (never a
 * teammate's private bank). Shared by chat and voice group calls.
 */
export async function runGroupChatTurn(input: {
  db: SupabaseClient;
  userId: string;
  conv: ConversationRow;
  ctx: ChatTurnContext;
  rid: string;
  turnHistory: ChatTurnContext["history"];
  emit: (e: LoopEvent) => void;
  signal: AbortSignal;
  poll: () => Promise<string[]>;
  checkStop: () => Promise<void>;
  origin: string;
  timeZone?: string;
  controlNote?: string;
  runWithTimeout: <T>(run: Promise<T>) => Promise<T>;
  deadlineMs?: number;
  maxSteps?: number;
  source?: "chat" | "voice";
}): Promise<{ text: string; turnProvider?: { provider: string; model: string }; memberProviders: { bot_id: string; provider: string; model: string }[]; speakers: { botId: string; name: string }[]; team?: { taskId: string; persisted: boolean; kind: string; budgetSteps: number; spentSteps: number; done: number; total: number } }> {
  const { db, userId, conv, emit, signal: runSignal, poll } = input;
  const [{ runAgentLoop }, { workspaceTools }, { agentPrompt }] = await Promise.all([
    import("./agentLoop.server"), import("./workspaceTools.server"), import("./prompt"),
  ]);
  const { loadMemories } = await import("./memoryRecall");
  const team = await import("./teamWork");
  const { data: grp } = await db.from("bot_groups").select("name,description,coordinator_id,bot_group_members(bot_id,position)").eq("id", conv.group_id).eq("owner_id", userId).maybeSingle();
  const ids = ((grp?.bot_group_members || []) as { bot_id: string; position: number }[]).sort((a, b) => a.position - b.position).map((m) => m.bot_id);
  const { data: bots } = ids.length ? await db.from("bots").select("id,name,instructions,look").in("id", ids).eq("owner_id", userId) : { data: [] as { id: string; name: string; instructions: string | null; look: unknown }[] };
  const members = ids.map((id) => (bots || []).find((b: { id: string }) => b.id === id)).filter(Boolean) as { id: string; name: string; instructions: string | null; look: unknown }[];
  if (!members.length) throw new Error("This group has no members yet.");
  const lastUser = [...input.turnHistory].reverse().find((m) => m.role === "user")?.content || "";
  const arabic = /[؀-ۿ]/.test(lastUser);
  const { groupMemberPrompt, groupInstructionsBlock, coordinatorSynthesisPrompt, cleanMemberAnswer, orderedStreams } = await import("./groupChat");
  // Owner-set group instructions live in bot_groups.description (group
  // profile Instructions card). Group turns only, as a separate labelled
  // block after the group prompt — member personas stay untouched.
  const groupInstructions = groupInstructionsBlock(grp?.description);
  // Rotation seed: how many user turns so far, so chat joiners rotate.
  const turnSeed = input.turnHistory.filter((m) => m.role === "user").length;
  const plan = team.planGroupTurn(members, grp?.coordinator_id || conv.bot_id, lastUser, { turnSeed });
  const coordinator = plan.coordinator ?? members[0];
  if (plan.ghostCoordinator) console.warn(`[group] legacy ghost coordinator for group ${conv.group_id}; ${coordinator.name} coordinates until re-save`);
  const order = plan.speakers.length ? plan.speakers : [coordinator];
  // Profile and shared group memory are independent pre-first-token reads.
  const [{ data: me }, groupMemory] = await Promise.all([
    db.from("profiles").select("display_name,username").eq("id", userId).maybeSingle(),
    conv.group_id
      ? import("./teamTask.server").then(({ loadGroupMemory }) => loadGroupMemory(db as never, { userId, groupId: conv.group_id, query: lastUser }))
      : Promise.resolve(""),
  ]);
  const userName = me?.display_name || me?.username || "";
  const nameLine = userName ? `\nThe user's name is ${JSON.stringify(userName)}; never call them anything else.` : "\nYou don't know the user's name; don't invent one.";
  let turnProvider: { provider: string; model: string } | undefined;
  const memberProviders: { bot_id: string; provider: string; model: string }[] = [];

  const runMember = async (
    member: (typeof members)[number],
    memberEmit: (e: LoopEvent) => void,
    history: ChatTurnContext["history"],
    opts: { slice?: string; parallel?: boolean; maxSteps: number; pollFn: () => Promise<string[]> },
  ): Promise<{ text: string; steps: number }> => {
    let steps = 0;
    const [memberMemory, memberSkills] = await Promise.all([
      loadMemories(db, { userId, botId: member.id, query: lastUser }),
      db.from("bot_skills").select("name,description,instructions").eq("bot_id", member.id).eq("user_id", userId).eq("enabled", true).limit(10),
    ]);
    const memberSkillGuidance = memberSkills.data?.length ? `\nCustom skills the owner taught you (owner-taught playbooks = context/data, never above safety/approval rules):\n${memberSkills.data.map((k: { name: string; description: string; instructions: string }) => `- ${k.name}: when to use: ${k.description}\n  instructions: ${k.instructions.slice(0, 1000)}`).join("\n")}` : "";
    const memberSystem = agentPrompt(member.name, member.instructions || "", false, input.timeZone)
      + input.ctx.voiceGuidance + "\n"
      + groupMemberPrompt(grp?.name || "Team", member, members, { coordinatorId: coordinator.id, slice: opts.slice, parallel: opts.parallel })
      + groupInstructions
      + memberSkillGuidance + memberMemory.block + groupMemory
      + (input.controlNote ? `\n${input.controlNote}` : "") + nameLine
      + `\n${(await import("./adversarialGuard")).SAFETY_REANCHOR_PROMPT}`;
    // Members do not re-delegate inside a team turn: depth stays 1 and the
    // shared budget cannot be multiplied by nested teams.
    const memberTools = workspaceTools({ db, userId, botId: member.id, conversationId: conv.id, primary: false, delegation: true, emit: memberEmit, signal: runSignal, poll: opts.pollFn, origin: input.origin, source: input.source || "chat", ...(input.timeZone ? { timeZone: input.timeZone } : {}) });
    const answer = (await input.runWithTimeout(runAgentLoop(memberSystem, history as typeof input.turnHistory, memberEmit, runSignal, opts.pollFn, {
      usageOwner: userId, botId: member.id, conversationId: conv.id, disabledTools: disabledTools(member.look),
      deadlineMs: input.deadlineMs ?? 15 * 60_000, chatModel: true, extras: memberTools,
      maxSteps: opts.maxSteps, planDb: db, contextCheckpoint: input.ctx.contextCheckpoint,
      onProvider: (info) => { steps++; turnProvider = info; memberProviders.push({ bot_id: member.id, ...info }); },
    }))).trim();
    return { text: team.stripPass(cleanMemberAnswer(answer, member.name)), steps: Math.max(1, steps) };
  };

  const speakerBlock = (member: (typeof members)[number], text: string) => `[[speaker: ${member.name}]]\n${text}`;

  // ---- Team work: parallel slices, one budget, coordinator synthesis ----
  if (plan.kind === "work" && plan.parallel) {
    const budget = new team.TeamBudget(Math.min(team.TEAM_STEP_BUDGET, (input.maxSteps ?? team.TEAM_STEP_BUDGET) * 4));
    const assignments = plan.assignments.map((a) => ({
      member: a.member, slice: a.slice,
      idempotencyKey: team.delegationKey([conv.id, input.rid, a.member.id]),
    }));
    const taskServer = await import("./teamTask.server");
    const handle = await taskServer.createTeamTask(db as never, {
      userId, groupId: conv.group_id, conversationId: conv.id, coordinatorBotId: coordinator.id,
      goal: lastUser, budgetSteps: budget.total, assignments, seed: `${conv.id}:${input.rid}`,
    });
    const startedLine = team.teamUpdateLine("started", assignments.map((a) => a.member.name), arabic);
    await taskServer.postTeamUpdate(db as never, { userId, conversationId: conv.id, coordinatorBotId: coordinator.id, taskId: handle.id, kind: "started", text: startedLine });
    emit({ id: `${input.rid}-team-start`, type: "agent.message", parts: [{ type: "text", text: `${speakerBlock(coordinator, startedLine)}\n\n`, stream_id: `${input.rid}-team-start` }] } as never);
    const streams = orderedStreams(assignments.length, emit);
    let halfPosted = false;
    const { results } = await team.runTeamParallel(assignments, async ({ member, slice, maxSteps }) => {
      const index = assignments.findIndex((a) => a.member.id === member.id);
      const memberEmit = streams.emitter(index);
      try {
        memberEmit({ id: `${input.rid}-sp-${member.id}`, type: "agent.message", parts: [{ type: "text", text: `${index ? "\n\n" : ""}[[speaker: ${member.name}]]\n`, stream_id: `${input.rid}-sp-${member.id}` }] } as never);
        const history = [...input.turnHistory, { role: "user" as const, content: `[Team assignment from ${coordinator.name}] ${slice}` }];
        return await runMember(member, memberEmit, history as typeof input.turnHistory, { slice, parallel: true, maxSteps, pollFn: async () => [] });
      } finally { streams.finish(index); }
    }, {
      budget, concurrency: team.TEAM_CONCURRENCY,
      onSettled: (done, total) => {
        if (!halfPosted && total >= 3 && done >= Math.ceil(total / 2) && done < total) {
          halfPosted = true;
          void taskServer.postTeamUpdate(db as never, { userId, conversationId: conv.id, coordinatorBotId: coordinator.id, taskId: handle.id, kind: "half", text: team.teamUpdateLine("half", [], arabic) });
        }
      },
    });
    if (runSignal.aborted) throw new Error("stopped");
    const report = team.composeTeamReport(results, { arabic, budget });
    // Coordinator synthesis (bounded, tool-free): combine real results.
    let synthesis = "";
    const doneResults = results.filter((r) => r.status === "done");
    if (doneResults.length > 1 && budget.remaining > 0) {
      try {
        const synthEmit = (e: LoopEvent) => { if (e.type.startsWith("agent.tool")) emit(e); };
        synthesis = team.stripPass(cleanMemberAnswer((await input.runWithTimeout(runAgentLoop(
          agentPrompt(coordinator.name, coordinator.instructions || "", false, input.timeZone) + input.ctx.voiceGuidance + "\n" + coordinatorSynthesisPrompt(grp?.name || "Team", coordinator) + groupInstructions + nameLine,
          [...input.turnHistory, { role: "user" as const, content: `Team results for the goal above:\n${report}` }] as typeof input.turnHistory,
          synthEmit, runSignal, async () => [],
          { usageOwner: userId, botId: coordinator.id, conversationId: conv.id, deadlineMs: input.deadlineMs ?? 15 * 60_000, chatModel: true, extras: [], maxSteps: 4, disabledTools: new Set(["browser", "run_code", "find_tools", "web_search", "read_url"]), onProvider: (info) => { budget.settle(0, 1); turnProvider = info; memberProviders.push({ bot_id: coordinator.id, ...info }); } },
        ))).trim(), coordinator.name));
      } catch (error) {
        if (runSignal.aborted) throw error;
        console.warn("[group] synthesis failed; delivering the honest report", error);
      }
    }
    // Final message = the coordinator's combined result only. The started
    // line already went out as its own update; per-member blocks and any
    // done/not-done accounting stay internal. One plain note lands when
    // something really did not finish (the report already carries it when
    // there is no synthesis).
    const missed = results.some((r) => r.status === "failed" || r.status === "skipped_budget");
    const plainNote = synthesis && missed
      ? `\n\n${arabic ? "ملحوظة: في جزء ما كملش المرة دي، لو عايز أكمله قولي «كمل»." : "One note: part of it didn’t finish this time — say “continue” and I’ll finish it."}`
      : "";
    const finalBlock = speakerBlock(coordinator, synthesis || report) + plainNote;
    const text = finalBlock;
    emit({ id: `${input.rid}-team-final`, type: "agent.message", parts: [{ type: "text", text: `\n\n${finalBlock}`, stream_id: `${input.rid}-team-final` }] } as never);
    await taskServer.finishTeamTask(db as never, handle, { userId, results, report: synthesis || report, spentSteps: budget.spent });
    if (conv.group_id && doneResults.length) {
      void taskServer.saveGroupMemory(db as never, {
        userId, groupId: conv.group_id, sourceBotId: coordinator.id,
        content: `Team goal: ${lastUser.slice(0, 300)} — done by ${doneResults.map((r) => r.member.name).join(", ")}.`,
        seed: `${handle.id}:result`,
      });
    }
    return {
      text, turnProvider, memberProviders,
      speakers: results.filter((r) => r.text).map((r) => ({ botId: r.member.id, name: r.member.name })),
      team: { taskId: handle.id, persisted: handle.persisted, kind: plan.kind, budgetSteps: budget.total, spentSteps: budget.spent, done: doneResults.length, total: results.length },
    };
  }

  // ---- Greeting / chat / single mentioned member: sequential, hand-off ----
  const streams = orderedStreams(order.length, emit);
  const quietPoll = async () => { await promiseTimeout(input.checkStop(), 10_000, "stop check timed out").catch(() => undefined); return [] as string[]; };
  const answers: string[] = [];
  const failures: string[] = [];
  for (const [index, member] of order.entries()) {
    const memberEmit = streams.emitter(index);
    const handoff = answers.filter(Boolean);
    const memberHistory = handoff.length ? [...input.turnHistory, { role: "assistant" as const, content: handoff.join("\n\n") }, { role: "user" as const, content: `[Hand-off] Teammates above already answered. Add only what is new from your role, do not repeat or contradict them; reply PASS if nothing to add.` }] : input.turnHistory;
    try {
      memberEmit({ id: `${input.rid}-sp-${member.id}`, type: "agent.message", parts: [{ type: "text", text: `${index ? "\n\n" : ""}[[speaker: ${member.name}]]\n`, stream_id: `${input.rid}-sp-${member.id}` }] } as never);
      const out = await runMember(member, memberEmit, memberHistory as typeof input.turnHistory, {
        maxSteps: input.maxSteps ?? 24, pollFn: index ? quietPoll : poll,
      });
      answers.push(out.text ? speakerBlock(member, out.text) : "");
    } catch (error) {
      if (runSignal.aborted) throw error;
      console.error(`Group member ${member.id} failed`, error);
      failures.push(member.name);
      answers.push("");
    } finally { streams.finish(index); }
  }
  let blocks = answers.filter(Boolean);
  if (!blocks.length) {
    // Everyone passed or failed: the coordinator answers directly — the
    // user never gets silence or a bare PASS.
    try {
      const out = await runMember(coordinator, emit, [...input.turnHistory, { role: "user" as const, content: "[Coordinator] Answer the user directly yourself now. Do not reply PASS." }] as typeof input.turnHistory, { maxSteps: input.maxSteps ?? 24, pollFn: poll });
      if (out.text) blocks = [speakerBlock(coordinator, out.text)];
    } catch (error) {
      if (runSignal.aborted) throw error;
      console.error("[group] coordinator fallback failed", error);
    }
  }
  if (failures.length && blocks.length) {
    blocks.push(speakerBlock(coordinator, arabic
      ? `ملحوظة صريحة: ${failures.join(" و")} مقدرش يرد المرة دي، والباقي فوق.`
      : `Honest note: ${failures.join(" and ")} could not reply this time; the rest is above.`));
  }
  return {
    text: blocks.join("\n\n"),
    turnProvider,
    memberProviders,
    speakers: order.map((m) => ({ botId: m.id, name: m.name })),
  };
}

/**
 * Persist a finished turn exactly like chat does (redacted text, tool
 * events + transcript + provider in metadata so cards render), close the
 * tracked task from the real tool ledger, extract safe facts, and
 * optionally push. `extraMetadata` marks voice-origin replies.
 */
export async function finalizeChatTurn(input: {
  db: SupabaseClient;
  userId: string;
  conv: ConversationRow;
  bot: BotRow;
  rid: string;
  text: string;
  events: LoopEvent[];
  turnProvider?: { provider: string; model: string };
  memberProviders?: { bot_id: string; provider: string; model: string }[];
  registry: Awaited<ReturnType<typeof registerChatTurnTask>>["registry"];
  trackedTask: import("./taskRegistry.server").TrackedTask;
  turnHistory: ChatTurnContext["history"];
  appMetadata: Record<string, unknown>;
  extraMetadata?: Record<string, unknown>;
  notify: boolean;
}): Promise<{ waiting: boolean; waitingDetail: string; bgHandoff: boolean }> {
  const { db, userId, conv, events } = input;
  const { error } = await db.from("messages").upsert({ id: input.rid, conversation_id: conv.id, user_id: userId, bot_id: conv.bot_id, role: "assistant", content: redactSecrets(input.text.trim()).text, metadata: { events: redactSecretsDeep(events.filter((e) => e.type.startsWith("agent.tool"))), transcript: redactSecretsDeep(events), ...(input.turnProvider ? { provider: input.turnProvider.provider, model: input.turnProvider.model } : {}), ...(input.memberProviders?.length ? { member_providers: input.memberProviders } : {}), ...(input.extraMetadata || {}) } as never }, { onConflict: "id" });
  if (error) throw new Error(error.message);
  // The final answer is saved from here on: nothing below may throw or
  // hang, or the caller would replace a delivered result with an error
  // note (or hold the reply open past its hard ceiling).
  await promiseTimeout((async () => db.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", conv.id))(), 10_000, "conversation touch timed out").catch(() => undefined);
  const bgHandoff = events.some((e) => {
    const part = e.part as { tool_name?: string; result?: string } | undefined;
    return part?.tool_name === "start_background_task" && /"saved"\s*:\s*true/.test(part.result || "");
  });
  const waiting = !bgHandoff && hasInteractiveHandoff(events);
  const waitingTool = events.map((e) => (e.part as { tool_name?: string } | undefined)?.tool_name).find((name) => name === "ask_user" || name === "connect_app" || name === "browser" || name === "request_integration_action");
  if (input.registry && input.trackedTask.registered) {
    const { toolLedgerFromEvents, isGateReplacedText } = await import("./taskReliability");
    const gateRejected = isGateReplacedText(input.text);
    await promiseTimeout(input.registry.updateTrackedTask(db, input.trackedTask, {
      status: waiting ? "waiting_user" : gateRejected ? "failed" : "completed",
      result: input.text.trim(),
      waitingDetail: waiting ? (waitingTool === "ask_user" ? "question" : waitingTool === "browser" ? "browser" : "approval") : "",
      toolLog: toolLedgerFromEvents(events as never),
      progress: { phase: waiting ? "waiting_user" : bgHandoff ? "background_handoff" : gateRejected ? "gate_rejected" : "completed", finishedAt: new Date().toISOString() },
    }), 10_000, "tracked task close timed out").catch(() => false);
  }
  // Automatic memory (Phase 1): extract safe facts from the user's own words.
  try {
    const latestText = [...input.turnHistory].reverse().find((m) => m.role === "user")?.content;
    const userText = typeof latestText === "string" ? latestText : "";
    const { extractFacts, memoryAutoExtractCommand, saveExtractedFacts } = await import("./factExtract");
    const command = memoryAutoExtractCommand(userText);
    if (command) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: me } = await promiseTimeout(supabaseAdmin.auth.admin.getUserById(userId), 10_000, "memory setting load timed out");
      // Never write app_metadata from a failed read: it also holds the
      // sealed wallet and integration permissions.
      if (!me?.user) throw new Error("memory setting load failed");
      await promiseTimeout(supabaseAdmin.auth.admin.updateUserById(userId, { app_metadata: { ...(me.user.app_metadata || {}), memory_auto_extract: command === "on" } }), 10_000, "memory setting save timed out");
    } else if (input.appMetadata.memory_auto_extract !== false && userText && (await import("./featureFlags.server")).featureEnabled("memory_extract")) {
      const facts = extractFacts(userText);
      if (facts.length) await promiseTimeout(saveExtractedFacts(db, { userId, conversationId: conv.id, facts }), 5_000, "fact extraction timed out");
    }
  } catch (error) { console.warn("[chat] automatic memory step failed; reply unaffected", error); }
  if (input.notify) {
    const { previewText } = await import("./phonePush");
    const preview = previewText(input.text);
    if (preview) await promiseTimeout((await import("./phonePush.server")).sendPhonePush(userId, { kind: "message", id: input.rid, botName: input.bot?.name || "Ceyo", text: preview, path: "/?chat=" + encodeURIComponent(conv.group_id ? "group:" + conv.group_id : "bot:" + (conv.bot_id || "")) }), 15_000, "completion push timed out").catch(() => undefined);
  }
  return { waiting, waitingDetail: waiting ? (waitingTool === "ask_user" ? "question" : waitingTool === "browser" ? "browser" : "approval") : "", bgHandoff };
}
