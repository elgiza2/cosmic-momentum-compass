import { describe, expect, it, vi } from "vitest";
import { loadMemories } from "./memoryRecall";
import { loadGroupMemory } from "./teamTask.server";
import { assertBotSlotsAvailable, createBotsGuarded } from "./usage.server";

/** Chainable fake recording every filter, so scoping is asserted exactly. */
function fakeDb(rows: unknown[] = []) {
  const calls: [string, ...unknown[]][] = [];
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "or", "is", "order", "limit", "in", "insert", "upsert", "update", "delete"]) {
    q[m] = (...args: unknown[]) => { calls.push([m, ...args]); return q; };
  }
  q.then = (res: (v: unknown) => void) => Promise.resolve({ data: rows, error: null, count: rows.length }).then(res as never);
  q.maybeSingle = async () => ({ data: rows[0] ?? null, error: null });
  q.single = async () => ({ data: rows[0] ?? null, error: null });
  return { calls, db: { from: () => q, rpc: async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }) } as never };
}

describe("memory isolation", () => {
  it("a member loads shared + its OWN bank only, never a teammate's", async () => {
    const { calls, db } = fakeDb([{ content: "حقيقة", bot_id: null }]);
    await loadMemories(db, { userId: "u1", botId: "bot-a", query: "حقيقة" });
    const filters = JSON.stringify(calls);
    expect(filters).toContain("bot_id.is.null,bot_id.eq.bot-a");
    expect(filters).not.toContain("bot-b");
    expect(calls).toContainEqual(["eq", "user_id", "u1"]);
  });
  it("group memory is scoped to owner + this group only", async () => {
    const { calls, db } = fakeDb([{ content: "هدف الفريق الأسبوعي", created_at: "2026-01-01" }]);
    const block = await loadGroupMemory(db, { userId: "u1", groupId: "g1", query: "هدف" });
    expect(block).toContain("هدف الفريق");
    expect(calls).toContainEqual(["eq", "user_id", "u1"]);
    expect(calls).toContainEqual(["eq", "group_id", "g1"]);
  });
  it("missing group-memory schema fails soft to empty", async () => {
    const db = { from: () => { throw new Error("relation does not exist"); } } as never;
    await expect(loadGroupMemory(db, { userId: "u1", groupId: "g1" })).resolves.toBe("");
  });
});

describe("free limit cannot be bypassed by a whole team", () => {
  const usageDb = (count: number, isPaid = false) => ({
    rpc: async (name: string) => name === "agent_usage_status"
      ? { data: { isPaid, hasAccess: true, remainingUsd: 0, stepUsd: 0.01 }, error: null }
      : { data: null, error: { code: "PGRST202", message: "Could not find the function create_bots_guarded" } },
    from: () => ({ select: () => ({ eq: () => Promise.resolve({ count, error: null }) }) }),
  }) as never;

  it("free user with 0 bots still cannot create a team of 4 at once", async () => {
    await expect(assertBotSlotsAvailable(usageDb(0), "u1", 4)).rejects.toThrow("free plan includes one bot");
  });
  it("free user with 0 bots may create the single primary bot", async () => {
    await expect(assertBotSlotsAvailable(usageDb(0), "u1", 1)).resolves.toBeUndefined();
  });
  it("paid user may create a team", async () => {
    await expect(assertBotSlotsAvailable(usageDb(9, true), "u1", 8)).resolves.toBeUndefined();
  });
  it("guarded creation falls back fail-soft, but the counted check still blocks", async () => {
    const insert = vi.fn();
    const db = {
      rpc: async (name: string) => name === "agent_usage_status"
        ? { data: { isPaid: false, hasAccess: true, remainingUsd: 0, stepUsd: 0.01 }, error: null }
        : { data: null, error: { code: "PGRST202", message: "Could not find the function" } },
      from: () => ({ select: () => ({ eq: () => Promise.resolve({ count: 1, error: null }) }), insert }),
    } as never;
    await expect(createBotsGuarded(db, "u1", [
      { name: "A", instructions: "x" }, { name: "B", instructions: "y" },
    ])).rejects.toThrow("free plan");
    expect(insert).not.toHaveBeenCalled();
  });
  it("an RPC limit refusal is final — never falls back to insert", async () => {
    const insert = vi.fn();
    const db = {
      rpc: async () => ({ data: null, error: { code: "P0001", message: "BOT_LIMIT: the free plan includes one bot" } }),
      from: () => ({ insert }),
    } as never;
    await expect(createBotsGuarded(db, "u1", [{ name: "A", instructions: "x" }])).rejects.toThrow("free plan");
    expect(insert).not.toHaveBeenCalled();
  });
});
