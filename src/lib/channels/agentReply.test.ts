// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const loopMock = vi.hoisted(() => ({
  reply: "Hello from the bot",
}));
vi.mock("@/lib/ceyo/agentLoop.server", () => ({
  runAgentLoop: vi.fn(async () => loopMock.reply),
}));
vi.mock("@/lib/ceyo/prompt", () => ({
  agentPrompt: (name: string, instructions: string) => `Agent ${name}: ${instructions}`,
}));
vi.mock("@/lib/ceyo/chatHistory", () => ({
  normalizeChatHistory: (rows: unknown) => rows,
}));

import { agentReply } from "./agentReply.server";
import { runAgentLoop } from "@/lib/ceyo/agentLoop.server";
import type { SupabaseClient } from "@supabase/supabase-js";

function fakeDb(opts: {
  bot?: Record<string, unknown> | null;
  conversation?: Record<string, unknown> | null;
  insertError?: { message: string } | null;
  historyError?: { message: string } | null;
  memoriesError?: { message: string } | null;
}) {
  const inserts: { table: string; row: unknown }[] = [];
  const updates: { table: string; patch: unknown }[] = [];
  const db = {
    from: (table: string) => {
      const q: Record<string, unknown> = {
        select: () => q,
        eq: () => q,
        or: () => q,
        is: () => q,
        order: () => q,
        limit: async () => {
          if (table === "messages") return { data: [], error: opts.historyError ?? null };
          if (table === "agent_memories") return { data: [], error: opts.memoriesError ?? null };
          return { data: [], error: null };
        },
        maybeSingle: async () => {
          if (table === "bots") return { data: opts.bot === undefined ? { id: "b1", name: "Bot", instructions: "Be helpful" } : opts.bot, error: null };
          if (table === "conversations") return { data: opts.conversation ?? null, error: null };
          return { data: null, error: null };
        },
        single: async () => ({ data: { id: "conv-1" }, error: opts.insertError ?? null }),
        insert: (row: unknown) => {
          inserts.push({ table, row });
          const r = Promise.resolve({ error: opts.insertError ?? null }) as unknown as Record<string, unknown>;
          r.select = () => ({ single: q.single });
          return r;
        },
        update: (patch: unknown) => {
          updates.push({ table, patch });
          return { eq: () => ({ eq: () => Promise.resolve({ error: null }) }) };
        },
      };
      return q;
    },
    inserts,
    updates,
  };
  return db as unknown as SupabaseClient & { inserts: { table: string; row: unknown }[]; updates: { table: string; patch: unknown }[] };
}

const identity = { id: "ident-1", user_id: "u1", bot_id: "b1", conversation_id: "conv-1" };

beforeEach(() => {
  vi.clearAllMocks();
  loopMock.reply = "Hello from the bot";
});

// agentReply dynamically imports the (heavy) workspaceTools module on its
// first call; warm it here so no single test pays the transform cost.
beforeAll(async () => {
  await import("@/lib/ceyo/workspaceTools.server");
}, 30000);

describe("agentReply", () => {
  it("replies in an existing conversation", async () => {
    const db = fakeDb({ conversation: { id: "conv-1" } });
    const text = await agentReply(db, identity, "hi there", "msg-1", "telegram");
    expect(text).toBe("Hello from the bot");
    const userMsg = db.inserts.find((i) => i.table === "messages" && (i.row as Record<string, unknown>).role === "user");
    expect(userMsg?.row).toMatchObject({ id: "msg-1", user_id: "u1", bot_id: "b1", conversation_id: "conv-1", content: "hi there" });
    expect((userMsg?.row as Record<string, unknown>).metadata).toEqual({ channel: "telegram" });
    const asstMsg = db.inserts.find((i) => i.table === "messages" && (i.row as Record<string, unknown>).role === "assistant");
    expect(asstMsg?.row).toMatchObject({ content: "Hello from the bot" });
  });

  it("creates a conversation when the identity has none", async () => {
    const db = fakeDb({ conversation: null });
    await agentReply(db, { ...identity, conversation_id: null }, "hi", "msg-1", "xchat");
    const convInsert = db.inserts.find((i) => i.table === "conversations");
    expect(convInsert?.row).toMatchObject({ user_id: "u1", bot_id: "b1", title: "X · Bot" });
    expect(db.updates.some((u) => u.table === "channel_identities")).toBe(true);
  });

  it("passes only memory tools to the loop (no write/send/purchase tools on X/Telegram)", async () => {
    const db = fakeDb({ conversation: { id: "conv-1" } });
    await agentReply(db, identity, "hi there", "msg-1", "xchat");
    expect(vi.mocked(runAgentLoop)).toHaveBeenCalledTimes(1);
    const opts = vi.mocked(runAgentLoop).mock.calls[0][5];
    expect(opts.extras?.map((t) => t.name)).toEqual(["list_memories", "remember"]);
  });

  it("throws when the bot is unavailable", async () => {
    const db = fakeDb({ bot: null });
    await expect(agentReply(db, identity, "hi", "msg-1", "telegram")).rejects.toThrow("Bot unavailable");
  });

  it("throws when the agent produces no reply", async () => {
    loopMock.reply = "   ";
    const db = fakeDb({});
    await expect(agentReply(db, identity, "hi", "msg-1", "telegram")).rejects.toThrow("No reply completed");
  });

  it("throws when the message cannot be saved", async () => {
    const db = fakeDb({ conversation: { id: "conv-1" }, insertError: { message: "db down" } });
    await expect(agentReply(db, identity, "hi", "msg-1", "telegram")).rejects.toThrow("Message unavailable");
  });

  it("throws when history cannot be loaded", async () => {
    const db = fakeDb({ historyError: { message: "db down" } });
    await expect(agentReply(db, identity, "hi", "msg-1", "telegram")).rejects.toThrow("Context unavailable");
  });
});
