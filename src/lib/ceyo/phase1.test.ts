import { afterEach, describe, expect, it, vi } from "vitest";
import { runAgentLoop, type LoopEvent } from "./agentLoop.server";
import { compactMessages } from "./selfHealing";
import { replyLanguageInstruction, isInternalNudge } from "./replyLanguage";
import { normalizeChatHistory } from "./chatHistory";

vi.mock("./usage.server", () => ({ chargeUsage: vi.fn(async () => {}), recordDailyTokens: vi.fn(async () => {}) }));

function reply(delta: object) {
  return new Response(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
}
const modelBodies = (fetcher: any) =>
  fetcher.mock.calls
    .map((c: any[]) => { try { return JSON.parse(c[1]?.body); } catch { return null; } })
    .filter((b: any) => b && Array.isArray(b.messages));
const textEvents = (events: LoopEvent[]) =>
  events.filter((e) => e.type === "agent.message")
    .map((e) => ((e.parts as { text?: string }[]) ?? []).map((p) => p.text ?? "").join(""));

describe("Phase 1: context, single clean reply, ask_user, language", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  const env = () => { vi.stubEnv("CEREBRAS_API_KEY", "test-only"); vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", ""); };

  it("15-turn conversation: early facts stay in context (system excluded from budget)", async () => {
    env();
    // Stored rows newest-first, as the chat route loads them (limit 80).
    const rows: { role: string; content: string; created_at: string }[] = [];
    for (let i = 15; i >= 1; i--) {
      rows.push({ role: "assistant", content: `رد ${i} ` + "كلام ".repeat(120), created_at: `2026-12-12T10:${String(i).padStart(2, "0")}:30Z` });
      rows.push({ role: "user", content: i === 1 ? "اسمي حمزة وبحب القهوة التركي" : `سؤال ${i} ` + "تفاصيل ".repeat(80), created_at: `2026-12-12T10:${String(i).padStart(2, "0")}:00Z` });
    }
    rows.unshift({ role: "user", content: "إيه اسمي وبحب أشرب إيه؟", created_at: "2026-12-12T11:00:00Z" });
    const history = normalizeChatHistory(rows);
    expect(history).toHaveLength(31);
    // Compaction with a big pinned system prompt must not crush history.
    const messages = [{ role: "system", content: "s".repeat(27_000) }, { role: "system", content: "" }, ...history];
    compactMessages(messages as never);
    const joined = JSON.stringify(messages);
    expect(joined).toContain("اسمي حمزة وبحب القهوة التركي");
    expect(joined).toContain("إيه اسمي وبحب أشرب إيه؟");
    // And the loop sends the early fact to the model.
    const fetcher = vi.fn().mockResolvedValue(reply({ content: "اسمك حمزة وبتحب القهوة التركي." }));
    vi.stubGlobal("fetch", fetcher);
    const result = await runAgentLoop("Fixed system", history as never, () => {}, new AbortController().signal);
    expect(result).toContain("حمزة");
    expect(JSON.stringify(modelBodies(fetcher)[0].messages)).toContain("اسمي حمزة وبحب القهوة التركي");
  });

  it("hi gets one clean reply, no markup, no duplicate stream", async () => {
    env();
    const fetcher = vi.fn().mockResolvedValue(reply({ content: "*يبتسم*\nأهلًا! عامل إيه؟" }));
    vi.stubGlobal("fetch", fetcher);
    const events: LoopEvent[] = [];
    const result = await runAgentLoop("Fixed", [{ role: "user", content: "hi" }], (e) => events.push(e), new AbortController().signal);
    expect(result).toBe("أهلًا! عامل إيه؟");
    expect(textEvents(events).join("")).toBe("أهلًا! عامل إيه؟");
    expect(textEvents(events).join("")).not.toContain("*");
  });

  it("Arabic search: progress note is not glued into the saved answer, no theatrical line", async () => {
    env();
    const fetcher = vi.fn()
      .mockResolvedValueOnce(reply({ content: "هدور لك دلوقتي على أرخص تذكرة.", tool_calls: [{ index: 0, id: "c1", function: { name: "web_search", arguments: "{}" } }] }))
      .mockResolvedValueOnce(reply({ content: "*يبتسم*\nلقيت تذكرة بـ 3000 جنيه يوم الخميس." }))
      .mockResolvedValueOnce(reply({ content: "لقيت تذكرة بـ 3000 جنيه يوم الخميس." }));
    vi.stubGlobal("fetch", fetcher);
    const events: LoopEvent[] = [];
    const result = await runAgentLoop("Fixed", [{ role: "user", content: "ابحث لي عن أرخص تذكرة للقاهرة" }], (e) => events.push(e), new AbortController().signal, async () => [], {
      maxSteps: 8,
      extras: [{ name: "web_search", def: { type: "function", function: { name: "web_search", parameters: { type: "object", properties: {} } } }, run: async () => "ticket 3000 EGP Thursday" }],
    });
    expect(result).toBe("لقيت تذكرة بـ 3000 جنيه يوم الخميس.");
    expect(result).not.toContain("هدور");
    expect(result).not.toContain("*");
    // The verification draft was held: the final answer streams exactly once.
    const streamed = textEvents(events).join("");
    expect(streamed.match(/لقيت تذكرة/g)).toHaveLength(1);
  });

  it("printed [ask_user(...)] becomes a real question card, removed from text", async () => {
    env();
    const fetcher = vi.fn().mockResolvedValue(reply({
      content: 'تمام، اختار اللي يناسبك:\n[ask_user(question="تحب أنهي لون؟", options=["أحمر", "أزرق"])]',
    }));
    vi.stubGlobal("fetch", fetcher);
    const events: LoopEvent[] = [];
    const result = await runAgentLoop("Fixed", [{ role: "user", content: "عايز أشتري قميص" }], (e) => events.push(e), new AbortController().signal);
    expect(result).toBe("تمام، اختار اللي يناسبك:");
    expect(result).not.toContain("ask_user");
    const card = events.find((e) => e.type === "agent.tool_result" && String((e.part as { result?: string })?.result).includes('"widget":"question"'));
    expect(card).toBeDefined();
    expect(String((card!.part as { result: string }).result)).toContain("أحمر");
  });

  it("ask_user without options becomes a plain question", async () => {
    env();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ content: '[ask_user(question="اسمك إيه؟")]' })));
    const result = await runAgentLoop("Fixed", [{ role: "user", content: "أهلا" }], () => {}, new AbortController().signal);
    expect(result).toBe("اسمك إيه؟");
  });

  it("reply language stays on the last real user message, not injected nudges", () => {
    const messages = [
      { role: "user", content: "ابحث لي عن فنادق في القاهرة" },
      { role: "assistant", content: "هدور لك" },
      { role: "user", content: "Before your final answer, verify the draft reply above against the tool results in this conversation" },
    ];
    expect(isInternalNudge(messages[2].content)).toBe(true);
    const instruction = replyLanguageInstruction(messages);
    expect(instruction).toContain("MUST be Arabic");
    expect(instruction).toContain("ابحث لي عن فنادق");
    const handOff = replyLanguageInstruction([
      { role: "user", content: "ازيك عامل ايه" },
      { role: "user", content: "[Hand-off] Teammates above already answered. Add only what is new." },
    ]);
    expect(handOff).toContain("MUST be Arabic");
  });

  it("provider/model are reported for messages.metadata", async () => {
    env();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ content: "تمام" })));
    const seen: { provider: string; model: string }[] = [];
    await runAgentLoop("Fixed", [{ role: "user", content: "hi" }], () => {}, new AbortController().signal, async () => [], {
      onProvider: (info) => seen.push(info),
    });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0].provider).toBeTruthy();
    expect(seen[0].model).toBeTruthy();
    expect(JSON.stringify(seen)).not.toMatch(/key|secret|token/i);
  });
});
