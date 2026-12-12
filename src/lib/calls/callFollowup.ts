import { supabase } from "@/integrations/supabase/client";
import type { ActiveCall } from "./callStore";
import type { CallTurn } from "@/lib/livekit/livekitCall";
import { hasCallConversation } from "./callConversation";

/**
 * After a call ends. Voice calls (Phase 4) already saved every turn live
 * in the chat server-side, so their follow-up only records duration/
 * metering and refreshes the chat — never a duplicate summary. Video calls
 * keep the old summary+task follow-up from ephemeral turns.
 */
export async function sendCallFollowup(
  call: ActiveCall,
  turns: CallTurn[],
  language: string,
  live?: { callId?: string; conversationId?: string; durationSeconds?: number },
) {
  const savedLive = call.kind === "voice";
  if (!savedLive && !hasCallConversation(turns)) return;
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("Please sign in");
  const response = await fetch("/api/call-followup", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` },
    body: JSON.stringify({
      callId: live?.callId || call.key,
      conversationId: live?.conversationId || call.conversationId,
      botId: call.agent.id, kind: call.kind, language,
      savedLive,
      durationSeconds: live?.durationSeconds,
      turns: savedLive ? [] : turns.slice(-100).map(t => ({ ...t, text: t.text.slice(0, 4000) })),
    }),
  });
  window.dispatchEvent(new Event("ceyo-action-completed"));
  if (!response.ok) throw new Error("Could not send the call follow-up.");
  // Work the user asked for during the call starts right away in the chat.
  const result = await response.json().catch(() => ({})) as { conversationId?: string; task?: string };
  if (result.task && result.conversationId) window.dispatchEvent(new CustomEvent("ceyo-call-task", { detail: { conversationId: result.conversationId, task: result.task } }));
}
