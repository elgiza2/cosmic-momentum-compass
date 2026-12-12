// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { channelMemoryTools, workspaceTools } from "./workspaceTools.server";

type MemoryRow = { id: string; content: string; bot_id: string | null; kind: string | null };

function fakeDb(opts: { rows?: MemoryRow[]; single?: unknown } = {}) {
  const inserts: { table: string; row: unknown }[] = [];
  const q: Record<string, any> = {};
  q.select = () => q;
  q.eq = () => q;
  q.or = () => q;
  q.is = () => q;
  q.order = () => q;
  q.limit = async () => ({ data: opts.rows ?? [], error: null });
  q.single = async () => ({ data: opts.single ?? null, error: null });
  q.insert = (row: unknown) => {
    inserts.push({ table: "agent_memories", row });
    return q;
  };
  q.delete = () => q;
  q.then = (resolve: (v: unknown) => void) => Promise.resolve({ data: opts.rows ?? [], error: null }).then(resolve);
  const db = { from: () => q, inserts };
  return db as unknown as Parameters<typeof workspaceTools>[0]["db"] & { inserts: { table: string; row: unknown }[] };
}

const ctx = (db: ReturnType<typeof fakeDb>) => ({
  db,
  userId: "u1",
  botId: "b1",
  conversationId: "c1",
  primary: false,
  emit: vi.fn(),
  signal: new AbortController().signal,
  poll: async () => [] as string[],
});

const run = async (tools: ReturnType<typeof workspaceTools>, name: string, args: unknown) => {
  const t = tools.find((x) => x.name === name);
  if (!t) throw new Error(`no tool ${name}`);
  return JSON.parse(await t.run(args));
};

describe("remember kind", () => {
  it("stores the kind with the memory", async () => {
    const db = fakeDb({ single: { id: "m1", content: "likes tea", kind: "preference" } });
    const out = await run(workspaceTools(ctx(db)), "remember", { content: "likes tea", kind: "preference", scope: "this_bot" });
    expect(out.saved).toBe(true);
    expect(out.kind).toBe("preference");
    expect(out.scope).toBe("this_bot");
    expect(db.inserts).toHaveLength(1);
    expect(db.inserts[0].row).toEqual({ user_id: "u1", content: "likes tea", bot_id: "b1", kind: "preference" });
  });

  it("defaults kind to fact and scope to all_bots", async () => {
    const db = fakeDb({ single: { id: "m1", content: "x", kind: "fact" } });
    const out = await run(workspaceTools(ctx(db)), "remember", { content: "x" });
    expect(out.kind).toBe("fact");
    expect(out.scope).toBe("all_bots");
    expect(db.inserts[0].row).toEqual({ user_id: "u1", content: "x", bot_id: null, kind: "fact" });
  });

  it("rejects an unknown kind", async () => {
    const db = fakeDb({ single: { id: "m1", content: "x", kind: "fact" } });
    await expect(run(workspaceTools(ctx(db)), "remember", { content: "x", kind: "weird" })).rejects.toThrow();
    expect(db.inserts).toHaveLength(0);
  });

  it("list_memories returns kind and scope per entry", async () => {
    const db = fakeDb({
      rows: [
        { id: "1", content: "a", bot_id: null, kind: "fact" },
        { id: "2", content: "b", bot_id: "b1", kind: "preference" },
        { id: "3", content: "c", bot_id: null, kind: "weird" },
      ],
    });
    const out = await run(workspaceTools(ctx(db)), "list_memories", {});
    expect(out).toEqual([
      { id: "1", content: "a", kind: "fact", scope: "all_bots" },
      { id: "2", content: "b", kind: "preference", scope: "this_bot" },
      { id: "3", content: "c", kind: "fact", scope: "all_bots" },
    ]);
  });
});

describe("update_plan stub", () => {
  it("workspaceTools no longer ships its own update_plan (the loop owns the real one)", () => {
    const names = workspaceTools(ctx(fakeDb())).map((t) => t.name);
    expect(names).not.toContain("update_plan");
    expect(names).toContain("remember");
    expect(names).toContain("list_memories");
  });
});

describe("channelMemoryTools", () => {
  it("exposes only remember and list_memories", () => {
    expect(channelMemoryTools(ctx(fakeDb())).map((t) => t.name)).toEqual(["list_memories", "remember"]);
  });
});

describe("item 11: remember rule + secret screening", () => {
  it("stores a rule with its topic prefix and supersedes the older same-topic rule", async () => {
    const db = fakeDb({
      rows: [{ id: "old", content: "[rule:language] كلمني بالإنجليزي", kind: "rule", bot_id: null }],
      single: { id: "new" },
    });
    const out = await run(workspaceTools(ctx(db)), "remember", { content: "كلمني بالعربي دايماً", kind: "rule" });
    expect(out.saved).toBe(true);
    expect(out.kind).toBe("rule");
    expect(out.topic).toBe("language");
    const inserted = db.inserts.map((i) => i.row as { content?: string; kind?: string });
    expect(inserted.some((r) => r.kind === "rule" && String(r.content).startsWith("[rule:language]"))).toBe(true);
  });

  it("refuses secrets with saved:false and inserts nothing", async () => {
    const db = fakeDb({ single: { id: "m1", content: "x", kind: "fact" } });
    const out = await run(workspaceTools(ctx(db)), "remember", { content: "my password is hunter2secret" });
    expect(out.saved).toBe(false);
    expect(db.inserts).toHaveLength(0);
  });

  it("dedupes an identical fact in the same scope", async () => {
    const db = fakeDb({
      rows: [{ id: "m9", content: "likes tea", kind: "preference", bot_id: null }],
      single: { id: "m10", content: "likes tea", kind: "preference" },
    });
    const out = await run(workspaceTools(ctx(db)), "remember", { content: "likes tea", kind: "preference" });
    expect(out.saved).toBe(true);
    expect(out.deduped).toBe(true);
    expect(out.id).toBe("m9");
    expect(db.inserts).toHaveLength(0);
  });

  it("list_memories strips the rule topic prefix and reports kind rule", async () => {
    const db = fakeDb({ rows: [{ id: "1", content: "[rule:language] كلمني بالعربي", bot_id: null, kind: "rule" }] });
    const out = await run(workspaceTools(ctx(db)), "list_memories", {});
    expect(out).toEqual([{ id: "1", content: "كلمني بالعربي", kind: "rule", topic: "language", scope: "all_bots" }]);
  });
});

describe("item 8/11: tool descriptions", () => {
  const descriptionOf = (tools: ReturnType<typeof workspaceTools>, name: string) =>
    (tools.find((t) => t.name === name)!.def as { function: { description: string } }).function.description;

  it("ask_user only for recipient/amount/date/irreversible/cost, batched", () => {
    const d = descriptionOf(workspaceTools(ctx(fakeDb())), "ask_user");
    expect(d).toContain("recipient");
    expect(d).toContain("amount");
    expect(d).toContain("irreversible");
    expect(d).toContain("cost");
    expect(d.toLowerCase()).toContain("batch");
  });

  it("delegate_to_bot carries the silent-mechanics rule, no stale Not-done wording", () => {
    const d = descriptionOf(workspaceTools(ctx(fakeDb())), "delegate_to_bot");
    expect(d).toContain("Silent mechanics");
    expect(d.toLowerCase()).toContain("never mention");
    expect(d).not.toContain("mention anything under Not done");
  });
});
