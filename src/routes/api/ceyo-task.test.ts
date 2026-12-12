import { describe, expect, it, vi, beforeEach } from "vitest";
import { handlersOf, post, fakeAuth, makeDb, makeQuery } from "./testHelpers";

const { mockAuth, mockIsStalled, mockNote, mockAdmin, mockJobs } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockIsStalled: vi.fn(),
  mockNote: vi.fn(),
  mockAdmin: { from: vi.fn() },
  mockJobs: {
    backgroundSlicingReady: vi.fn(async () => false),
    cancelBackgroundJob: vi.fn(async () => ({ status: "cancelled" })),
    resumeBackgroundJob: vi.fn(async () => ({ status: "queued" })),
  },
}));
vi.mock("@/lib/ceyo/auth.server", () => ({ authenticate: mockAuth }));
vi.mock("@/lib/ceyo/jobHealth", () => ({ isStalledJob: mockIsStalled, stalledJobNote: mockNote }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: mockAdmin }));
vi.mock("@/lib/ceyo/backgroundJobs.server", () => mockJobs);

import { Route } from "./ceyo-task";

const UUID = "123e4567-e89b-12d3-a456-426614174000";
const call = (body: unknown) => post(Route, body, { url: "https://x/api/ceyo-task" });

describe("POST /api/ceyo-task", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue(fakeAuth(makeDb(), "user-1"));
    mockIsStalled.mockReturnValue(false);
    mockNote.mockReturnValue("Task interrupted note");
    mockAdmin.from.mockReturnValue(makeQuery({ maybeSingle: null }));
  });

  const withJob = (job: Record<string, unknown> | null) => {
    const db = makeDb({ agent_jobs: { maybeSingle: job } });
    mockAuth.mockResolvedValue(fakeAuth(db, "user-1"));
  };

  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null);
    const res = await call({ jobId: UUID });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
  });

  it.each([
    [null],
    [undefined],
    [{}],
    [{ jobId: "not-a-uuid" }],
    [{ jobId: "" }],
    [{ jobId: 123 }],
  ])("returns 400 for an invalid body: %j", async (body) => {
    const res = await call(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid job" });
  });

  it("returns 404 when the job is not the caller's", async () => {
    withJob(null);
    const res = await call({ jobId: UUID });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
  });

  it.each([
    ["completed", true],
    ["failed", true],
    ["cancelled", true],
    ["running", false],
    ["queued", false],
  ])("returns done=%s for a %s job", async (status, done) => {
    withJob({ id: UUID, status, conversation_id: "conv-1", goal: "do x", bot_id: "bot-1", updated_at: "2026-12-11" });
    const res = await call({ jobId: UUID });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ done, status, conversationId: "conv-1" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("closes a stalled job, saves one note, and reports failed", async () => {
    const job = { id: UUID, status: "running", conversation_id: "conv-1", goal: "research gold", bot_id: "bot-1", updated_at: "2026-12-10" };
    withJob(job);
    mockIsStalled.mockReturnValue(true);
    const upsert = vi.fn().mockResolvedValue({ error: null });
    mockAdmin.from.mockImplementation((table: string) => {
      if (table === "agent_jobs") return makeQuery({ maybeSingle: { id: UUID } });
      if (table === "messages") return { upsert } as never;
      return makeQuery({});
    });
    const res = await call({ jobId: UUID });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ done: true, status: "failed", conversationId: "conv-1" });
    expect(mockNote).toHaveBeenCalledWith("research gold");
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: UUID,
        user_id: "user-1",
        conversation_id: "conv-1",
        bot_id: "bot-1",
        role: "assistant",
        content: "Task interrupted note",
        metadata: { fromJob: UUID, incomplete: true },
      }),
      { onConflict: "id", ignoreDuplicates: true },
    );
  });

  it("does not save a note when the stalled job was already closed", async () => {
    const job = { id: UUID, status: "running", conversation_id: "conv-1", goal: "g", bot_id: "b", updated_at: "2026-12-10" };
    withJob(job);
    mockIsStalled.mockReturnValue(true);
    const upsert = vi.fn();
    mockAdmin.from.mockImplementation((table: string) => {
      if (table === "agent_jobs") return makeQuery({ maybeSingle: null });
      if (table === "messages") return { upsert } as never;
      return makeQuery({});
    });
    const res = await call({ jobId: UUID });
    expect(await res.json()).toEqual({ done: true, status: "failed", conversationId: "conv-1" });
    expect(upsert).not.toHaveBeenCalled();
  });

  it("cancels a background job for its owner", async () => {
    withJob({ id: UUID, status: "running", conversation_id: "conv-1", goal: "g", bot_id: "b", updated_at: "2026-12-11" });
    const res = await call({ jobId: UUID, action: "cancel" });
    expect(await res.json()).toEqual({ done: true, status: "cancelled", conversationId: "conv-1" });
    expect(mockJobs.cancelBackgroundJob).toHaveBeenCalledWith(UUID, "user-1", "https://x");
  });

  it("resumes a waiting background job for its owner", async () => {
    withJob({ id: UUID, status: "waiting_user", conversation_id: "conv-1", goal: "g", bot_id: "b", updated_at: "2026-12-11" });
    const res = await call({ jobId: UUID, action: "resume" });
    expect(await res.json()).toEqual({ done: false, status: "queued", conversationId: "conv-1" });
    expect(mockJobs.resumeBackgroundJob).toHaveBeenCalledWith(UUID, "user-1", "https://x");
  });

  it("does not close a silent sliced job as stalled; lease recovery owns it", async () => {
    withJob({ id: UUID, status: "running", conversation_id: "conv-1", goal: "g", bot_id: "b", updated_at: "2026-12-10" });
    mockIsStalled.mockReturnValue(true);
    mockJobs.backgroundSlicingReady.mockResolvedValueOnce(true);
    const res = await call({ jobId: UUID });
    expect(await res.json()).toEqual({ done: false, status: "running", conversationId: "conv-1" });
  });
});
