import { redactSecrets } from "@/lib/secrets";

/** Safe diagnostic for a failed chat reply: a stable code plus a short,
 *  secret-redacted detail, shown in the in-chat error note so the owner can
 *  see WHY a reply died (no keys vs provider 400 vs usage…) instead of a
 *  generic "something went wrong". Never includes credentials. */
export function chatDiag(error: unknown): string {
  const raw = error instanceof Error ? `${error.name}: ${error.message}` : String(error ?? "");
  const detail = redactSecrets(raw).text
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\s+/g, " ")
    .slice(0, 220);
  const provider = raw.match(/\[provider (\d{3})/)?.[1] ?? raw.match(/provider[^\d]{0,12}(\d{3})/i)?.[1];
  const code =
    /AI is not configured|no provider keys/i.test(raw) ? "ai_not_configured"
    : /key lookup timed out/i.test(raw) ? "key_lookup_timeout"
    : provider ? `provider_${provider}`
    : /overloaded|429/.test(raw) ? "provider_429"
    : /Could not check usage|agent_usage_status|charge_agent_usage/i.test(raw) ? "usage_check"
    : /saved memory|agent_memories/i.test(raw) ? "memory_load"
    : /ZodError|invalid_type|unrecognized_keys/i.test(raw) ? "bad_message_shape"
    : /time limit|timed out|timeout/i.test(raw) ? "timeout"
    : /fetch failed|network|terminated|ECONN|socket/i.test(raw) ? "network"
    : /No answer was completed/i.test(raw) ? "empty_answer"
    : "unknown";
  return `[diag: ${code} — ${detail}]`;
}
