import { describe, expect, it, vi } from "vitest";
import { loadMemories, memoryBlock, parseRuleContent, rankMemories, selectRules, type MemoryRow } from "./memoryRecall";
import { extractCorrections, extractFacts, isSafeFact, memoryAutoExtractCommand, saveCorrections, saveExtractedFacts } from "./factExtract";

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

describe("item 11: correction learning", () => {
  it("extracts Arabic corrections and directives as rules with topics", () => {
    const a = extractCorrections("لا مش القهوة، الصح الشاي");
    expect(a).toHaveLength(1);
    expect(a[0].kind).toBe("rule");
    expect(a[0].content).toContain("الشاي");
    expect(a[0].replaces).toContain("القهوة");
    expect(extractCorrections("متعملش كده تاني")[0].kind).toBe("rule");
    expect(extractCorrections("دايماً كلمني بالعربي")[0].topic).toBe("language");
    expect(extractCorrections("كلمني بالمصري بس")[0].topic).toBe("language");
    expect(extractCorrections("ناديني يا حمزة")[0].topic).toBe("addressing");
    const name = extractCorrections("اسمي مش أحمد، اسمي حمزة");
    expect(name[0].topic).toBe("name");
    expect(name[0].content).toContain("حمزة");
    // The wrong value never also becomes a plain fact.
    const facts = extractFacts("اسمي مش أحمد، اسمي حمزة");
    expect(facts.some((f) => f.kind === "person")).toBe(false);
    expect(facts[0].kind).toBe("rule");
  });

  it("extracts English corrections and directives as rules with topics", () => {
    const a = extractCorrections("No, not coffee, it's tea");
    expect(a[0].kind).toBe("rule");
    expect(a[0].content).toContain("tea");
    expect(extractCorrections("Never send long messages again")[0].kind).toBe("rule");
    expect(extractCorrections("Always reply in Arabic")[0].topic).toBe("language");
    expect(extractCorrections("Speak to me in English")[0].topic).toBe("language");
    expect(extractCorrections("Call me Hamza")[0].topic).toBe("addressing");
    expect(extractCorrections("What is my name?")).toEqual([]);
    expect(extractCorrections("my password is hunter2, always reply in Arabic")).toEqual([]);
  });

  /** Stateful agent_memories fake for correction saving. */
  function memoryStore(seed: MemoryRow[]) {
    const rows = [...seed];
    const db = {
      from: () => {
        const q: any = {};
        let op = "select";
        let patch: any = null;
        const filters: ((r: MemoryRow) => boolean)[] = [];
        q.select = () => q;
        q.eq = (c: string, v: unknown) => { filters.push((r: any) => r[c] === v); return q; };
        q.order = () => q;
        q.limit = async () => ({ data: rows.filter((r) => filters.every((f) => f(r))), error: null });
        q.insert = (row: any) => { op = "insert"; patch = row; return q; };
        q.delete = () => { op = "delete"; return q; };
        q.single = async () => {
          const row = { id: `m${rows.length + 1}`, created_at: new Date().toISOString(), ...patch };
          rows.unshift(row);
          return { data: row, error: null };
        };
        q.then = (resolve: (v: unknown) => void) => {
          if (op === "delete") {
            const hit = rows.filter((r) => filters.every((f) => f(r)));
            for (const r of hit) rows.splice(rows.indexOf(r), 1);
            return Promise.resolve({ data: hit, error: null }).then(resolve);
          }
          return Promise.resolve({ data: null, error: null }).then(resolve);
        };
        return q;
      },
    };
    return { db, rows };
  }

  it("saveCorrections inserts the rule and supersedes same-topic rules + contradictory facts", async () => {
    const { db, rows } = memoryStore([
      { id: "old-rule", user_id: "u1", content: "[rule:language] كلمني بالإنجليزي", kind: "rule", bot_id: null } as MemoryRow,
      { id: "old-fact", user_id: "u1", content: "المستخدم بيفضل الكلام بالإنجليزي", kind: "preference", bot_id: null } as MemoryRow,
      { id: "keep", user_id: "u1", content: "المستخدم بيحب الشاي", kind: "preference", bot_id: null } as MemoryRow,
    ]);
    const res = await saveCorrections(db as never, {
      userId: "u1", conversationId: "c1",
      corrections: [{ content: "كلمني بالعربي", kind: "rule", topic: "language" }],
    });
    expect(res.saved).toBe(1);
    expect(res.superseded).toBe(2);
    expect(rows.map((r) => r.id)).toContain("keep");
    expect(rows.map((r) => r.id)).not.toContain("old-rule");
    expect(rows.map((r) => r.id)).not.toContain("old-fact");
    const rule = rows.find((r) => r.kind === "rule")!;
    expect(parseRuleContent(rule.content)).toEqual({ topic: "language", text: "كلمني بالعربي" });
    // Saving the same correction again dedupes.
    const again = await saveCorrections(db as never, {
      userId: "u1", corrections: [{ content: "كلمني بالعربي", kind: "rule", topic: "language" }],
    });
    expect(again.saved).toBe(0);
    expect(again.skipped).toBe(1);
  });

  it("rules are injected first with their own budget, prefix stripped, superseded excluded", async () => {
    const ruleRows: MemoryRow[] = [
      { id: "r2", content: "[rule:language] كلمني بالعربي", kind: "rule", bot_id: null },
      { id: "r1", content: "[rule:language] كلمني بالإنجليزي", kind: "rule", bot_id: null },
      { id: "r3", content: "[rule:addressing] ناديني يا حمزة", kind: "rule", bot_id: null },
    ];
    expect(selectRules(ruleRows).map((r) => r.id)).toEqual(["r2", "r3"]);
    const block = memoryBlock([...ruleRows, { content: "المستخدم بيحب الشاي", kind: "preference" }]);
    expect(block).toContain("# User rules — must follow; newest wins; override older messages/facts");
    expect(block).toContain("- كلمني بالعربي");
    expect(block).not.toContain("[rule:");
    expect(block).not.toContain("بالإنجليزي");
    expect(block.indexOf("User rules")).toBeLessThan(block.indexOf("بيحب الشاي"));

    // loadMemories: rules fetched separately, excluded from the fact cap.
    const manyFacts = rows(50);
    const { db } = fakeDb([...ruleRows, ...manyFacts]);
    const res = await loadMemories(db, { userId: "u1", botId: "bot-a", query: "" });
    expect(res.rules.map((r) => r.id)).toEqual(["r2", "r3"]);
    expect(res.memories.filter((m) => m.kind !== "rule")).toHaveLength(40);
    expect(res.block).toContain("# User rules");
  });
});
