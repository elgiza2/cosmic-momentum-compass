import { afterEach, describe, expect, it, vi } from "vitest";
import { runAgentLoop } from "./agentLoop.server";
import { compactMessages, messagesSize } from "./selfHealing";
import { normalizeProviderMessages } from "./normalizeMessages";
import { buildTranscript } from "@/lib/agentsky/transcript";

vi.mock("./usage.server", () => ({ chargeUsage: vi.fn(async () => {}), recordDailyTokens: vi.fn(async () => {}) }));

const reply = (delta: object) =>
  new Response(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
const toolCall = (id: string, name: string, args: object) =>
  reply({ tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] });
const extra = (name: string, run: (args: any) => Promise<string>) => ({
  name,
  def: { type: "function", function: { name, parameters: { type: "object", properties: {} } } },
  run,
});

describe("complex agent scenarios (mocked provider)", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("multi-step dependent tools -> show_card -> draft -> verified final", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const order: string[] = [];
    const fetcher = vi.fn()
      .mockResolvedValueOnce(toolCall("c1", "find_hotels", { city: "Cairo" }))
      .mockResolvedValueOnce(toolCall("c2", "price_check", { hotel: "Nile Hotel" }))
      .mockResolvedValueOnce(toolCall("c3", "show_card", { cardId: "h1" }))
      .mockResolvedValueOnce(reply({ content: "Draft: Nile Hotel $90." }))
      .mockResolvedValueOnce(reply({ content: "Verified: Nile Hotel $90/night." }));
    vi.stubGlobal("fetch", fetcher);
    const events: any[] = [];
    const result = await runAgentLoop(
      "Partner",
      [{ role: "user", content: "Find and price a Cairo hotel, show a card" }],
      (e) => events.push(e),
      new AbortController().signal,
      async () => [],
      {
        maxSteps: 8,
        extras: [
          extra("find_hotels", async () => { order.push("find"); return "Nile Hotel"; }),
          extra("price_check", async (a) => { order.push(`price:${a.hotel}`); return "$90/night"; }),
          extra("show_card", async () => {
            order.push("card");
            return JSON.stringify({ type: "ceyo.widget", widget: "interactive_card", data: { cardId: "h1", kind: "hotel", items: [{ title: "Nile Hotel", price: "$90/night" }] } });
          }),
        ],
      },
    );
    expect(order).toEqual(["find", "price:Nile Hotel", "card"]);
    expect(result).toBe("Verified: Nile Hotel $90/night.");
    expect(fetcher).toHaveBeenCalledTimes(5);
    // Every provider body: exactly one leading system message.
    for (const call of fetcher.mock.calls) {
      const body = JSON.parse(call[1].body);
      expect(body.messages[0].role).toBe("system");
      expect(body.messages.filter((m: any) => m.role === "system")).toHaveLength(1);
    }
  });

  it("compacts a huge history to budget, drops orphans, keeps last user turn", () => {
    const messages: any[] = [
      { role: "system", content: "Fixed " + "s".repeat(5000) },
      { role: "system", content: "Variable suffix" },
    ];
    for (let i = 0; i < 120; i++) {
      messages.push({ role: "user", content: `Q${i} ` + "u".repeat(2000) });
      messages.push({ role: "assistant", content: null, tool_calls: [{ id: `t${i}`, type: "function", function: { name: "browser", arguments: "a".repeat(3000) } }] });
      messages.push({ role: "tool", tool_call_id: `t${i}`, content: "DOM ".repeat(4000) });
      messages.push({ role: "assistant", content: `A${i} ` + "x".repeat(2000) });
    }
    messages.push({ role: "tool", tool_call_id: "orphan", content: "orphan result" });
    messages.push({ role: "user", content: "FINAL QUESTION: book the Nile Hotel" });
    expect(messagesSize(messages)).toBeGreaterThan(1_000_000);
    compactMessages(messages, 40_000, 5);
    // Phase 1 contract: the 40k budget is history-only; system is excluded.
    const historySize = messages.filter((m: any) => m.role !== "system")
      .reduce((n: number, m: any) => n + JSON.stringify(m).length, 0);
    expect(historySize).toBeLessThanOrEqual(40_000);
    expect(messages[0].content).toContain("s".repeat(5000)); // system untouched
    expect(messages.some((m) => m.tool_call_id === "orphan")).toBe(false);
    expect(messages[messages.length - 1].content).toContain("FINAL QUESTION");
    const normalized = normalizeProviderMessages(messages);
    expect(normalized[0].role).toBe("system");
    expect(normalized.filter((m) => m.role === "system")).toHaveLength(1);
  });

  it("card update with same cardId replaces in place (no duplicate card)", () => {
    const ev = (id: string, title: string) => ({
      id, type: "agent.tool_result",
      part: { type: "tool_result", call_id: id, tool_name: "show_card", status: "ok",
        result: JSON.stringify({ type: "ceyo.widget", widget: "interactive_card", data: { cardId: "h1", kind: "hotel", items: [{ title }] } }) },
    });
    const turns = buildTranscript([
      { id: "u1", type: "user.message", text: "hotel" }, ev("c1", "First"),
      { id: "u2", type: "user.message", text: "another" }, ev("c2", "Second"),
    ] as never, "en", false);
    const cards = turns.flatMap((t) => (t.type === "agent" ? t.cards : []));
    expect(cards).toHaveLength(1);
    expect((cards[0] as any).data.items[0].title).toBe("Second");
  });
});
