import { describe, expect, it, vi } from "vitest";
import { loadMemories, memoryBlock, rankMemories, type MemoryRow } from "./memoryRecall";
import { extractFacts, isSafeFact, memoryAutoExtractCommand, saveExtractedFacts } from "./factExtract";

const rows = (n: number): MemoryRow[] =>
  Array.from({ length: n }, (_, i) => ({ content: `fact number ${n - i}`, bot_id: null, created_at: `2026-12-${String(n - i).padStart(2, "0")}` }));

describe("rankMemories", () => {
  it("newest first when there is no query (never the oldest 100)", () => {
    const ranked = rankMemories(rows(120), "", 40);
    expect(ranked).toHaveLength(40);
    expect(ranked[0].content).toBe("fact number 120");
    expect(ranked.map((r) => r.content)).not.toContain("fact number 1");
  });

  it("a relevant older memory outranks irrelevant newer ones", () => {
    const data: MemoryRow[] = [
      { content: "المستخدم بيحب القهوة التركي", bot_id: null },
      { content: "المستخدم ساكن في القاهرة", bot_id: null },
      { content: "مشروع المستخدم اسمه سيو وبيشتغل على بوتات ذكاء اصطناعي", bot_id: null },
    ];
    const ranked = rankMemories(data, "إيه أخبار مشروع سيو؟", 2);
    expect(ranked[0].content).toContain("سيو");
  });

  it("caps count and characters", () => {
    const big = Array.from({ length: 60 }, (_, i) => ({ content: `x${i} `.repeat(200), bot_id: null }));
    const ranked = rankMemories(big, "", 40, 6_000);
    expect(ranked.length).toBeLessThan(40);
    expect(ranked.reduce((n, r) => n + r.content.length, 0)).toBeLessThanOrEqual(6_400);
  });

  it("memoryBlock is empty with no memories", () => {
    expect(memoryBlock([])).toBe("");
    expect(memoryBlock([{ content: "بيحب الشاي" }])).toContain("- بيحب الشاي");
  });
});

/** Minimal chainable fake capturing the query shape. */
function fakeDb(data: MemoryRow[], error: { message: string } | null = null) {
  const calls: string[] = [];
  const chain: any = {
    select: () => chain,
    eq: (c: string, v: unknown) => { calls.push(`eq:${c}=${String(v)}`); return chain; },
    or: (f: string) => { calls.push(`or:${f}`); return chain; },
    is: (c: string, v: unknown) => { calls.push(`is:${c}=${String(v)}`); return chain; },
    order: (c: string, o: unknown) => { calls.push(`order:${c}:${JSON.stringify(o)}`); return chain; },
    limit: (n: number) => { calls.push(`limit:${n}`); return Promise.resolve({ data, error }); },
  };
  return { db: { from: () => chain }, calls };
}

describe("loadMemories scoping", () => {
  it("bot scope: shared + this bot only, newest first", async () => {
    const { db, calls } = fakeDb(rows(3));
    const res = await loadMemories(db, { userId: "u1", botId: "bot-a", query: "hi" });
    expect(calls).toContain("eq:user_id=u1");
    expect(calls).toContain("or:bot_id.is.null,bot_id.eq.bot-a");
    expect(calls).toContain('order:created_at:{"ascending":false}');
    expect(res.memories).toHaveLength(3);
    expect(res.error).toBeUndefined();
  });

  it("no bot (hosted/Telegram): shared bank only, never a private bank", async () => {
    const { db, calls } = fakeDb([]);
    await loadMemories(db, { userId: "u1", botId: null });
    expect(calls).toContain("is:bot_id=null");
    expect(calls.some((c) => c.startsWith("or:"))).toBe(false);
  });

  it("group members each load their own bank (no cross-member leak)", async () => {
    const a = fakeDb([{ content: "سر البوت أ", bot_id: "bot-a" }]);
    const b = fakeDb([{ content: "سر البوت ب", bot_id: "bot-b" }]);
    const ra = await loadMemories(a.db, { userId: "u1", botId: "bot-a" });
    const rb = await loadMemories(b.db, { userId: "u1", botId: "bot-b" });
    expect(a.calls).toContain("or:bot_id.is.null,bot_id.eq.bot-a");
    expect(b.calls).toContain("or:bot_id.is.null,bot_id.eq.bot-b");
    expect(ra.block).not.toContain("سر البوت ب");
    expect(rb.block).not.toContain("سر البوت أ");
  });

  it("fails soft with a logged error instead of throwing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { db } = fakeDb([], { message: "relation missing" });
    const res = await loadMemories(db, { userId: "u1", botId: "bot-a" });
    expect(res.memories).toEqual([]);
    expect(res.error).toContain("relation missing");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("extractFacts", () => {
  it("extracts Arabic name, city, work and preference", () => {
    const facts = extractFacts("اسمي حمزة، أنا من القاهرة وبشتغل مبرمج وبحب القهوة التركي");
    expect(facts.map((f) => f.content)).toEqual(expect.arrayContaining([
      expect.stringContaining("حمزة"),
      expect.stringContaining("القاهرة"),
    ]));
    expect(facts.length).toBeLessThanOrEqual(3);
  });

  it("extracts English facts", () => {
    expect(extractFacts("My name is Sara and I live in Dubai. I prefer tea.").map((f) => f.content))
      .toEqual(expect.arrayContaining(["The user's name is Sara", "The user lives in Dubai"]));
  });

  it("never extracts secrets, codes, emails or card numbers", () => {
    expect(extractFacts("اسمي حمزة وكلمة السر بتاعتي hunter2")).toEqual([]);
    expect(extractFacts("my password is abc123 and my name is Sara")).toEqual([]);
    expect(isSafeFact("رقم الكارت 4111 1111 1111 1111")).toBe(false);
    expect(isSafeFact("email me at a@b.com")).toBe(false);
    expect(isSafeFact("المستخدم بيحب الشاي")).toBe(true);
  });

  it("questions are not facts", () => {
    expect(extractFacts("هل تعرف أنا منين؟")).toEqual([]);
    expect(extractFacts("What is my name?")).toEqual([]);
  });

  it("user control commands are recognized in Arabic and English", () => {
    expect(memoryAutoExtractCommand("وقف الذاكرة التلقائية")).toBe("off");
    expect(memoryAutoExtractCommand("متحفظش ذكريات تلقائيًا")).toBe("off");
    expect(memoryAutoExtractCommand("شغل الذاكرة التلقائية تاني")).toBe("on");
    expect(memoryAutoExtractCommand("stop automatic memory")).toBe("off");
    expect(memoryAutoExtractCommand("اعمل لي موقع")).toBeNull();
  });
});

describe("saveExtractedFacts", () => {
  it("dedupes against existing memories and falls back when Phase-1 columns are missing", async () => {
    const inserts: Record<string, unknown>[] = [];
    const db = {
      from: () => ({
        select: () => ({ eq: () => ({ order: () => ({ limit: async () => ({ data: [{ content: "اسم المستخدم حمزة" }] }) }) }) }),
        insert: async (row: Record<string, unknown>) => {
          inserts.push(row);
          return "source" in row ? { error: { message: "column source does not exist" } } : { error: null };
        },
      }),
    };
    const res = await saveExtractedFacts(db as never, {
      userId: "u1", conversationId: "c1",
      facts: [
        { content: "اسم المستخدم حمزة", kind: "person" },
        { content: "المستخدم بيحب القهوة", kind: "preference" },
      ],
    });
    expect(res).toEqual({ saved: 1, skipped: 1, degraded: true });
    expect(inserts).toHaveLength(2); // rich attempt + legacy fallback
    expect(inserts[1]).not.toHaveProperty("source");
  });
});
