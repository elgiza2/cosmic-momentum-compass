import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** In-memory Supabase stand-in: just the builder surface backgroundJobs uses. */
type Row = Record<string, any>;
const store: Record<string, Row[]> = {};
let schemaMissing = false;

function matches(row: Row, filters: ((r: Row) => boolean)[]) {
  return filters.every((f) => f(row));
}
function orFilter(expr: string): (r: Row) => boolean {
  const parts = expr.split(",").map((part) => {
    const first = part.indexOf(".");
    const second = part.indexOf(".", first + 1);
    const col = part.slice(0, first);
    const op = part.slice(first + 1, second);
    const value = part.slice(second + 1);
    return (r: Row) => (op === "is" ? r[col] == null : op === "lte" ? String(r[col] ?? "") <= value : true);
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
  const missing = () => schemaMissing && (table === "agent_job_effects");
  const run = (): { data: any; error: any; count?: number } => {
    if (missing()) return { data: null, error: { code: "42P01", message: `relation "${table}" does not exist` } };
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
    const hit = rows.filter((r) => matches(r, filters));
    if (op === "update") {
      for (const row of hit) Object.assign(row, patch);
      return { data: hit, error: null };
    }
    if (op === "delete") {
      store[table] = rows.filter((r) => !hit.includes(r));
      return { data: hit, error: null };
    }
    const sliced = hit.slice(0, limitN);
    return { data: sliced, error: null, ...(countHead ? { count: hit.length } : {}) };
  };
  const q: any = {
    select: (_cols?: string, opts?: { count?: string; head?: boolean }) => { if (opts?.head) countHead = true; return q; },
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
      if (schemaMissing && table === "agent_jobs" && op === "select") return { data: null, error: { code: "42703", message: "column checkpoint does not exist" } };
      const res = run();
      return { data: Array.isArray(res.data) ? res.data[0] ?? null : res.data, error: res.error };
    },
    single: async () => {
      const res = run();
      const row = Array.isArray(res.data) ? res.data[0] : res.data;
      return { data: row ?? null, error: res.error ?? (row ? null : { message: "no rows" }) };
    },
    then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) => {
      if (schemaMissing && table === "agent_jobs" && op === "select") {
        return Promise.resolve({ data: null, error: { code: "42703", message: "column checkpoint does not exist" } }).then(resolve, reject);
      }
      return Promise.resolve(run()).then(resolve, reject);
    },
  };
  return q;
}
const fakeDb = {
  from: (table: string) => builder(table),
  auth: { admin: { getUserById: async () => ({ data: { user: { email: "user@example.com" } } }) } },
};

const { mockSlice, mockLegacy, mockPush, mockEmail } = vi.hoisted(() => ({
  mockSlice: vi.fn(),
  mockLegacy: vi.fn(),
  mockPush: vi.fn(async () => 1),
  mockEmail: vi.fn(async () => ({ sent: true })),
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: fakeDb }));
vi.mock("./agentLoop.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./agentLoop.server")>();
  return { ...actual, runAgentLoopSlice: mockSlice, runAgentLoop: mockLegacy };
});
vi.mock("./workspaceTools.server", () => ({ workspaceTools: () => [] }));
vi.mock("./phonePush.server", () => ({ sendPhonePush: mockPush }));
vi.mock("@/lib/email-templates/send-email", () => ({ sendTemplateEmail: mockEmail }));
vi.mock("./runtimeCredentials.server", () => ({ schedulerSecret: async () => "test-secret" }));

import { resetTaskRegistryProbe } from "./taskRegistry.server";
import {
  cancelBackgroundJob, resetBackgroundSlicingProbe, resumeBackgroundJob,
  runDueJobs, runJob, startLongTask,
} from "./backgroundJobs.server";

const JOB_ID = "123e4567-e89b-12d3-a456-426614174000";
const checkpoint = { v: 1, messages: [{ role: "user", content: "goal" }], plan: [], stepsUsed: 15, toolsUsed: 3, verified: false, answer: "" };

function seedJob(over: Row = {}): Row {
  const job: Row = {
    id: JOB_ID, user_id: "user-1", conversation_id: "conv-1", bot_id: "bot-1",
    goal: "Research the market", system_prompt: "You are Sam.", status: "queued",
    cursor_at: new Date(Date.now() - 60_000).toISOString(),
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    checkpoint: null, lease_until: null, attempts: 0, next_run_at: null,
    cancel_requested_at: null, budget_steps: 200, steps_used: 0,
    deadline_at: new Date(Date.now() + 6 * 3_600_000).toISOString(),
    notified_at: null, notify_call: false, result: null, error: null,
    ...over,
  };
  (store.agent_jobs ??= []).push(job);
  return job;
}
const jobRow = () => store.agent_jobs.find((j) => j.id === JOB_ID)!;

describe("sliced background jobs", () => {
  beforeEach(() => {
    for (const key of Object.keys(store)) delete store[key];
    schemaMissing = false;
    resetBackgroundSlicingProbe();
    resetTaskRegistryProbe();
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
    store.conversations = [{ id: "conv-1", user_id: "user-1" }];
    store.profiles = [{ id: "user-1", primary_bot_id: "bot-1" }];
    store.bots = [{ id: "bot-1", name: "Sam", look: null }];
  });
  afterEach(() => vi.unstubAllGlobals());

  it("runs one slice, saves the checkpoint, requeues and chains the next slice", async () => {
    seedJob();
    mockSlice.mockResolvedValue({ done: false, reason: "slice", checkpoint, stepsUsed: 15 });
    const status = await runJob(JOB_ID, "https://app.example");
    expect(status).toBe("slice_done");
    expect(jobRow().status).toBe("queued");
    expect(jobRow().steps_used).toBe(15);
    expect(jobRow().checkpoint.stepsUsed).toBe(15);
    expect(fetch).toHaveBeenCalledWith("https://app.example/api/public/ceyo-jobs", expect.anything());
  });

  it("delivers completion once with push + email and no call unless opted in", async () => {
    seedJob();
    mockSlice.mockResolvedValue({ done: true, text: "All done, here is the report.", stepsUsed: 20 });
    expect(await runJob(JOB_ID, "https://app.example")).toBe("completed");
    expect(jobRow().status).toBe("completed");
    expect(store.messages.filter((m) => m.id === JOB_ID)).toHaveLength(1);
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockEmail).toHaveBeenCalledWith("task_completed", "user@example.com", expect.anything());
    expect(store.agent_calls ?? []).toHaveLength(0);
  });

  it("rings only when notify_call was opted in", async () => {
    seedJob({ notify_call: true });
    mockSlice.mockResolvedValue({ done: true, text: "Done.", stepsUsed: 5 });
    await runJob(JOB_ID, "https://app.example");
    expect(store.agent_calls).toHaveLength(1);
    expect(store.agent_calls[0].status).toBe("ringing");
  });

  it("pauses as waiting_user and notifies once", async () => {
    seedJob();
    mockSlice.mockResolvedValue({ done: false, reason: "waiting_user", detail: "browser", checkpoint, stepsUsed: 4 });
    expect(await runJob(JOB_ID, "https://app.example")).toBe("waiting_user");
    expect(jobRow().status).toBe("waiting_user");
    expect(store.messages.some((m) => m.metadata?.waiting === "browser")).toBe(true);
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it("pauses on quota until tomorrow instead of failing", async () => {
    seedJob();
    mockSlice.mockResolvedValue({ done: false, reason: "quota", checkpoint, stepsUsed: 9 });
    expect(await runJob(JOB_ID, "https://app.example")).toBe("quota_paused");
    expect(jobRow().status).toBe("queued");
    expect(new Date(jobRow().next_run_at).getTime()).toBeGreaterThan(Date.now());
    expect(store.messages.some((m) => m.metadata?.waiting === "quota")).toBe(true);
  });

  it("retries a failed slice with backoff when no effect outcome is unknown", async () => {
    seedJob();
    mockSlice.mockRejectedValue(new Error("provider down"));
    expect(await runJob(JOB_ID, "https://app.example")).toBe("retry_queued");
    expect(jobRow().status).toBe("queued");
    expect(jobRow().attempts).toBe(1);
    expect(new Date(jobRow().next_run_at).getTime()).toBeGreaterThan(Date.now());
  });

  it("pauses for the user instead of retrying past an unknown effect", async () => {
    seedJob();
    store.agent_job_effects = [{ id: "e1", job_id: JOB_ID, fingerprint: "f", tool_name: "send_thing", status: "started" }];
    mockSlice.mockRejectedValue(new Error("worker died mid-send"));
    expect(await runJob(JOB_ID, "https://app.example")).toBe("waiting_user");
    expect(jobRow().status).toBe("waiting_user");
  });

  it("tick recovers an expired lease and resumes from checkpoint", async () => {
    seedJob({ status: "running", lease_until: new Date(Date.now() - 60_000).toISOString(), checkpoint });
    mockSlice.mockResolvedValue({ done: true, text: "Resumed and finished.", stepsUsed: 16 });
    const out = await runDueJobs("https://app.example");
    expect(out).toEqual([{ id: JOB_ID, status: "completed" }]);
    expect(mockSlice.mock.calls[0][5].slice.resume.stepsUsed).toBe(15);
  });

  it("tick pauses an expired lease with unknown effects instead of resuming", async () => {
    seedJob({ status: "running", lease_until: new Date(Date.now() - 60_000).toISOString(), checkpoint });
    store.agent_job_effects = [{ id: "e1", job_id: JOB_ID, fingerprint: "f", tool_name: "send_thing", status: "started" }];
    const out = await runDueJobs("https://app.example");
    expect(out).toEqual([]);
    expect(jobRow().status).toBe("waiting_user");
    expect(mockSlice).not.toHaveBeenCalled();
  });

  it("queues a second task behind the running one instead of swallowing it", async () => {
    seedJob({ status: "running", lease_until: new Date(Date.now() + 60_000).toISOString() });
    const started = await startLongTask({ origin: "https://app.example", system: "s", goal: "another", userId: "user-1", conversationId: "conv-1", botId: "bot-1", cursorAt: new Date().toISOString() });
    expect(started.queued).toBe(true);
    expect(started.position).toBe(2);
    expect(started.jobId).not.toBe(JOB_ID);
    expect(store.agent_jobs).toHaveLength(2);
    expect(store.agent_jobs[1].status).toBe("queued");
    // The bot itself tells the user in the chat that it is queued.
    expect(store.messages.some((m) => m.metadata?.taskUpdate === "queued")).toBe(true);
  });

  it("cancel closes a queued job; resume acknowledges effects and requeues", async () => {
    seedJob();
    expect(await cancelBackgroundJob(JOB_ID, "user-1")).toEqual({ status: "cancelled" });
    expect(jobRow().status).toBe("cancelled");

    jobRow().status = "waiting_user";
    jobRow().cancel_requested_at = null;
    store.agent_job_effects = [{ id: "e1", job_id: JOB_ID, fingerprint: "f", tool_name: "send_thing", status: "started" }];
    expect(await resumeBackgroundJob(JOB_ID, "user-1", "https://app.example")).toEqual({ status: "queued" });
    expect(store.agent_job_effects[0].status).toBe("acknowledged");
    expect(jobRow().status).toBe("queued");
  });

  it("falls back to the legacy single run until the schema lands", async () => {
    schemaMissing = true;
    seedJob();
    mockLegacy.mockResolvedValue("Legacy result.");
    expect(await runJob(JOB_ID, "https://app.example")).toBe("completed");
    expect(mockSlice).not.toHaveBeenCalled();
    expect(jobRow().status).toBe("completed");
    expect(store.messages.filter((m) => m.id === JOB_ID)).toHaveLength(1);
  });
});
