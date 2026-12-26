import { describe, expect, it } from "vitest";
import { isExpiredPending, toPendingApproval, type ApprovalRow } from "./approvalPending";

const NOW = Date.parse("2026-12-26T10:00:00.000Z");
const row = (patch: Partial<ApprovalRow> = {}): ApprovalRow => ({
  id: "11111111-1111-4111-8111-111111111111",
  conversation_id: "conv-1",
  account_id: "acct-1",
  tool_slug: "GMAIL_SEND_EMAIL",
  arguments: { to: "team@example.com", subject: "Weekly", api_key: "sk-live-1234567890" },
  status: "pending",
  created_at: new Date(NOW - 60_000).toISOString(),
  ...patch,
});

describe("toPendingApproval", () => {
  it("projects a Composio row without leaking raw arguments or secrets", () => {
    const card = toPendingApproval(row(), {
      appByAccountId: { "acct-1": "gmail" },
      botByConversationId: { "conv-1": "bot-1" },
      now: NOW,
    });
    expect(card).toMatchObject({
      kind: "integration", app: "gmail", action: "Send email",
      botId: "bot-1", allowAlways: true, status: "pending",
    });
    expect(card?.detail).toContain("[masked]");
    expect(JSON.stringify(card)).not.toContain("sk-live-1234567890");
    expect(card?.expiresAt).toBe(new Date(NOW - 60_000 + 15 * 60_000).toISOString());
  });

  it("projects a site-action row from its summary only, always-allow per alwaysKey", () => {
    const card = toPendingApproval(row({
      account_id: "api.example.com",
      tool_slug: "CEYO_HTTP_REQUEST",
      arguments: {
        kind: "http", host: "api.example.com", summary: "POST api.example.com/items",
        payload: { headers: { Authorization: "Bearer secret-token-value" } },
        alwaysKey: "http:api.example.com",
        expires_at: new Date(NOW + 5 * 60_000).toISOString(),
      },
    }), { now: NOW });
    expect(card).toMatchObject({ kind: "site", host: "api.example.com", allowAlways: true });
    expect(JSON.stringify(card)).not.toContain("secret-token-value");
    const noAlways = toPendingApproval(row({
      tool_slug: "CEYO_PHONE_TASK",
      arguments: { kind: "phone", host: "ceyo-control", summary: "Phone: open Settings", payload: { task: "x" }, alwaysKey: null },
    }), { now: NOW });
    expect(noAlways?.allowAlways).toBe(false);
  });

  it("drops decided and expired rows; running rows stay visible, not expirable", () => {
    expect(toPendingApproval(row({ status: "completed" }), { now: NOW })).toBeNull();
    expect(toPendingApproval(row({ status: "rejected" }), { now: NOW })).toBeNull();
    const stale = row({ created_at: new Date(NOW - 16 * 60_000).toISOString() });
    expect(isExpiredPending(stale, NOW)).toBe(true);
    expect(toPendingApproval(stale, { now: NOW })).toBeNull();
    const running = row({ status: "running", created_at: new Date(NOW - 16 * 60_000).toISOString() });
    expect(isExpiredPending(running, NOW)).toBe(false);
    expect(toPendingApproval(running, { now: NOW })?.status).toBe("running");
  });

  it("unknown account still yields a decidable card (app label falls back)", () => {
    const card = toPendingApproval(row(), { now: NOW });
    expect(card?.app).toBe("app");
    expect(card?.botId).toBeNull();
  });
});
