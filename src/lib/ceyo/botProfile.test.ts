import { describe, expect, it } from "vitest";
import { approvalTitle, projectApprovals } from "./botProfile.server";

const row = (over: Record<string, unknown>) => ({
  id: "r1", tool_slug: "CEYO_BROWSER_ACTION", status: "pending",
  conversation_id: "c-a", created_at: "2026-12-12T10:00:00Z", updated_at: "2026-12-12T10:05:00Z",
  arguments: { kind: "browser", host: "example.com", botId: "bot-a", summary: "Browser action on example.com: click. Sends a message", payload: { value: "SECRET-TEXT", headers: { Authorization: "Bearer SECRET" } } },
  result: { token: "SECRET-RESULT" },
  ...over,
});

describe("projectApprovals — safe server projection", () => {
  it("projects title/detail/status/time and never payload or result secrets", () => {
    const items = projectApprovals([row({})], "bot-a", new Set(["c-a"]));
    expect(items).toHaveLength(1);
    expect(items[0].title).toContain("example.com");
    expect(items[0].detail).toBe("Browser · example.com");
    const serialized = JSON.stringify(items);
    expect(serialized).not.toContain("SECRET");
    expect(serialized).not.toContain("payload");
    expect(serialized).not.toContain("Authorization");
  });
  it("another bot's request never shows, even in a shared conversation", () => {
    const other = row({ id: "r2", arguments: { kind: "browser", host: "x.com", botId: "bot-b", summary: "Other bot action", payload: {} } });
    expect(projectApprovals([other], "bot-a", new Set(["c-a"]))).toEqual([]);
  });
  it("rows without a stored botId need a conversation of this bot", () => {
    const integration = row({
      id: "r3", tool_slug: "GMAIL_SEND_EMAIL",
      arguments: { to: "someone@example.com", body: "SECRET-BODY" },
    });
    expect(projectApprovals([integration], "bot-a", new Set(["c-a"]))).toHaveLength(1);
    expect(projectApprovals([integration], "bot-a", new Set(["c-other"]))).toEqual([]);
    const [item] = projectApprovals([integration], "bot-a", new Set(["c-a"]));
    expect(item.title).toBe("Gmail send email");
    expect(JSON.stringify(item)).not.toContain("SECRET");
    expect(JSON.stringify(item)).not.toContain("someone@example.com");
  });
  it("approvalTitle humanizes slugs and site actions", () => {
    expect(approvalTitle(row({ tool_slug: "SLACK_SEND_MESSAGE", arguments: {} }))).toBe("Slack send message");
    expect(approvalTitle(row({ arguments: { kind: "webhook", host: "hooks.example.com" } })))
      .toBe("Webhook on hooks.example.com");
  });
});
