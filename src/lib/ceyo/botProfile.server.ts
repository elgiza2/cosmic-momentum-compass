/**
 * Phase 6 — safe server projection for the bot profile approvals tab.
 *
 * agent_action_requests.arguments holds the executable payload (browser
 * args, webhook headers/body, integration arguments — possibly credentials
 * the model supplied). It must never reach the browser. This projection
 * runs server-side and emits only: id, a human title (the stored summary
 * for site actions, else the tool name), a kind/host detail, status and
 * time. Rows belonging to another bot are dropped: a row is this bot's
 * only when its stored botId matches or its conversation belongs to the
 * bot. Result payloads are never projected either.
 */
import type { ApprovalItem } from "@/pages/agent/hub/botProfileData";

type Row = Record<string, unknown>;

const clip = (s: unknown, n = 140) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

const SITE_KIND_LABEL: Record<string, string> = {
  browser: "Browser",
  http: "Web request",
  webhook: "Webhook",
  desktop: "Computer",
};

/** "GMAIL_SEND_EMAIL" -> "Gmail send email"; site-action slugs get a kind label. */
export function approvalTitle(row: Row): string {
  const args = (row.arguments ?? {}) as Row;
  if (typeof args.summary === "string" && args.summary.trim()) return clip(args.summary);
  const slug = String(row.tool_slug || "");
  if (slug.startsWith("CEYO_")) {
    const kind = typeof args.kind === "string" ? SITE_KIND_LABEL[args.kind] : undefined;
    const host = typeof args.host === "string" ? args.host : "";
    return clip([kind || "Action", host && `on ${host}`].filter(Boolean).join(" "));
  }
  const words = slug.toLowerCase().split("_").filter(Boolean);
  if (!words.length) return "Action";
  return clip(words.map((w, i) => (i === 0 ? w[0].toUpperCase() + w.slice(1) : w)).join(" "));
}

export function projectApprovals(rows: Row[], botId: string, botConversationIds: Set<string>): ApprovalItem[] {
  const out: ApprovalItem[] = [];
  for (const row of rows) {
    const args = (row.arguments ?? {}) as Row;
    const rowBot = typeof args.botId === "string" ? args.botId : null;
    const inBotConversation = botConversationIds.has(String(row.conversation_id));
    // A stored botId is authoritative: another bot's request never shows,
    // even inside a shared conversation. Without one, the conversation
    // must belong to this bot.
    if (rowBot ? rowBot !== botId : !inBotConversation) continue;
    const host = typeof args.host === "string" ? clip(args.host, 80) : "";
    const kind = typeof args.kind === "string" ? SITE_KIND_LABEL[args.kind] || "" : "";
    out.push({
      id: String(row.id),
      title: approvalTitle(row),
      detail: [kind, host].filter(Boolean).join(" · "),
      at: typeof row.updated_at === "string" ? row.updated_at
        : typeof row.created_at === "string" ? row.created_at : new Date(0).toISOString(),
      status: String(row.status || ""),
    });
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 40);
}
