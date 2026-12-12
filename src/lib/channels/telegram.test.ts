// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const tgMock = vi.hoisted(() => ({
  calls: [] as { method: string; body: unknown }[],
}));
vi.mock("@/lib/keys/telegram.server", () => ({
  telegramRequest: vi.fn(async (_token: string, method: string, body: unknown) => {
    tgMock.calls.push({ method, body });
    return { ok: true };
  }),
}));
const loopMock = vi.hoisted(() => ({
  reply: "Hello back",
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
const adminDb = vi.hoisted(() => ({
  rpcResult: { data: true, error: null } as { data: unknown; error: { message: string } | null },
  identity: null as Record<string, unknown> | null,
  identityError: null as { message: string } | null,
  delivery: null as Record<string, unknown> | null,
  deliveryError: null as { message: string } | null,
  claimError: null as { message: string } | null,
  bot: null as Record<string, unknown> | null,
  conversation: null as Record<string, unknown> | null,
  inserts: [] as { table: string; row: unknown }[],
  updates: [] as { table: string; patch: unknown }[],
  upserts: [] as { table: string; row: unknown }[],
  upsertErrors: {} as Record<string, { message: string }>,
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: vi.fn(async () => adminDb.rpcResult),
    from: (table: string) => ({
      select: () => {
        const chain: Record<string, unknown> = {};
        chain.eq = () => chain;
        chain.or = () => chain;
        chain.is = () => chain;
        chain.order = () => ({ limit: async () => ({ data: [], error: null }) });
        chain.limit = async () => ({ data: [], error: null });
        chain.maybeSingle = async () => {
          if (table === "channel_identities") return { data: adminDb.identity, error: adminDb.identityError };
          if (table === "channel_deliveries") return { data: adminDb.delivery, error: adminDb.deliveryError };
          if (table === "bots") return { data: adminDb.bot, error: null };
          if (table === "conversations") return { data: adminDb.conversation, error: null };
          return { data: null, error: null };
        };
        return chain;
      },
      insert: (row: unknown) => {
        adminDb.inserts.push({ table, row });
        return {
          select: () => ({
            single: async () => {
              if (table === "channel_deliveries") return { data: { id: "del-1" }, error: adminDb.claimError };
              return { data: { id: "new-1" }, error: null };
            },
          }),
        };
      },
      update: (patch: unknown) => {
        adminDb.updates.push({ table, patch });
        return { eq: () => ({ eq: () => Promise.resolve({ error: null }) }) };
      },
      upsert: async (row: unknown) => {
        adminDb.upserts.push({ table, row });
        return { error: adminDb.upsertErrors[table] ?? null };
      },
    }),
  },
}));

import { receiveTelegram } from "./telegram.server";
import { runAgentLoop } from "@/lib/ceyo/agentLoop.server";

function update(message: Record<string, unknown>, updateId = 100) {
  // A private Telegram chat has chat.id === from.id; privateSender requires it.
  return { update_id: updateId, message: { message_id: 1, date: 1_700_000_000, chat: { id: 42, type: "private" }, from: { id: 42, is_bot: false, first_name: "A" }, text: "hi", ...message } };
}

beforeEach(() => {
  vi.clearAllMocks();
  tgMock.calls = [];
  adminDb.rpcResult = { data: true, error: null };
  adminDb.identity = null;
  adminDb.identityError = null;
  adminDb.delivery = null;
  adminDb.deliveryError = null;
  adminDb.claimError = null;
  adminDb.bot = null;
  adminDb.conversation = null;
  adminDb.inserts = [];
  adminDb.updates = [];
  adminDb.upserts = [];
  adminDb.upsertErrors = {};
});

describe("receiveTelegram", () => {
  it("rejects an invalid update", async () => {
    const res = await receiveTelegram({ nope: true }, "tok", "origin");
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("Invalid update");
  });

  it("ignores updates without a private text message", async () => {
    const res = await receiveTelegram({ update_id: 1, message: { message_id: 1, date: 1, chat: { id: 1, type: "group" }, from: { id: 1, is_bot: false, first_name: "A" }, text: "hi" } }, "tok", "origin");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(tgMock.calls).toEqual([]);
  });

  it("consumes a long pairing code and confirms the link", async () => {
    // Pairing codes arrive as the /start payload of the t.me deep link.
    const code = "a".repeat(64);
    const res = await receiveTelegram(update({ text: `/start ${code}` }), "tok", "origin");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(tgMock.calls[0].method).toBe("sendMessage");
    expect(String((tgMock.calls[0].body as Record<string, unknown>).text)).toContain("اتربط حسابك");
  });

  it("tells the user when the pairing code is expired", async () => {
    adminDb.rpcResult = { data: false, error: null };
    const res = await receiveTelegram(update({ text: `/start ${"b".repeat(64)}` }), "tok", "origin");
    expect(res.status).toBe(200);
    expect(String((tgMock.calls[0].body as Record<string, unknown>).text)).toContain("انتهى");
  });

  it("returns 503 when the pairing RPC errors", async () => {
    adminDb.rpcResult = { data: null, error: { message: "db down" } };
    const res = await receiveTelegram(update({ text: `/start ${"c".repeat(64)}` }), "tok", "origin");
    expect(res.status).toBe(503);
  });

  it("consumes a short code and confirms the link", async () => {
    const res = await receiveTelegram(update({ text: "ABCD-EFGH" }), "tok", "origin");
    expect(res.status).toBe(200);
    expect(String((tgMock.calls[0].body as Record<string, unknown>).text)).toContain("اتربط حسابك");
  });

  it("asks an unknown user for a code", async () => {
    const res = await receiveTelegram(update({ text: "hello there" }), "tok", "origin");
    expect(res.status).toBe(200);
    expect(String((tgMock.calls[0].body as Record<string, unknown>).text)).toContain("عايز كود تليجرام");
  });

  it("returns 503 when the identity lookup errors", async () => {
    adminDb.identityError = { message: "db down" };
    const res = await receiveTelegram(update({ text: "hello" }), "tok", "origin");
    expect(res.status).toBe(503);
  });

  it("returns duplicate:true for an already-claimed event", async () => {
    adminDb.identity = { id: "ident-1", user_id: "u1", bot_id: "b1", conversation_id: "conv-1" };
    adminDb.delivery = { status: "completed" };
    const res = await receiveTelegram(update({ text: "hello" }), "tok", "origin");
    expect(await res.json()).toEqual({ ok: true, duplicate: true });
  });

  it("runs the loop with only memory tools and replies", async () => {
    adminDb.identity = { id: "ident-1", user_id: "u1", bot_id: "b1", conversation_id: "conv-1" };
    adminDb.bot = { id: "b1", name: "Bot", instructions: "Be helpful" };
    adminDb.conversation = { id: "conv-1" };
    const res = await receiveTelegram(update({ text: "hello" }), "tok", "origin");
    expect(res.status).toBe(200);
    expect(vi.mocked(runAgentLoop)).toHaveBeenCalledTimes(1);
    const opts = vi.mocked(runAgentLoop).mock.calls[0][5];
    expect(opts.extras?.map((t) => t.name)).toEqual(["list_memories", "remember"]);
    const last = tgMock.calls.at(-1);
    expect(last?.method).toBe("sendMessage");
    expect(String((last?.body as Record<string, unknown>).text)).toBe("Hello back");
    // First call dynamically imports the heavy workspaceTools module.
  }, 30000);

  const STARS_UID = "123e4567-e89b-12d3-a456-426614174000";
  const starsPayment = () => update({ text: undefined, successful_payment: { currency: "XTR", total_amount: 1000, invoice_payload: `ceyo:plus:monthly:${STARS_UID}`, telegram_payment_charge_id: "charge-1" } });

  it("rejects Stars pre-checkout when the payer is not the invoice account", async () => {
    adminDb.identity = { id: "ident-1", user_id: "someone-else", bot_id: "b1", conversation_id: null };
    const res = await receiveTelegram({ update_id: 7, pre_checkout_query: { id: "pc-1", from: { id: 42 }, currency: "XTR", total_amount: 1000, invoice_payload: `ceyo:plus:monthly:${STARS_UID}` } }, "tok", "origin");
    expect(res.status).toBe(200);
    expect(tgMock.calls[0].method).toBe("answerPreCheckoutQuery");
    expect((tgMock.calls[0].body as Record<string, unknown>).ok).toBe(false);
  });

  it("activates Stars only after checked writes, delivery marked last", async () => {
    adminDb.identity = { id: "ident-1", user_id: STARS_UID, bot_id: "b1", conversation_id: null };
    const res = await receiveTelegram(starsPayment(), "tok", "origin");
    expect(res.status).toBe(200);
    expect(adminDb.upserts.map((u) => u.table)).toEqual(["payment_orders", "subscriptions"]);
    expect(adminDb.inserts).toEqual([{ table: "channel_deliveries", row: expect.objectContaining({ status: "completed" }) }]);
  });

  it("returns 503 and does not mark a Stars payment done when activation fails", async () => {
    adminDb.identity = { id: "ident-1", user_id: STARS_UID, bot_id: "b1", conversation_id: null };
    adminDb.upsertErrors = { subscriptions: { message: "db down" } };
    const res = await receiveTelegram(starsPayment(), "tok", "origin");
    expect(res.status).toBe(503);
    expect(adminDb.inserts.filter((i) => i.table === "channel_deliveries")).toEqual([]);
  });

  it("returns 503 when the delivery claim fails", async () => {
    adminDb.identity = { id: "ident-1", user_id: "u1", bot_id: "b1", conversation_id: "conv-1" };
    adminDb.claimError = { message: "race" };
    const res = await receiveTelegram(update({ text: "hello" }), "tok", "origin");
    expect(res.status).toBe(503);
    expect(await res.text()).toBe("Conversation busy");
  });
});
