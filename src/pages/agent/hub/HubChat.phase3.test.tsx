import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: null as any,
  usagePercent: null as number | null,
  send: vi.fn(), retrySend: vi.fn(), stop: vi.fn(), retryReply: vi.fn(),
}));
vi.mock("@/hooks/useAgentSession", () => ({ useAgentSession: () => mocks.session }));
vi.mock("@/hooks/useUsage", () => ({ useUsage: () => ({ percent: mocks.usagePercent }) }));
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/lib/calls/callStore", () => ({ calls: { start: vi.fn() } }));

import { Composer, HubChat } from "./HubChat";

const agent: any = { id: "bot-1", name: "Layla", description: "", color: "rose", prompt: "", isDefault: true, createdAt: "" };
const agent2: any = { ...agent, id: "bot-2", name: "Omar" };
const voice: any = { voice: "Not set", language: "Auto", speed: 1 };

function baseSession(over: Record<string, unknown> = {}) {
  return {
    turns: [], running: false, loading: false, error: null, queue: [], unqueue: vi.fn(),
    send: mocks.send, sendInternal: vi.fn(), stop: mocks.stop, stopping: false,
    requests: [], setRequests: vi.fn(), connection: "online",
    retrySend: mocks.retrySend, discardFailed: vi.fn(), retryReply: mocks.retryReply,
    editMessage: vi.fn(), deleteMessage: vi.fn(), ...over,
  };
}
function renderChat(over: Record<string, unknown> = {}, props: Record<string, unknown> = {}) {
  mocks.session = baseSession(over);
  return render(
    <HubChat lang="ar" voiceSettings={voice} voicePreferences={{}} agent={agent} agents={[agent, agent2]}
      sessions={[]} sessionId="s1" tier="free" models={[] as never}
      onSession={vi.fn()} onBack={vi.fn()} onProfile={vi.fn()} onHide={vi.fn()} {...props} />,
  );
}
const userTurn = (i: number, over: Record<string, unknown> = {}) => ({ type: "user", id: `u${i}`, text: `رسالة ${i}`, images: [], at: new Date().toISOString(), ...over });
const agentTurn = (i: number, text = `رد ${i}`) => ({ type: "agent", id: `a${i}`, steps: [], text, cards: [], running: false, stopped: false, error: null });

beforeEach(() => { vi.clearAllMocks(); mocks.usagePercent = null; });

describe("phase 3 HubChat", () => {
  it("150-message chat mounts only the newest window, older expands without losing place markers", () => {
    const turns = Array.from({ length: 150 }, (_, i) => (i % 2 ? agentTurn(i) : userTurn(i)));
    const started = performance.now();
    const { container } = renderChat({ turns });
    const elapsed = performance.now() - started;
    const rows = container.querySelectorAll(".cx-row-wrap");
    expect(rows.length).toBe(60);
    expect(elapsed).toBeLessThan(4000);
    const older = screen.getByRole("button", { name: /عرض رسائل أقدم \(90\)/ });
    fireEvent.click(older);
    expect(container.querySelectorAll(".cx-row-wrap").length).toBe(120);
    fireEvent.click(screen.getByRole("button", { name: /عرض رسائل أقدم \(30\)/ }));
    expect(container.querySelectorAll(".cx-row-wrap").length).toBe(150);
  });

  it("one-bot chat never repeats the bot name above bubbles", () => {
    const { container } = renderChat({ turns: [userTurn(1), agentTurn(1), userTurn(2), agentTurn(2)] });
    expect(container.querySelectorAll(".cx-author")).toHaveLength(0);
    expect(container.querySelectorAll(".cx-bubble-user").length).toBe(2);
  });

  it("group chat shows the name only when the speaker changes", () => {
    const group: any = { id: "g1", name: "Team", coordinatorId: "bot-1", memberIds: ["bot-1", "bot-2"], category: "", createdAt: "" };
    const turns = [userTurn(1), { ...agentTurn(1), text: "[[speaker: Layla]]\nأبدأ أنا\n\n[[speaker: Layla]]\nوأكمل\n\n[[speaker: Omar]]\nوأنا أراجع\n\n[[speaker: Omar]]\nتمام" }];
    const { container } = renderChat({ turns }, { group });
    const authors = [...container.querySelectorAll(".cx-author")].map((e) => e.textContent);
    expect(authors).toEqual(["Layla", "Omar"]);
  });

  it("empty chat offers tappable starters and a double-tap sends once", async () => {
    renderChat({ turns: [] }, { sessionId: null });
    const chip = screen.getByRole("button", { name: "نظم يومي ورتب أولوياتي" });
    fireEvent.click(chip);
    fireEvent.click(chip);
    // The starter becomes exactly one user bubble (guarded double-tap),
    // and the suggestions give way to the conversation.
    await waitFor(() => expect(screen.getAllByText("نظم يومي ورتب أولوياتي")).toHaveLength(1));
  });

  it("failed send stays visible with retry; working mark shows while running, no thinking dots", () => {
    const { container, rerender } = renderChat({ turns: [userTurn(1, { delivery: "failed" })] });
    expect(screen.getByText(/ما اتبعتش/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /إعادة الإرسال/ }));
    expect(mocks.retrySend).toHaveBeenCalledWith("u1");
    mocks.session = baseSession({ turns: [userTurn(1)], running: true });
    rerender(
      <HubChat lang="ar" voiceSettings={voice} voicePreferences={{}} agent={agent} agents={[agent]}
        sessions={[]} sessionId="s1" tier="free" models={[] as never}
        onSession={vi.fn()} onBack={vi.fn()} onProfile={vi.fn()} onHide={vi.fn()} />,
    );
    const working = container.querySelector(".cx-working");
    expect(working).not.toBeNull();
    expect(working?.textContent).not.toMatch(/\.\.\.|…/);
    expect(screen.getByRole("button", { name: "وقف الرد" })).toBeTruthy();
  });

  it("offline banner and quiet 80% usage note come from real state", () => {
    mocks.usagePercent = 85;
    renderChat({ turns: [userTurn(1)], connection: "offline" });
    expect(screen.getByText(/مفيش اتصال/)).toBeTruthy();
    expect(screen.getByText(/85%/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "إخفاء" }));
    expect(screen.queryByText(/85%/)).toBeNull();
  });

  it("composer: double-click send fires once, stop is reachable, call sits after mic in DOM order", async () => {
    const onSend = vi.fn();
    const onStop = vi.fn();
    const onCall = vi.fn();
    const { container } = render(
      <Composer lang="ar" placeholder="رسالة" running stopping={false} queue={[]} replyTo={null}
        onCancelReply={vi.fn()} onSend={onSend} onStop={onStop} onUnqueue={vi.fn()}
        onConnect={vi.fn()} onCall={onCall} draftKey="phase3-test" />,
    );
    const composer = container.querySelector(".cx-composer")!;
    const order = [...composer.children].map((el) => el.className);
    // + first, textarea, stop, mic, call/send last — CSS pins direction:ltr
    // so this order is visual left-to-right even in RTL.
    expect(order[order.length - 1]).toContain("cx-voice-call");
    fireEvent.click(screen.getByRole("button", { name: "وقف الرد" }));
    expect(onStop).toHaveBeenCalledTimes(1);
    const box = screen.getByLabelText("رسالة");
    fireEvent.change(box, { target: { value: "أهلا" } });
    const sendBtn = screen.getByRole("button", { name: "Send" });
    fireEvent.click(sendBtn);
    fireEvent.click(sendBtn);
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    expect(onSend.mock.calls[0][0]).toBe("أهلا");
  });

  it("stylesheet pins composer direction, pink user bubble and ghost buttons", () => {
    const css = readFileSync("src/styles/chat-comfort.css", "utf8");
    expect(css).toMatch(/\.cx-composer \{ direction: ltr; \}/);
    expect(css).toMatch(/\.cx-bubble-user[\s\S]*?background: #db2777 !important/);
    expect(css).toMatch(/\.cx-send[\s\S]*?background: #ec4899 !important/);
  });
});
