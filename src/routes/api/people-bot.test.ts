import { describe, expect, it, vi, beforeEach } from "vitest";
import { handlersOf, post, fakeAuth, makeDb, makeQuery } from "./testHelpers";

const { mockAuth, mockPush, mockAdmin, mockLoop } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPush: { sendPhonePush: vi.fn() },
  mockAdmin: vi.fn(),
  mockLoop: { runAgentLoop: vi.fn() },
}));
vi.mock("@/lib/ceyo/auth.server", () => ({ authenticate: mockAuth }));
vi.mock("@/lib/ceyo/phonePush.server", () => mockPush);
vi.mock("@/integrations/supabase/client.server", () => ({ get supabaseAdmin() { return mockAdmin(); } }));
vi.mock("@/lib/ceyo/agentLoop.server", () => mockLoop);

import { Route } from "./people-bot";

const THREAD = "123e4567-e89b-12d3-a456-426614174000";
const MSG = "123e4567-e89b-12d3-a456-426614174001";
const call = (body: unknown) => post(Route, body, { url: "https://x/api/people-bot" });
const MEMBERS = [
  { id: "user-1", username: "hamza", displayName: "Hamza" },
  { id: "user-2", username: null, displayName: "Sara" },
];
const BOTS = [{ id: "bot-1", name: "Helper" }];
const INFO = { members: MEMBERS, bots: BOTS };

function seqDb(queues: Record<string, ReturnType<typeof makeQuery>[]>) {
  const idx: Record<string, number> = {};
  return {
    from: (t: string) => {
      const arr = queues[t] ?? [];
      const i = idx[t] ?? 0;
      idx[t] = i + 1;
      return arr[i] ?? makeQuery({});
    },
    rpc: async () => ({ data: INFO, error: null }),
  };
}

describe("POST /api/people-bot", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue(fakeAuth(seqDb({
      people_messages: [
        makeQuery({ data: { id: MSG, thread_id: THREAD, sender_id: "user-1", content: "hello everyone" } }),
        makeQuery({ data: [{ sender_id: "user-1", bot_id: null, content: "hello everyone", created_at: "2026-01-01" }] }),
      ],
    }) as any, "user-1"));
    mockPush.sendPhonePush.mockResolvedValue(undefined);
    mockLoop.runAgentLoop.mockResolvedValue("Hello from Helper!");
    mockAdmin.mockReturnValue(seqDb({
      bots: [makeQuery({ data: { id: "bot-1", name: "Helper", instructions: "Be helpful.", owner_id: "user-1" } })],
      people_messages: [makeQuery({ data: [] }), makeQuery({ single: { id: "saved-1" } })],
    }) as any);
  });

  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null);
    const res = await call({ threadId: THREAD, messageId: MSG });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Please sign in" });
  });

  it.each([
    [null],
    [{}],
    [{ threadId: "nope", messageId: MSG }],
    [{ threadId: THREAD, messageId: "nope" }],
    [{ threadId: THREAD }],
  ])("returns 400 for an invalid body: %j", async (body) => {
    const res = await call(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid request" });
  });

  it("returns 404 when the message does not exist", async () => {
    mockAuth.mockResolvedValue(fakeAuth(seqDb({
      people_messages: [makeQuery({ data: null })],
    }) as any, "user-1"));
    const res = await call({ threadId: THREAD, messageId: MSG });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
  });

  it("returns 404 when the message was sent by someone else", async () => {
    mockAuth.mockResolvedValue(fakeAuth(seqDb({
      people_messages: [makeQuery({ data: { id: MSG, thread_id: THREAD, sender_id: "user-2", content: "hi" } })],
    }) as any, "user-1"));
    const res = await call({ threadId: THREAD, messageId: MSG });
    expect(res.status).toBe(404);
  });

  it("returns replied 0 when no bot is in the chat", async () => {
    mockAuth.mockResolvedValue(fakeAuth({
      from: (t: string) => t === "people_messages"
        ? makeQuery({ data: { id: MSG, thread_id: THREAD, sender_id: "user-1", content: "hi" } })
        : makeQuery({}),
      rpc: async () => ({ data: { members: MEMBERS, bots: [] }, error: null }),
    } as any, "user-1"));
    const res = await call({ threadId: THREAD, messageId: MSG });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ replied: 0, need: "greeting" });
    expect(mockLoop.runAgentLoop).not.toHaveBeenCalled();
  });

  it("answers bounded by need and saves the reply", async () => {
    const res = await call({ threadId: THREAD, messageId: MSG });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ replied: 1 });
    const system = mockLoop.runAgentLoop.mock.calls[0][0] as string;
    expect(system).toContain("You are Helper, one of several bots taking part in a group chat");
    expect(system).toContain("Be helpful.");
    expect(system).toContain("Hamza (@hamza)");
    expect(system).toContain("Sara");
    expect(mockPush.sendPhonePush).toHaveBeenCalled();
  });

  it("narrows to the @mentioned bot only", async () => {
    mockAuth.mockResolvedValue(fakeAuth(seqDb({
      people_messages: [
        makeQuery({ data: { id: MSG, thread_id: THREAD, sender_id: "user-1", content: "@Helper what is 2+2?" } }),
        makeQuery({ data: [] }),
      ],
    }) as any, "user-1"));
    const res = await call({ threadId: THREAD, messageId: MSG });
    expect(await res.json()).toEqual({ replied: 1 });
    expect(mockLoop.runAgentLoop).toHaveBeenCalledTimes(1);
  });

  it("returns replied 0 when the bot has no saved profile", async () => {
    mockAdmin.mockReturnValue(seqDb({
      bots: [makeQuery({ data: null })],
      people_messages: [],
    }) as any);
    const res = await call({ threadId: THREAD, messageId: MSG });
    expect(await res.json()).toEqual({ replied: 0 });
  });

  it("returns replied 0 when the agent loop answers empty", async () => {
    mockLoop.runAgentLoop.mockResolvedValue("   ");
    const res = await call({ threadId: THREAD, messageId: MSG });
    expect(await res.json()).toEqual({ replied: 0 });
  });

  it("returns 402 when the agent loop is blocked by usage", async () => {
    mockLoop.runAgentLoop.mockRejectedValue(new Error("You've used today's tokens. Your limit renews tomorrow — subscribe for a higher daily limit."));
    const res = await call({ threadId: THREAD, messageId: MSG });
    expect(res.status).toBe(402);
  });

  it("returns 503 when the reply model is not configured", async () => {
    mockLoop.runAgentLoop.mockRejectedValue(new Error("AI is not configured"));
    const res = await call({ threadId: THREAD, messageId: MSG });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "The reply model is not configured" });
  });

  it("a repeated request never replies twice (idempotent per message+bot)", async () => {
    mockAdmin.mockReturnValue(seqDb({
      bots: [makeQuery({ data: { id: "bot-1", name: "Helper", instructions: "Be helpful.", owner_id: "user-1" } })],
      people_messages: [makeQuery({ data: [{ id: "already", bot_id: "bot-1" }] })],
    }) as any);
    const res = await call({ threadId: THREAD, messageId: MSG });
    expect(await res.json()).toEqual({ replied: 0, deduped: true });
    expect(mockLoop.runAgentLoop).not.toHaveBeenCalled();
  });

  it("returns replied 0 on other agent errors", async () => {
    mockLoop.runAgentLoop.mockRejectedValue(new Error("boom"));
    const res = await call({ threadId: THREAD, messageId: MSG });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ replied: 0 });
  });
});
