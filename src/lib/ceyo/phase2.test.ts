import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Phase 2 acceptance: task reliability end to end (simulated DB).
 * Long task bot updates in chat, explicit failure, slice interruption +
 * resume with the side effect happening once, waiting_user resume/cancel,
 * second task queued, completion gate rejecting an evidence-free claim.
 */

/* In-memory Supabase stand-in (same builder surface as backgroundJobs.test). */
type Row = Record<string, any>;
const store: Record<string, Row[]> = {};
let phase2Missing = false;
let slicingMissing = false;

function orFilter(expr: string): (r: Row) => boolean {
  const parts = expr.split(",").map((part) => {
    const first = part.indexOf(".");
    const second = part.indexOf(".", first + 1);
    const col = part.slice(0, first);
    const op = part.slice(first + 1, second);
    const value = part.slice(second + 1);
    return (r: Row) => (op === "is" ? r[col] == null : op === "lte" ? String(r[col] ?? "") <= value : op === "eq" ? String(r[col] ?? "") === value : true);
  });
  return (r) => parts.some((p) => p(r));
}
function builder(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let op: "select" | "update" | "insert" | "upsert" | "delete" = "select";
  let patch: Row = {};
  let rowsIn: Row[] = [];
  let limitN = Infinity;
  let countHead = false;
  let selectCols = "";
  const schemaError = () => {
    if (slicingMissing && table === "agent_job_effects") return { code: "42P01", message: "relation does not exist" };
    if (table === "agent_jobs" && op === "select" && slicingMissing && selectCols.includes("checkpoint")) return { code: "42703", message: "column checkpoint does not exist" };
    if (table === "agent_jobs" && op === "select" && phase2Missing && selectCols.includes("kind")) return { code: "42703", message: "column kind does not exist" };
    return null;
  };
  const run = (): { data: any; error: any; count?: number } => {
    const err = schemaError();
    if (err) return { data: null, error: err };
    const rows = (store[table] ??= []);
    if (op === "insert") {
      const inserted: Row[] = [];
      for (const input of rowsIn) {
        if (table === "agent_job_effects" && rows.some((r) => r.job_id === input.job_id && r.fingerprint === input.fingerprint)) {
          return { data: null, error: { code: "23505", message: "duplicate key" } };
        }
        const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...input };
        rows.push(row);
        inserted.push(row);
      }
      return { data: inserted, error: null };
    }
    if (op === "upsert") {
      const out: Row[] = [];
      for (const input of rowsIn) {
        const existing = rows.find((r) => r.id === input.id);
        if (existing) { if (!patch.ignoreDuplicates) Object.assign(existing, input); out.push(existing); }
        else { const row = { created_at: new Date().toISOString(), ...input }; rows.push(row); out.push(row); }
      }
      return { data: out, error: null };
    }
    const hit = rows.filter((r) => filters.every((f) => f(r)));
    if (op === "update") {
      for (const row of hit) Object.assign(row, patch);
      return { data: hit, error: null };
    }
    if (op === "delete") {
      store[table] = rows.filter((r) => !hit.includes(r));
      return { data: hit, error: null };
    }
    return { data: hit.slice(0, limitN), error: null, ...(countHead ? { count: hit.length } : {}) };
  };
  const q: any = {
    select: (cols?: string, opts?: { count?: string; head?: boolean }) => { selectCols = cols || ""; if (opts?.head) countHead = true; return q; },
    update: (p: Row) => { op = "update"; patch = p; return q; },
    insert: (r: Row | Row[]) => { op = "insert"; rowsIn = Array.isArray(r) ? r : [r]; return q; },
    upsert: (r: Row | Row[], opts?: Row) => { op = "upsert"; rowsIn = Array.isArray(r) ? r : [r]; patch = opts ?? {}; return q; },
    delete: () => { op = "delete"; return q; },
    eq: (c: string, v: unknown) => { filters.push((r) => r[c] === v); return q; },
    in: (c: string, vs: unknown[]) => { filters.push((r) => vs.includes(r[c])); return q; },
    is: (c: string, v: unknown) => { filters.push((r) => (v === null ? r[c] == null : r[c] === v)); return q; },
    not: (c: string, _op: string, v: unknown) => { filters.push((r) => (v === null ? r[c] != null : r[c] !== v)); return q; },
    lt: (c: string, v: string) => { filters.push((r) => String(r[c] ?? "") < v); return q; },
    gt: (c: string, v: string) => { filters.push((r) => String(r[c] ?? "") > v); return q; },
    or: (expr: string) => { filters.push(orFilter(expr)); return q; },
    order: () => q,
    limit: (n: number) => { limitN = n; return q; },
    maybeSingle: async () => {
      const res = run();
      return { data: Array.isArray(res.data) ? res.data[0] ?? null : res.data, error: res.error };
    },
    single: async () => {
      const res = run();
      const row = Array.isArray(res.data) ? res.data[0] : res.data;
      return { data: row ?? null, error: res.error ?? (row ? null : { message: "no rows" }) };
    },
    then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) => Promise.resolve(run()).then(resolve, reject),
  };
  return q;
}
const fakeDb = {
  from: (table: string) => builder(table),
  auth: { admin: { getUserById: async () => ({ data: { user: { email: "user@example.com" } } }) } },
};

const { mockSlice, mockPush, mockEmail } = vi.hoisted(() => ({
  mockSlice: vi.fn(),
  mockPush: vi.fn(async () => 1),
  mockEmail: vi.fn(async () => ({ sent: true })),
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: fakeDb }));
vi.mock("./agentLoop.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./agentLoop.server")>();
  return { ...actual, runAgentLoopSlice: mockSlice };
});
vi.mock("./workspaceTools.server", () => ({ workspaceTools: () => [] }));
vi.mock("./phonePush.server", () => ({ sendPhonePush: mockPush }));
vi.mock("@/lib/email-templates/send-email", () => ({ sendTemplateEmail: mockEmail }));
vi.mock("./runtimeCredentials.server", () => ({ schedulerSecret: async () => "test-secret" }));
vi.mock("./usage.server", () => ({ chargeUsage: vi.fn(async () => undefined), recordDailyTokens: vi.fn(async () => undefined) }));

import {
  botTaskUpdateText, buildVoiceTaskUpdate, classifyToolResult, compareQueuedTasks, completionGate,
  detectActionRequest, detectCompletionClaims, friendlyFailureText, ledgerReport,
  looksLikeCancelRequest, looksLikePrioritizeRequest, noEvidenceGateText,
  parseVoiceTaskUpdate, taskUpdateMessageId, toolLedgerFromEvents,
} from "./taskReliability";
import { handleTaskControlMessage, registerActionTask, resetTaskRegistryProbe, updateTrackedTask } from "./taskRegistry.server";
import { resetBackgroundSlicingProbe, runJob, startLongTask } from "./backgroundJobs.server";

const JOB_ID = "123e4567-e89b-12d3-a456-426614174000";
const checkpoint = (over: Row = {}) => ({
  v: 1, messages: [{ role: "user", content: "goal" }], plan: [], stepsUsed: 15,
  toolsUsed: 3, verified: false, answer: "", toolLedger: [{ name: "web_search", status: "ok" }], ...over,
});
function seedJob(over: Row = {}): Row {
  const job: Row = {
    id: JOB_ID, user_id: "user-1", conversation_id: "conv-1", bot_id: "bot-1",
    goal: "اعمل بحث شامل عن السوق", system_prompt: "You are Sam.", status: "queued",
    cursor_at: new Date(Date.now() - 60_000).toISOString(),
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    checkpoint: null, lease_until: null, attempts: 0, next_run_at: null,
    cancel_requested_at: null, budget_steps: 200, steps_used: 0,
    deadline_at: new Date(Date.now() + 6 * 3_600_000).toISOString(),
    notified_at: null, notify_call: false, result: null, error: null,
    kind: "background", priority: 0,
    ...over,
  };
  (store.agent_jobs ??= []).push(job);
  return job;
}
const jobRow = (id = JOB_ID) => store.agent_jobs.find((j) => j.id === id)!;
const updates = () => (store.messages || []).filter((m) => m.metadata?.taskUpdate).map((m) => m.metadata.taskUpdate);

beforeEach(() => {
  for (const key of Object.keys(store)) delete store[key];
  phase2Missing = false;
  slicingMissing = false;
  resetBackgroundSlicingProbe();
  resetTaskRegistryProbe();
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
  store.conversations = [{ id: "conv-1", user_id: "user-1" }];
  store.profiles = [{ id: "user-1", primary_bot_id: "bot-1" }];
  store.bots = [{ id: "bot-1", name: "Sam", look: null }];
  store.messages = [];
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("phase 2 detection + gate (pure)", () => {
  it("detects action asks server-side; conversation and control words are not tasks", () => {
    expect(detectActionRequest("ابعت رسالة لسارة وقولها الاجتماع اتأجل").isAction).toBe(true);
    expect(detectActionRequest("ازيك عامل ايه؟").isAction).toBe(false);
    expect(detectActionRequest("الغيها").cancel).toBe(true);
    expect(detectActionRequest("كمل").resume).toBe(true);
    expect(detectActionRequest("اعمل ده بسرعة، عاجل").priority).toBeGreaterThan(0);
    expect(detectActionRequest("اشتغل عليها في الخلفية").kind).toBe("background");
  });

  it("completion gate rejects a done claim with no tool evidence", () => {
    const gate = completionGate({ text: "خلصت، بعتها خلاص.", ledger: [], actionAsk: true, lang: "ar" });
    expect(gate.allowed).toBe(false);
    expect(gate.text).not.toContain("بعتها خلاص");
    expect(gate.text).toContain("لسه ما نفذتش");
  });

  it("gate allows an evidenced claim and exposes a hidden partial failure from the ledger", () => {
    const ok = completionGate({ text: "خلصت البحث.", ledger: [{ name: "web_search", status: "ok" }], actionAsk: true, lang: "ar" });
    expect(ok.allowed).toBe(true);
    expect(ok.text).toBe("خلصت البحث.");
    const partial = completionGate({
      text: "خلصت كل حاجة.",
      ledger: [{ name: "web_search", status: "ok" }, { name: "publish_website", status: "error" }],
      actionAsk: true, lang: "ar",
    });
    expect(partial.allowed).toBe(true);
    expect(partial.text).toContain("اللي ما تمش");
    expect(partial.notDone.length).toBe(1);
  });

  it("failure text is plain, offers retry, and never leaks raw codes", () => {
    const text = friendlyFailureText("provider 500: {\"error\":\"internal\"} at runSlice", "ar");
    expect(text).toContain("حاول تاني");
    expect(text).not.toContain("500");
    expect(text).not.toContain("provider");
  });

  it("bot updates are short, deterministic-id, and voice packets round-trip", () => {
    // Silent queueing: plain got-it, no queue/order/"when current finishes".
    expect(botTaskUpdateText("queued", "ar")).toContain("وصلتني وهعملها لك");
    expect(botTaskUpdateText("queued", "ar")).not.toContain("أول ما اللي شغالة تخلص");
    expect(botTaskUpdateText("queued", "en").toLowerCase()).not.toContain("queue");
    expect(botTaskUpdateText("queued", "en")).not.toContain("current task finishes");
    expect(taskUpdateMessageId(JOB_ID, "milestone", "plan-1")).toBe(taskUpdateMessageId(JOB_ID, "milestone", "plan-1"));
    expect(taskUpdateMessageId(JOB_ID, "milestone", "plan-1")).not.toBe(taskUpdateMessageId(JOB_ID, "milestone", "plan-2"));
    const packet = buildVoiceTaskUpdate(JOB_ID, "failed", "ar", "network");
    expect(packet.speak).toBe(true);
    expect(parseVoiceTaskUpdate(JSON.stringify(packet))?.kind).toBe("failed");
    expect(parseVoiceTaskUpdate('{"type":"nope"}')).toBeNull();
    const sorted = [{ priority: 0, created_at: "2026-01-01" }, { priority: 10, created_at: "2026-01-02" }].sort(compareQueuedTasks);
    expect(sorted[0].priority).toBe(10);
  });

  it("cancel words include أوقف/إيقاف/pause/أجلها; prioritize words are detected", () => {
    for (const t of ["أوقف", "اوقف", "إيقاف المهمة", "أجلها", "pause", "pause the task"]) {
      expect(looksLikeCancelRequest(t), t).toBe(true);
    }
    expect(looksLikeCancelRequest("اعمل بحث عن السوق")).toBe(false);
    for (const t of ["دي الأول", "قدمها", "خليها الأول", "اعمل دي الأول", "do this first", "prioritize this"]) {
      expect(looksLikePrioritizeRequest(t), t).toBe(true);
    }
    expect(looksLikePrioritizeRequest("اعمل بحث عن السوق")).toBe(false);
  });
});

describe("phase 2 registry (simulated DB)", () => {
  it("registers every detected action durably and closes it from the ledger", async () => {
    const task = await registerActionTask(fakeDb, { userId: "user-1", botId: "bot-1", conversationId: "conv-1", text: "ابحث عن أسعار الشقق في المعادي", source: "chat" });
    expect(task.registered).toBe(true);
    expect(jobRow(task.jobId).kind).toBe("tracked");
    expect(jobRow(task.jobId).status).toBe("running");
    await updateTrackedTask(fakeDb, task, { status: "waiting_user", waitingDetail: "question", toolLog: [{ name: "web_search", status: "ok" }] });
    expect(jobRow(task.jobId).status).toBe("waiting_user");
    expect(jobRow(task.jobId).waiting_detail).toBe("question");
    await updateTrackedTask(fakeDb, task, { status: "completed", result: "done" });
    expect(jobRow(task.jobId).status).toBe("completed");

    const chat = await registerActionTask(fakeDb, { userId: "user-1", botId: "bot-1", conversationId: "conv-1", text: "ازيك؟", source: "chat" });
    expect(chat.registered).toBe(false);
  });

  it("fail-soft legacy mode registers tracked rows; phase0-only mode honestly skips", async () => {
    phase2Missing = true;
    slicingMissing = true;
    const legacy = await registerActionTask(fakeDb, { userId: "user-1", botId: "bot-1", conversationId: "conv-1", text: "ابحث عن حاجة", source: "telegram" });
    expect(legacy.registered).toBe(true);
    expect(jobRow(legacy.jobId).status).toBe("tracked");

    resetTaskRegistryProbe();
    resetBackgroundSlicingProbe();
    slicingMissing = false; // phase 0/1 applied, phase 2 not
    const skipped = await registerActionTask(fakeDb, { userId: "user-1", botId: "bot-1", conversationId: "conv-1", text: "ابحث عن حاجة تانية", source: "chat" });
    expect(skipped.registered).toBe(false);
    expect(skipped.reason).toBe("schema_pending");
  });
});

describe("phase 2 background task updates", () => {
  it("long queued task: bot posts started + milestone in chat, then the clear result", async () => {
    seedJob({ created_at: new Date(Date.now() - 10 * 60_000).toISOString() });
    mockSlice.mockResolvedValueOnce({ done: false, reason: "slice", checkpoint: checkpoint({ plan: ["[x] جمع البيانات", "كتابة التقرير"] }), stepsUsed: 15 });
    expect(await runJob(JOB_ID, "https://app.example")).toBe("slice_done");
    expect(updates()).toContain("started");
    expect(updates()).toContain("milestone");

    mockSlice.mockResolvedValueOnce({ done: true, text: "التقرير جاهز: السوق نازل ٣٪.", stepsUsed: 22, toolLedger: [{ name: "web_search", status: "ok" }] });
    expect(await runJob(JOB_ID, "https://app.example")).toBe("completed");
    const final = store.messages.find((m) => m.id === JOB_ID);
    expect(final.content).toContain("التقرير جاهز");
    expect(jobRow().status).toBe("completed");
    // No duplicate started/milestone messages.
    expect(updates().filter((u) => u === "started")).toHaveLength(1);
    expect(updates().filter((u) => u === "milestone")).toHaveLength(1);
  });

  it("terminal failure reaches the user explicitly in chat + push, plain words", async () => {
    seedJob({ attempts: 3 });
    mockSlice.mockRejectedValue(new Error("provider 500 internal_error stack"));
    expect(await runJob(JOB_ID, "https://app.example")).toBe("failed");
    expect(jobRow().status).toBe("failed");
    const failure = store.messages.find((m) => m.metadata?.taskUpdate === "failed");
    expect(failure).toBeTruthy();
    expect(failure.content).toContain("حاول تاني");
    expect(failure.content).not.toContain("500");
    expect(mockPush).toHaveBeenCalled();
  });

  it("budget ending delivers an honest ledger report, not a fake completion", async () => {
    seedJob({ steps_used: 200, budget_steps: 200, checkpoint: checkpoint({ stepsUsed: 200, answer: "جزء من التقرير" }) });
    mockSlice.mockResolvedValue({
      done: false, reason: "slice", stepsUsed: 202,
      checkpoint: checkpoint({ stepsUsed: 202, answer: "جزء من التقرير", toolLedger: [{ name: "web_search", status: "ok" }, { name: "publish_website", status: "error" }] }),
    });
    expect(await runJob(JOB_ID, "https://app.example")).toBe("completed_partial");
    expect(jobRow().status).toBe("failed");
    const final = store.messages.find((m) => m.id === JOB_ID);
    expect(final.content).toContain("اللي تم فعلًا");
    expect(final.content).toContain("اللي ما تمش");
    expect(final.content).toContain("كمل");
  });
});

describe("phase 2 queue + waiting_user", () => {
  it("second task queues, cannot jump the head, and starts after it finishes", async () => {
    seedJob({ status: "running", lease_until: new Date(Date.now() + 60_000).toISOString() });
    const second = await startLongTask({ origin: "https://app.example", system: "s", goal: "مهمة تانية", userId: "user-1", conversationId: "conv-1", botId: "bot-1", cursorAt: new Date().toISOString() });
    expect(second.queued).toBe(true);
    expect(updates()).toContain("queued");
    // Claim guard: the queued task cannot run over the head.
    expect(await runJob(second.jobId, "https://app.example")).toBe("queued_behind");
    expect(jobRow(second.jobId).status).toBe("queued");
    expect(mockSlice).not.toHaveBeenCalled();

    // Head finishes (simulate its slice completing), promotion triggers next.
    jobRow().status = "queued";
    mockSlice.mockResolvedValueOnce({ done: true, text: "الأولى خلصت.", stepsUsed: 10 });
    expect(await runJob(JOB_ID, "https://app.example")).toBe("completed");
    const triggerBodies = (fetch as any).mock.calls.map((c: any[]) => String(c[1]?.body ?? ""));
    expect(triggerBodies.some((b: string) => b.includes(second.jobId))).toBe(true);

    mockSlice.mockResolvedValueOnce({ done: true, text: "التانية خلصت.", stepsUsed: 5 });
    expect(await runJob(second.jobId, "https://app.example")).toBe("completed");
    expect(jobRow(second.jobId).status).toBe("completed");
  });

  it("waiting_user resumes on the user's reply and cancels on explicit cancel", async () => {
    seedJob({ status: "waiting_user", error: "waiting:question" });
    const resumed = await handleTaskControlMessage(fakeDb, { userId: "user-1", conversationId: "conv-1", text: "أيوه، اختار الأول", origin: "https://app.example" });
    expect(resumed.action).toBe("resumed");
    expect(jobRow().status).toBe("queued");

    jobRow().status = "waiting_user";
    const cancelled = await handleTaskControlMessage(fakeDb, { userId: "user-1", conversationId: "conv-1", text: "الغيها" });
    expect(cancelled.action).toBe("cancelled");
    expect(jobRow().status).toBe("cancelled");
    expect(updates()).toContain("cancelled");
  });

  it("unknown-effect pause only resumes on an explicit continue", async () => {
    seedJob({ status: "waiting_user", error: "waiting:unknown_effect" });
    store.agent_job_effects = [{ id: "e1", job_id: JOB_ID, fingerprint: "f", tool_name: "send_thing", status: "started" }];
    const ordinary = await handleTaskControlMessage(fakeDb, { userId: "user-1", conversationId: "conv-1", text: "تمام شكرا" });
    expect(ordinary.handled).toBe(false);
    expect(jobRow().status).toBe("waiting_user");
    expect(store.agent_job_effects[0].status).toBe("started");

    const explicit = await handleTaskControlMessage(fakeDb, { userId: "user-1", conversationId: "conv-1", text: "كمل", origin: "https://app.example" });
    expect(explicit.action).toBe("resumed");
    expect(jobRow().status).toBe("queued");
    expect(store.agent_job_effects[0].status).toBe("acknowledged");
  });
});

describe("phase 2 slice interruption + completion gate in the loop", () => {
  const reply = (delta: object) => new Response(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
  const toolCall = (name: string, args: object = {}) =>
    reply({ tool_calls: [{ index: 0, id: `c-${Math.random()}`, function: { name, arguments: JSON.stringify(args) } }] });

  it("killed slice resumes from checkpoint; the side effect happens once (DB ledger)", async () => {
    const actual = await vi.importActual<typeof import("./agentLoop.server")>("./agentLoop.server");
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const send = vi.fn(async () => "sent-ok");
    // Simulated agent_job_effects table.
    const effectsTable = new Map<string, { status: string; result?: string }>();
    const effects = {
      check: async (fp: string) => {
        const row = effectsTable.get(fp);
        if (!row) return null;
        return row.status === "done" ? { status: "done" as const, result: row.result ?? "" } : { status: "unknown" as const };
      },
      start: async (fp: string) => { if (!effectsTable.has(fp)) effectsTable.set(fp, { status: "started" }); },
      done: async (fp: string, result: string) => { effectsTable.set(fp, { status: "done", result }); },
    };
    const extras = [{ name: "send_thing", def: { type: "function", function: { name: "send_thing", parameters: { type: "object", properties: {} } } }, run: send }];
    const fetcher = vi.fn().mockImplementation(async () => toolCall("send_thing", { to: "sara", text: "hi" }));
    vi.stubGlobal("fetch", fetcher);
    // Slice 1 is "killed" at its step boundary after the effect.
    const first = await actual.runAgentLoopSlice("Partner", [{ role: "user", content: "ابعت الرسالة لسارة" }], () => {}, new AbortController().signal, async () => [], {
      extras, slice: { maxSteps: 1, deadlineMs: 60_000, effects },
    });
    expect(first.done).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
    if (first.done) throw new Error("unreachable");
    expect(first.checkpoint.toolLedger).toEqual([{ name: "send_thing", status: "ok", category: "send", evidence: true }]);

    // Resume re-issues the identical call: ledger replays, no second send.
    fetcher.mockReset();
    fetcher.mockResolvedValueOnce(toolCall("send_thing", { text: "hi", to: "sara" }));
    fetcher.mockResolvedValueOnce(reply({ content: "الرسالة وصلت لسارة." }));
    fetcher.mockResolvedValueOnce(reply({ content: "الرسالة وصلت لسارة." }));
    const second = await actual.runAgentLoopSlice("Partner", [{ role: "user", content: "ابعت الرسالة لسارة" }], () => {}, new AbortController().signal, async () => [], {
      extras, slice: { maxSteps: 5, deadlineMs: 60_000, effects, resume: first.checkpoint },
    });
    expect(second.done).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("printed ask_user inside a slice pauses as waiting_user instead of completing", async () => {
    const actual = await vi.importActual<typeof import("./agentLoop.server")>("./agentLoop.server");
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => reply({ content: 'تمام، اختار:\n[ask_user(question="تحب أنهي لون؟", options=["أحمر", "أزرق"])]' })));
    const outcome = await actual.runAgentLoopSlice("Partner", [{ role: "user", content: "صمم لوجو" }], () => {}, new AbortController().signal, async () => [], {
      slice: { maxSteps: 5, deadlineMs: 60_000 },
    });
    expect(outcome.done).toBe(false);
    if (outcome.done) throw new Error("unreachable");
    expect(outcome.reason).toBe("waiting_user");
    expect(outcome.detail).toBe("question");
  });

  it("loop gate holds an evidence-free done claim and delivers the honest note", async () => {
    const actual = await vi.importActual<typeof import("./agentLoop.server")>("./agentLoop.server");
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    // Model claims done twice without ever calling a tool.
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => reply({ content: "خلصت، بعتها لسارة خلاص." })));
    const text = await actual.runAgentLoop("Partner", [{ role: "user", content: "ابعت رسالة لسارة" }], () => {}, new AbortController().signal, async () => [], { maxSteps: 6 });
    expect(text).toContain("لسه ما نفذتش");
    expect(text).not.toContain("بعتها لسارة خلاص");
  });
});

describe("item 8: semantic completion gate", () => {
  it("JSON failures, approval cards, blocked pages, disabled tools and empty searches are non-evidence", () => {
    const cases: [string, string][] = [
      ["remember", JSON.stringify({ saved: false, note: "refused" })],
      ["request_integration_action", JSON.stringify({ executed: false, denied: true, note: "denied" })],
      ["request_integration_action", JSON.stringify({ type: "ceyo.widget", widget: "integration_approval", data: { id: "r1" } })],
      ["connect_app", JSON.stringify({ type: "ceyo.widget", widget: "connect_app", data: {} })],
      ["browser", "Just a moment... Verify you are human. captcha"],
      ["delegate_to_bot", JSON.stringify({ delegated: false, note: "paused" })],
      ["web_search", JSON.stringify({ results: [] })],
      ["web_search", "No results found"],
      ["http_request", JSON.stringify({ error: "upstream 500" })],
      ["browser", "This tool is disabled for this bot"],
    ];
    for (const [name, result] of cases) {
      expect(classifyToolResult(name, "ok", result).evidence, `${name}: ${result}`).toBe(false);
    }
    expect(classifyToolResult("message_person", "ok", JSON.stringify({ sent: true, to: "@sara" })).evidence).toBe(true);
    expect(classifyToolResult("web_search", "ok", "ticket 3000 EGP Thursday").evidence).toBe(true);
    // Ledger built from events carries the semantic verdict.
    const ledger = toolLedgerFromEvents([
      { type: "agent.tool_result", part: { tool_name: "remember", status: "ok", result: '{"saved":false}' } },
      { type: "agent.tool_result", part: { tool_name: "web_search", status: "ok", result: "results here" } },
    ] as never);
    expect(ledger[0].evidence).toBe(false);
    expect(ledgerReport(ledger, "en")).toContain("What didn’t");
  });

  it("widened claims need matching evidence: search/calculate never prove send/book", () => {
    for (const text of ["تم الحجز خلاص", "عملتها", "جاهز.", "أرسلت الرسالة", "I sent it", "The site is live"]) {
      expect(detectCompletionClaims(text).length, text).toBeGreaterThan(0);
    }
    const searchOnly = [{ name: "web_search", status: "ok" as const }];
    expect(completionGate({ text: "بعتها لسارة خلاص.", ledger: searchOnly, actionAsk: true, lang: "ar" }).allowed).toBe(false);
    expect(completionGate({ text: "تم الحجز.", ledger: [{ name: "calculate", status: "ok" }], actionAsk: true, lang: "ar" }).allowed).toBe(false);
    expect(completionGate({ text: "The site is live.", ledger: searchOnly, actionAsk: true, lang: "en" }).allowed).toBe(false);
    // Matching / action evidence satisfies the claim.
    expect(completionGate({ text: "بعتها لسارة خلاص.", ledger: [{ name: "message_person", status: "ok" }], actionAsk: true, lang: "ar" }).allowed).toBe(true);
    expect(completionGate({ text: "تم الحجز.", ledger: [{ name: "request_integration_action", status: "ok" }], actionAsk: true, lang: "ar" }).allowed).toBe(true);
    expect(completionGate({ text: "خلصت البحث.", ledger: searchOnly, actionAsk: true, lang: "ar" }).allowed).toBe(true);
  });

  it("admitting incompleteness no longer rescues a zero-evidence claim; negated claims pass", () => {
    const gate = completionGate({ text: "بعتها بس لسه ما وصلتش.", ledger: [], actionAsk: true, lang: "ar" });
    expect(gate.allowed).toBe(false);
    expect(gate.text).toContain("لسه ما نفذتش");
    const honest = completionGate({ text: "لسه ما بعتش الرسالة، محتاج عنوانها.", ledger: [], actionAsk: true, lang: "ar" });
    expect(honest.allowed).toBe(true);
    const honestEn = completionGate({ text: "Not done yet — I still need the address.", ledger: [], actionAsk: true, lang: "en" });
    expect(honestEn.allowed).toBe(true);
  });

  it("background job whose final claim is gate-blocked delivers failed, no finished notice", async () => {
    seedJob({ goal: "ابعت رسالة لسارة" });
    mockSlice.mockResolvedValueOnce({ done: true, text: "خلصت، بعتها لسارة خلاص.", stepsUsed: 4, toolLedger: [{ name: "web_search", status: "ok" }] });
    expect(await runJob(JOB_ID, "https://app.example")).toBe("failed");
    expect(jobRow().status).toBe("failed");
    expect(jobRow().error).toBe("completion_gate_no_evidence");
    expect(store.messages.find((m) => m.id === JOB_ID).content).toContain("لسه ما نفذتش");
    expect(mockEmail).not.toHaveBeenCalled();
  });

  it("background job delivering the gate replacement text is failed, not completed", async () => {
    seedJob({ goal: "ابعت رسالة لسارة" });
    mockSlice.mockResolvedValueOnce({ done: true, text: noEvidenceGateText("ar"), stepsUsed: 4, toolLedger: [] });
    expect(await runJob(JOB_ID, "https://app.example")).toBe("failed");
    expect(jobRow().status).toBe("failed");
    expect(mockEmail).not.toHaveBeenCalled();
  });
});

describe("items 4: stop / prioritize / continue wiring", () => {
  it("cancel acts on a RUNNING background task (stop recorded, honest note)", async () => {
    seedJob({ status: "running", lease_until: new Date(Date.now() + 60_000).toISOString() });
    const res = await handleTaskControlMessage(fakeDb, { userId: "user-1", conversationId: "conv-1", text: "وقفها" });
    expect(res.action).toBe("cancelled");
    expect(jobRow().cancel_requested_at).toBeTruthy();
    expect(res.note).toContain("بتقف");
  });

  it("cancel acts on a QUEUED background task and confirms in chat", async () => {
    seedJob({ status: "queued" });
    const res = await handleTaskControlMessage(fakeDb, { userId: "user-1", conversationId: "conv-1", text: "الغيها" });
    expect(res.action).toBe("cancelled");
    expect(jobRow().status).toBe("cancelled");
    expect(updates()).toContain("cancelled");
  });

  it("prioritize bumps the LATEST queued task above the others", async () => {
    seedJob({ status: "queued", priority: 5, created_at: new Date(Date.now() - 120_000).toISOString() });
    const latest = seedJob({
      id: "223e4567-e89b-12d3-a456-426614174000", status: "queued", priority: 0,
      created_at: new Date(Date.now() - 60_000).toISOString(),
    });
    const res = await handleTaskControlMessage(fakeDb, { userId: "user-1", conversationId: "conv-1", text: "دي الأول" });
    expect(res.action).toBe("prioritized");
    expect(res.jobId).toBe(latest.id);
    expect(jobRow(latest.id).priority).toBeGreaterThan(5);
    expect(res.note).not.toContain("queue");
  });

  it("continue reopens a FAILED tracked task with goal + tool log + plan in the note", async () => {
    seedJob({
      kind: "tracked", status: "failed", goal: "اعمل تقرير السوق وانشره",
      tool_log: [{ name: "web_search", status: "ok" }, { name: "publish_website", status: "error" }],
      progress: { phase: "failed", plan: ["[x] جمع البيانات", "نشر التقرير"] },
      result: "جزء من التقرير",
    });
    const res = await handleTaskControlMessage(fakeDb, { userId: "user-1", conversationId: "conv-1", text: "كمل" });
    expect(res.action).toBe("resumed");
    expect(jobRow().status).toBe("running");
    expect(res.note).toContain("اعمل تقرير السوق وانشره");
    expect(res.note).toContain("البحث");
    expect(res.note).toContain("نشر التقرير");
  });

  it("continue reopens a STALE running tracked task; ordinary replies do not", async () => {
    seedJob({
      kind: "tracked", status: "running", goal: "راجع كل الملفات",
      updated_at: new Date(Date.now() - 30 * 60_000).toISOString(),
      created_at: new Date(Date.now() - 40 * 60_000).toISOString(),
    });
    const ordinary = await handleTaskControlMessage(fakeDb, { userId: "user-1", conversationId: "conv-1", text: "تمام شكرا" });
    expect(ordinary.handled).toBe(false);
    const res = await handleTaskControlMessage(fakeDb, { userId: "user-1", conversationId: "conv-1", text: "حاول تاني" });
    expect(res.action).toBe("resumed");
    expect(res.note).toContain("راجع كل الملفات");
  });

  it("continue reopens a FAILED background job as queued from its checkpoint", async () => {
    seedJob({ status: "failed", error: "boom", attempts: 3, checkpoint: checkpoint() });
    store.messages.push({ id: JOB_ID, user_id: "user-1", conversation_id: "conv-1", role: "assistant", content: "نتيجة جزئية" });
    const res = await handleTaskControlMessage(fakeDb, { userId: "user-1", conversationId: "conv-1", text: "كمل", origin: "https://app.example" });
    expect(res.action).toBe("resumed");
    expect(jobRow().status).toBe("queued");
    expect(jobRow().attempts).toBe(0);
    expect(jobRow().checkpoint).toBeTruthy();
    // Old delivered final removed so the new result can land under the same id.
    expect(store.messages.find((m) => m.id === JOB_ID)).toBeUndefined();
  });
});
