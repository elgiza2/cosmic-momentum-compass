import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RawEvent } from "@/lib/agentsky/client";

const mocks = vi.hoisted(() => ({
  events: vi.fn(), send: vi.fn(), sendInternal: vi.fn(), interrupt: vi.fn(),
  editMessage: vi.fn(), deleteMessage: vi.fn(), retryReply: vi.fn(),
  listener: null as null | ((e: RawEvent) => void),
}));
vi.mock("@/lib/agentsky/client", () => ({
  agentApi: {
    events: mocks.events, send: mocks.send, sendInternal: mocks.sendInternal,
    interrupt: mocks.interrupt, editMessage: mocks.editMessage,
    deleteMessage: mocks.deleteMessage, retryReply: mocks.retryReply,
    requests: async () => ({ requests: [] }),
  },
  onSessionChanged: () => () => {},
  openStream: (_id: string, fn: (e: RawEvent) => void, signal: AbortSignal) => {
    mocks.listener = fn;
    return new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
  },
}));
import { useAgentSession } from "./useAgentSession";

describe("phase 3 session stability", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    mocks.events.mockResolvedValue({ events: [], status: "idle" });
    mocks.interrupt.mockResolvedValue({ status: "idle" });
  });

  it("network cut during send: message stays failed, retry reuses the same id, no duplicate", async () => {
    mocks.send.mockRejectedValueOnce(new Error("Failed to fetch"));
    const { result } = renderHook(() => useAgentSession("chat-1", "ar"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.send("اعمل التقرير"));
    await waitFor(() => {
      const user = result.current.turns.find((t) => t.type === "user") as any;
      expect(user?.delivery).toBe("failed");
      expect(user?.text).toBe("اعمل التقرير");
    });
    const failedId = (result.current.turns.find((t) => t.type === "user") as any).id;
    expect(mocks.send.mock.calls[0][3]).toBe(failedId);
    mocks.send.mockImplementation(async (_sid: string, text: string, _i: string[], id: string) => ({
      id, type: "user.message", content: [{ type: "text", text }],
    }));
    act(() => result.current.retrySend(failedId));
    await waitFor(() => {
      const users = result.current.turns.filter((t) => t.type === "user") as any[];
      expect(users).toHaveLength(1);
      expect(users[0].delivery).toBeUndefined();
    });
    // Same client id on the retry: the server insert is idempotent.
    expect(mocks.send.mock.calls[1][3]).toBe(failedId);
  });

  it("stop works and a double-tap interrupts only once", async () => {
    const { result } = renderHook(() => useAgentSession("chat-1", "en"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => { void result.current.stop(); void result.current.stop(); });
    await waitFor(() => expect(mocks.interrupt).toHaveBeenCalledTimes(1));
    expect(result.current.stopping).toBe(true);
  });

  it("offline is surfaced and coming back online resumes with a reload", async () => {
    const { result } = renderHook(() => useAgentSession("chat-1", "en"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => window.dispatchEvent(new Event("offline")));
    expect(result.current.connection).toBe("offline");
    const before = mocks.events.mock.calls.length;
    act(() => window.dispatchEvent(new Event("online")));
    await waitFor(() => expect(result.current.connection).toBe("online"));
    expect(mocks.events.mock.calls.length).toBeGreaterThan(before);
  });

  it("edit/delete own message is optimistic and rolls back on failure", async () => {
    const history: RawEvent[] = [{ id: "m1", type: "user.message", content: [{ type: "text", text: "old text" }] }];
    mocks.events.mockResolvedValue({ events: history, status: "idle" });
    mocks.editMessage.mockRejectedValueOnce(new Error("nope"));
    const { result } = renderHook(() => useAgentSession("chat-1", "en"));
    await waitFor(() => expect(result.current.turns).toHaveLength(1));
    await act(async () => { await expect(result.current.editMessage("m1", "new text")).rejects.toThrow("nope"); });
    expect((result.current.turns[0] as any).text).toBe("old text");
    mocks.editMessage.mockResolvedValueOnce({ text: "new text" });
    await act(async () => { await result.current.editMessage("m1", "new text"); });
    expect((result.current.turns[0] as any).text).toBe("new text");
    expect((result.current.turns[0] as any).edited).toBe(true);
    mocks.deleteMessage.mockResolvedValueOnce({});
    await act(async () => { await result.current.deleteMessage("m1"); });
    expect((result.current.turns[0] as any).deleted).toBe(true);
    expect((result.current.turns[0] as any).text).toBe("");
  });

  it("stream burst coalesces but still delivers every event", async () => {
    const { result } = renderHook(() => useAgentSession("chat-1", "en"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => {
      mocks.listener?.({ id: "run", type: "session.status_running" });
      for (let i = 0; i < 40; i++) {
        mocks.listener?.({ id: `c${i}`, type: "agent.message", parts: [{ type: "text", text: `w${i} `, stream_id: "a" }] });
      }
    });
    await waitFor(() => {
      const agent = result.current.turns.find((t) => t.type === "agent") as any;
      expect(agent?.text).toContain("w39");
    });
  });
});
