/**
 * Phase 6 — real browser-task history for the bot profile "Browser" tab.
 *
 * One row per site visit (navigate/login/show_user to a host): running
 * while the browser action executes, then completed/failed from its actual
 * outcome. Repeat visits to the same host in the same conversation within
 * 30 minutes update the same row instead of stacking duplicates.
 * Fail-soft until docs/sql/20261212-bot-profile-phase6.sql is applied: a
 * missing table must never break the browser itself.
 */

export interface BrowserTaskInput {
  userId: string;
  botId: string;
  conversationId?: string | null;
  host: string;
  action: string;
}

const RECENT_MS = 30 * 60_000;

/** Pure: should this browser action open/update a task row? */
export function isBrowserTaskAction(action: string, host: string | null | undefined): boolean {
  return Boolean(host) && ["navigate", "login", "show_user"].includes(action);
}

async function db() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as { from: (t: string) => any };
}

/** Mark a visit running; returns the row id or null when unavailable. */
export async function startBrowserTask(input: BrowserTaskInput): Promise<string | null> {
  try {
    const client = await db();
    const since = new Date(Date.now() - RECENT_MS).toISOString();
    let query = client.from("agent_browser_tasks")
      .select("id").eq("user_id", input.userId).eq("bot_id", input.botId).eq("host", input.host)
      .gte("updated_at", since).order("updated_at", { ascending: false }).limit(1);
    query = input.conversationId ? query.eq("conversation_id", input.conversationId) : query.is("conversation_id", null);
    const { data: recent } = await query;
    const now = new Date().toISOString();
    if (recent?.[0]?.id) {
      await client.from("agent_browser_tasks")
        .update({ status: "running", last_action: input.action, updated_at: now })
        .eq("id", recent[0].id).eq("user_id", input.userId);
      return recent[0].id as string;
    }
    const { data, error } = await client.from("agent_browser_tasks").insert({
      user_id: input.userId,
      bot_id: input.botId,
      conversation_id: input.conversationId ?? null,
      title: input.host,
      host: input.host,
      status: "running",
      last_action: input.action,
    }).select("id").single();
    if (error) return null;
    return (data?.id as string) ?? null;
  } catch {
    return null; // table not applied yet
  }
}

export async function finishBrowserTask(id: string | null, userId: string, ok: boolean): Promise<void> {
  if (!id) return;
  try {
    const client = await db();
    await client.from("agent_browser_tasks")
      .update({ status: ok ? "completed" : "failed", updated_at: new Date().toISOString() })
      .eq("id", id).eq("user_id", userId);
  } catch { /* fail-soft */ }
}
