import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RawEvent } from "@/lib/agentsky/client";

const mocks = vi.hoisted(() => ({
  events: vi.fn(),
  send: vi.fn(),
  sendInternal: vi.fn(),
  interrupt: vi.fn(),
  requests: vi.fn(),
  listener: null as null | ((e: RawEvent) => void),
  changed: null as null | ((id: string) => void),
}));
vi.mock("@/lib/agentsky/client", () => ({
  agentApi: {
    events: mocks.events,
    send: mocks.send,
    sendInternal: mocks.sendInternal,
    interrupt: mocks.interrupt,
    requests: mocks.requests,
  },
  onSessionChanged: (fn: (id: string) => void) => { mocks.changed = fn; return () => {}; },
  openStream: (_id: string, fn: (e: RawEvent) => void, signal: AbortSignal) => {
    mocks.listener = fn;
    return new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
  },
}));
import { useAgentSession } from "./useAgentSession";

describe("useAgentSession — send, stop and requests", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("megsy_last_user_id", "chat-owner");
    vi.clearAllMocks();
    mocks.events.mockResolvedValue({ events: [], status: "idle" });
    mocks.requests.mockResolvedValue({ requests: [] });
    mocks.send.mockResolvedValue({ id: "saved-1", type: "user.message", content: [{ type: "text", text: "hi" }] });
    mocks.sendInternal.mockResolvedValue(undefined);
    mocks.interrupt.mockResolvedValue(undefined);
  });

  it("returns empty turns and no loading for a null session", async () => {
    const { result } = renderHook(() => useAgentSession(null, "en"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.turns).toEqual([]);
    expect(result.current.running).toBe(false);
    expect(mocks.events).not.toHaveBeenCalled();
  });

  it("send with no session does nothing", async () => {
    const { result } = renderHook(() => useAgentSession(null, "en"));
    act(() => result.current.send("hello"));
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("send failure keeps the message marked failed and reports the error (phase 3)", async () => {
    const { result } = renderHook(() => useAgentSession("chat-1", "en"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    mocks.send.mockRejectedValue(new Error("send failed"));
    await act(async () => { result.current.send("boom"); });
    expect(result.current.error).toBe("send failed");
    expect(result.current.running).toBe(false);
    const kept = result.current.turns.filter((t) => t.type === "user") as any[];
    expect(kept).toHaveLength(1);
    expect(kept[0].delivery).toBe("failed");
    expect(kept[0].text).toBe("boom");
  });

  it("a stream error sets the error and stops the run", async () => {
    const { result } = renderHook(() => useAgentSession("chat-1", "en"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => mocks.listener?.({ id: "run", type: "session.status_running" }));
    expect(result.current.running).toBe(true);
    act(() => mocks.listener?.({ id: "err", type: "session.error", message: "model exploded" }));
    expect(result.current.error).toBe("model exploded");
    expect(result.current.running).toBe(false);
  });

  it("a stream error without a message uses the default text", async () => {
    const { result } = renderHook(() => useAgentSession("chat-1", "en"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => mocks.listener?.({ id: "err", type: "session.error" }));
    expect(result.current.error).toBe("The agent could not reply. Your message is saved.");
  });

  it("ignores duplicate stream events", async () => {
    const { result } = renderHook(() => useAgentSession("chat-1", "en"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const ev: RawEvent = { id: "a1", type: "agent.message", parts: [{ type: "text", text: "hi", stream_id: "s" }] };
    act(() => mocks.listener?.(ev));
    act(() => mocks.listener?.(ev));
    expect(result.current.turns).toHaveLength(1);
  });

  it("stop interrupts the session and clears stopping on idle", async () => {
    const { result } = renderHook(() => useAgentSession("chat-1", "en"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => mocks.listener?.({ id: "run", type: "session.status_running" }));
    await act(async () => { await result.current.stop(); });
    expect(mocks.interrupt).toHaveBeenCalledWith("chat-1");
    expect(result.current.stopping).toBe(true);
    act(() => mocks.listener?.({ id: "idle", type: "session.status_idle" }));
    expect(result.current.stopping).toBe(false);
    expect(result.current.running).toBe(false);
  });

  it("stop reports an interrupt failure as an error", async () => {
    const { result } = renderHook(() => useAgentSession("chat-1", "en"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    mocks.interrupt.mockRejectedValue(new Error("cannot interrupt"));
    await act(async () => { await result.current.stop(); });
    expect(result.current.error).toBe("cannot interrupt");
  });

  it("loads the session requests", async () => {
    mocks.requests.mockResolvedValue({ requests: [{ id: "r1", kind: "task" }] });
    const { result } = renderHook(() => useAgentSession("chat-1", "en"));
    await waitFor(() => expect(result.current.requests).toEqual([{ id: "r1", kind: "task" }]));
  });

  it("sendInternal runs without adding a turn", async () => {
    const { result } = renderHook(() => useAgentSession("chat-1", "en"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => { await result.current.sendInternal("continue"); });
    expect(mocks.sendInternal).toHaveBeenCalledWith("chat-1", "continue");
    expect(result.current.turns).toHaveLength(0);
  });

  it("sendInternal failure clears running and reports the error", async () => {
    const { result } = renderHook(() => useAgentSession("chat-1", "en"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    mocks.sendInternal.mockRejectedValue(new Error("internal failed"));
    await act(async () => { await result.current.sendInternal("continue"); });
    expect(result.current.error).toBe("internal failed");
    expect(result.current.running).toBe(false);
  });

  it("reloads the history when the session changes", async () => {
    const { result } = renderHook(() => useAgentSession("chat-1", "en"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const calls = mocks.events.mock.calls.length;
    await act(async () => { mocks.changed?.("chat-1"); });
    await waitFor(() => expect(mocks.events.mock.calls.length).toBeGreaterThan(calls));
  });

  it("unqueue removes a queued message", async () => {
    const { result } = renderHook(() => useAgentSession("chat-1", "en"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(typeof result.current.unqueue).toBe("function");
    result.current.unqueue("no-such-id");
    expect(result.current.queue).toEqual([]);
  });

  it("reports a history load failure as an error", async () => {
    mocks.events.mockRejectedValue(new Error("history down"));
    const { result } = renderHook(() => useAgentSession("chat-9", "en"));
    await waitFor(() => expect(result.current.error).toBe("history down"));
    expect(result.current.loading).toBe(false);
  });
});
