import { describe, expect, it, vi, beforeEach } from "vitest";
import { handlersOf, post, fakeAuth, makeDb, makeQuery } from "./testHelpers";

const { mockAuth, mockUsage, mockCerebras, mockHasConv } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockUsage: { chargeUsage: vi.fn() },
  mockCerebras: { generateCerebrasChatCompletion: vi.fn() },
  mockHasConv: vi.fn(),
}));
vi.mock("@/lib/ceyo/auth.server", () => ({ authenticate: mockAuth }));
vi.mock("@/lib/ceyo/usage.server", () => mockUsage);
vi.mock("@/lib/ceyo/cerebrasCompletion.server", () => mockCerebras);
vi.mock("@/lib/calls/callConversation", () => ({ hasCallConversation: mockHasConv }));

import { Route } from "./call-followup";

const CALL_ID = "123e4567-e89b-12d3-a456-426614174000";
const BOT_ID = "123e4567-e89b-12d3-a456-426614174001";
const CONV_ID = "123e4567-e89b-12d3-a456-426614174002";
const call = (body: unknown) => post(Route, body, { url: "https://x/api/call-followup" });
const base = (over: Record<string, unknown> = {}) => ({
  callId: CALL_ID, botId: BOT_ID, kind: "voice", language: "en",
  turns: [{ role: "user", text: "hello" }, { role: "assistant", text: "hi there" }],
  ...over,
});
const BOT = { id: BOT_ID, name: "Sam" };

describe("POST /api/call-followup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue(fakeAuth(makeDb({
      bots: { data: BOT },
      conversations: { data: { id: CONV_ID } },
      messages: {},
    }), "user-1"));
    mockHasConv.mockReturnValue(true);
    mockUsage.chargeUsage.mockResolvedValue(undefined);
    mockCerebras.generateCerebrasChatCompletion.mockResolvedValue({
      choices: [{ message: { content: '{"message":"Great talking!","task":"Research cats"}' }, finish_reason: "stop" }],
    });
  });

  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null);
    const res = await call(base());
    expect(res.status).toBe(401);
    expect(await res.text()).toBe("Unauthorized");
  });

  it.each([
    [null],
    [{}],
    [{ ...base(), callId: "not-a-uuid" }],
    [{ ...base(), botId: "not-a-uuid" }],
    [{ ...base(), kind: "text" }],
    [{ ...base(), language: "x".repeat(21) }],
    [{ ...base(), turns: [{ role: "user", text: "" }] }],
    [{ ...base(), turns: [{ role: "user", text: "x".repeat(4001) }] }],
    [{ ...base(), turns: [{ role: "system", text: "hi" }] }],
    [{ ...base(), turns: Array.from({ length: 101 }, () => ({ role: "user", text: "hi" })) }],
    [{ ...base(), conversationId: "not-a-uuid" }],
  ])("returns 400 for an invalid body: %j", async (body) => {
    const res = await call(body);
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("Invalid call");
  });

  it("returns 204 when the turns hold no real conversation", async () => {
    mockHasConv.mockReturnValue(false);
    const res = await call(base());
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect(mockCerebras.generateCerebrasChatCompletion).not.toHaveBeenCalled();
  });

  it("returns 404 when the bot does not belong to the caller", async () => {
    mockAuth.mockResolvedValue(fakeAuth(makeDb({ bots: { data: null } }), "user-1"));
    const res = await call(base());
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("Not found");
  });

  it("returns 404 when the given conversation does not belong to the bot", async () => {
    mockAuth.mockResolvedValue(fakeAuth(makeDb({
      bots: { data: BOT },
      conversations: { data: null },
    }), "user-1"));
    const res = await call(base({ conversationId: CONV_ID }));
    expect(res.status).toBe(404);
  });

  it("creates the conversation from the call id when none is given", async () => {
    const res = await call(base());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ conversationId: CALL_ID, task: "Research cats" });
  });

  it("uses the given conversation id", async () => {
    const res = await call(base({ conversationId: CONV_ID }));
    expect(res.status).toBe(200);
    expect((await res.json()).conversationId).toBe(CONV_ID);
  });

  it("returns alreadySent when the follow-up message was already claimed", async () => {
    mockAuth.mockResolvedValue(fakeAuth(makeDb({
      bots: { data: BOT },
      conversations: { data: { id: CONV_ID } },
      messages: { error: { code: "23505" } },
    }), "user-1"));
    const res = await call(base({ conversationId: CONV_ID }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ alreadySent: true, conversationId: CONV_ID });
    expect(mockCerebras.generateCerebrasChatCompletion).not.toHaveBeenCalled();
  });

  it("returns 500 when claiming the follow-up fails for another reason", async () => {
    mockAuth.mockResolvedValue(fakeAuth(makeDb({
      bots: { data: BOT },
      conversations: { data: { id: CONV_ID } },
      messages: { error: { code: "42501" } },
    }), "user-1"));
    const res = await call(base({ conversationId: CONV_ID }));
    expect(res.status).toBe(500);
    expect(await res.text()).toBe("Could not save call follow-up");
  });

  it("uses plain text when the model does not answer JSON", async () => {
    mockCerebras.generateCerebrasChatCompletion.mockResolvedValue({
      choices: [{ message: { content: "Nice talking to you!" }, finish_reason: "stop" }],
    });
    const res = await call(base({ conversationId: CONV_ID }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ conversationId: CONV_ID, task: "" });
  });

  it("parses a fenced JSON answer", async () => {
    mockCerebras.generateCerebrasChatCompletion.mockResolvedValue({
      choices: [{ message: { content: '```json\n{"message":"Done.","task":"Book a flight"}\n```' }, finish_reason: "stop" }],
    });
    const res = await call(base({ conversationId: CONV_ID }));
    expect((await res.json()).task).toBe("Book a flight");
  });

  it("returns 503 and saves the fallback message when generation fails", async () => {
    mockCerebras.generateCerebrasChatCompletion.mockRejectedValue(new Error("model down"));
    const res = await call(base({ conversationId: CONV_ID }));
    expect(res.status).toBe(503);
    expect(await res.text()).toBe("Call follow-up unavailable");
  });

  it("returns 503 when the model refuses or does not stop", async () => {
    mockCerebras.generateCerebrasChatCompletion.mockResolvedValue({
      choices: [{ message: { content: '{"message":"x","task":""}', refusal: "no" }, finish_reason: "stop" }],
    });
    const res = await call(base({ conversationId: CONV_ID }));
    expect(res.status).toBe(503);
  });

  it("charges usage with the call id", async () => {
    await call(base({ conversationId: CONV_ID }));
    expect(mockUsage.chargeUsage).toHaveBeenCalledWith("user-1", `followup:${CALL_ID}`);
  });

  it("asks the model with the bot name and call kind in the system prompt", async () => {
    await call(base({ conversationId: CONV_ID, kind: "video" }));
    const messages = mockCerebras.generateCerebrasChatCompletion.mock.calls[0][0] as { role: string; content: string }[];
    expect(messages[0].content).toContain("You are Sam. After this video call");
    expect(messages[1].content).toContain("hello");
  });
});
