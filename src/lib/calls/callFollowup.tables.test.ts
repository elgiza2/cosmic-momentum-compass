import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasCallConversation } from "./callConversation";

const supabaseMock = vi.hoisted(() => ({
  session: { access_token: "tok-1" } as { access_token: string } | null,
  fetchCalls: [] as Array<{ url: string; init: unknown }>,
  fetchImpl: null as ((url: string, init: unknown) => Promise<Response>) | null,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: supabaseMock.session } }),
    },
  },
}));

import { sendCallFollowup } from "./callFollowup";
import type { ActiveCall } from "./callStore";
import type { CallTurn } from "@/lib/livekit/livekitCall";

const call = (over: Partial<ActiveCall> = {}): ActiveCall => ({
  key: "call-key-1",
  kind: "voice",
  agent: { id: "bot-1", name: "Nova" } as ActiveCall["agent"],
  agentIds: ["bot-1"],
  conversationId: "conv-1",
  ...over,
});
const turns = (over: Partial<CallTurn>[] = []): CallTurn[] => [
  { role: "user", text: "wake me at 7" },
  { role: "assistant", text: "done" },
  ...over,
] as CallTurn[];

function okResponse(body: unknown = {}) {
  return new Response(JSON.stringify(body), { status: 200 });
}

beforeEach(() => {
  supabaseMock.session = { access_token: "tok-1" };
  supabaseMock.fetchCalls = [];
  supabaseMock.fetchImpl = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: unknown) => {
      supabaseMock.fetchCalls.push({ url, init });
      if (supabaseMock.fetchImpl) return supabaseMock.fetchImpl(url, init);
      return okResponse({});
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("hasCallConversation", () => {
  it.each([
    [[{ role: "user", text: "hello" }], true],
    [[{ role: "user", text: "   hello  " }], true],
    [[{ role: "assistant", text: "hello" }], false],
    [[{ role: "user", text: "" }], false],
    [[{ role: "user", text: "   " }], false],
    [[], false],
    [
      [
        { role: "assistant", text: "hi" },
        { role: "user", text: "yes" },
      ],
      true,
    ],
    [[{ role: "system", text: "hello" }], false],
  ])("hasCallConversation(%s) = %s", (input, expected) => {
    expect(hasCallConversation(input as CallTurn[])).toBe(expected);
  });
});

describe("sendCallFollowup", () => {
  it("does nothing for a video call with no user turns", async () => {
    const events: string[] = [];
    const on = () => events.push("completed");
    window.addEventListener("ceyo-action-completed", on);
    await sendCallFollowup(call({ kind: "video" }), [{ role: "assistant", text: "hi" }] as CallTurn[], "en");
    window.removeEventListener("ceyo-action-completed", on);
    expect(supabaseMock.fetchCalls).toHaveLength(0);
    expect(events).toEqual([]);
  });

  it("posts the follow-up with the call, bot and trimmed turns", async () => {
    await sendCallFollowup(call(), turns(), "ar");
    expect(supabaseMock.fetchCalls).toHaveLength(1);
    const [req] = supabaseMock.fetchCalls;
    expect(req.url).toBe("/api/call-followup");
    const init = req.init as { method: string; headers: Record<string, string>; body: string };
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer tok-1");
    const body = JSON.parse(init.body);
    expect(body.callId).toBe("call-key-1");
    expect(body.conversationId).toBe("conv-1");
    expect(body.botId).toBe("bot-1");
    expect(body.kind).toBe("voice");
    expect(body.language).toBe("ar");
    // Phase 4: voice turns saved live server-side; none are re-sent.
    expect(body.savedLive).toBe(true);
    expect(body.turns).toHaveLength(0);
  });

  it("truncates turn text to 4000 chars and keeps only the last 100 turns", async () => {
    const many = Array.from({ length: 120 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      text: "x".repeat(5000),
    })) as CallTurn[];
    await sendCallFollowup(call({ kind: "video" }), many, "en");
    const body = JSON.parse((supabaseMock.fetchCalls[0].init as { body: string }).body);
    expect(body.turns).toHaveLength(100);
    for (const t of body.turns) expect(t.text.length).toBe(4000);
  });

  it("dispatches ceyo-action-completed on success", async () => {
    const events: string[] = [];
    const on = () => events.push("completed");
    window.addEventListener("ceyo-action-completed", on);
    await sendCallFollowup(call(), turns(), "en");
    window.removeEventListener("ceyo-action-completed", on);
    expect(events).toEqual(["completed"]);
  });

  it("dispatches ceyo-call-task when the server returns a task", async () => {
    supabaseMock.fetchImpl = async () => okResponse({ task: "book a flight", conversationId: "conv-9" });
    const details: unknown[] = [];
    const on = (e: Event) => details.push((e as CustomEvent).detail);
    window.addEventListener("ceyo-call-task", on);
    await sendCallFollowup(call(), turns(), "en");
    window.removeEventListener("ceyo-call-task", on);
    expect(details).toEqual([{ conversationId: "conv-9", task: "book a flight" }]);
  });

  it("does not dispatch ceyo-call-task when the server returns no task", async () => {
    const details: unknown[] = [];
    const on = (e: Event) => details.push((e as CustomEvent).detail);
    window.addEventListener("ceyo-call-task", on);
    await sendCallFollowup(call(), turns(), "en");
    window.removeEventListener("ceyo-call-task", on);
    expect(details).toEqual([]);
  });

  it("throws when signed out", async () => {
    supabaseMock.session = null;
    await expect(sendCallFollowup(call(), turns(), "en")).rejects.toThrow("Please sign in");
    expect(supabaseMock.fetchCalls).toHaveLength(0);
  });

  it("throws when the follow-up endpoint fails", async () => {
    supabaseMock.fetchImpl = async () => new Response("nope", { status: 500 });
    await expect(sendCallFollowup(call(), turns(), "en")).rejects.toThrow(
      "Could not send the call follow-up.",
    );
  });

  it("tolerates a non-JSON success body", async () => {
    supabaseMock.fetchImpl = async () => new Response("not json", { status: 200 });
    await expect(sendCallFollowup(call(), turns(), "en")).resolves.toBeUndefined();
  });
});
