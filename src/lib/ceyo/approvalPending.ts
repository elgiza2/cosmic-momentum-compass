/**
 * Safe projection of agent_action_requests rows for approval UIs that
 * cannot render the in-chat widget (the preview shell). The stored
 * `arguments` hold the executable payload — headers, bodies, tokens,
 * page HTML — and must NEVER reach the browser. This mapper returns
 * only what the approval card itself already shows (summary/host/app)
 * plus a redacted, truncated detail preview. Pure and dependency-free
 * so it is unit-testable without the server bundle.
 */

/** Keep in sync with SITE_ACTION_SLUGS in actionApproval.server.ts.
 *  Duplicated (not imported) so this module stays browser/test-safe:
 *  actionApproval.server.ts pulls SSRF fetch + secret handling. */
export const SITE_ACTION_SLUGS = [
  "CEYO_BROWSER_ACTION", "CEYO_HTTP_REQUEST", "CEYO_DISPATCH_WEBHOOK",
  "CEYO_DESKTOP_COMMAND", "CEYO_PHONE_TASK", "CEYO_TELEGRAM_BOT",
  "CEYO_MESSAGE_PERSON", "CEYO_PUBLISH_WEBSITE", "CEYO_APIFY_RUN",
  "CEYO_RUN_CODE", "CEYO_VAULT_FILL",
] as const;

/** Mirror of APPROVAL_TTL_MS in actionApproval.server.ts. */
export const APPROVAL_TTL_MS = 15 * 60_000;

export type PendingApproval = {
  id: string;
  conversationId: string;
  /** Bot/group that owns the conversation; null when unresolvable
   *  (shell falls back to the primary bot, never drops the card). */
  botId: string | null;
  kind: "site" | "integration";
  status: "pending" | "running";
  /** Connected-app slug (integration) or host (site). */
  app: string;
  host: string | null;
  /** Human action label, e.g. "Send email" / the stored summary. */
  action: string;
  summary: string;
  /** Redacted payload preview, max ~300 chars. Never raw arguments. */
  detail: string;
  allowAlways: boolean;
  createdAt: string;
  expiresAt: string;
};

export type ApprovalRow = {
  id: string;
  conversation_id: string;
  account_id: string;
  tool_slug: string;
  arguments: unknown;
  status: string;
  created_at: string;
};

/** Secret-safe preview: mask credential-shaped values, collapse, clip.
 *  Same masking rule as approvalPreview() in actionApproval.server.ts. */
export function approvalDetailPreview(value: unknown, max = 300): string {
  let text: string;
  try { text = typeof value === "string" ? value : JSON.stringify(value) ?? ""; }
  catch { text = String(value); }
  text = text
    .replace(/("(?:[^"]*(?:pass|secret|token|api[_-]?key|auth|credential)[^"]*)"\s*:\s*)"(?:[^"\\]|\\.)*"/gi, '$1"[masked]"')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/g, "$1 [masked]")
    .replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export function approvalExpiresAt(row: Pick<ApprovalRow, "arguments" | "created_at">): number {
  const stored = Date.parse(String((row.arguments as { expires_at?: unknown } | null)?.expires_at ?? ""));
  if (Number.isFinite(stored)) return stored;
  const created = Date.parse(String(row.created_at ?? ""));
  return Number.isFinite(created) ? created + APPROVAL_TTL_MS : NaN;
}

/** True when a pending row is past its TTL (stale cards never execute;
 *  the server closes them on decide/status/list). Running rows are
 *  claimed work, not expirable here — stale claims are failed by
 *  integrationApproval/integrationApprovalStatus after 5 minutes. */
export function isExpiredPending(row: ApprovalRow, now = Date.now()): boolean {
  if (row.status !== "pending") return false;
  const expires = approvalExpiresAt(row);
  return Number.isFinite(expires) && now > expires;
}

const humanAction = (slug: string, app: string) =>
  slug.replace(new RegExp(`^${app.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}_`, "i"), "")
    .replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

/**
 * Map one row to its safe card shape, or null when it must not be
 * shown as decidable (already decided, or pending past expiry).
 */
export function toPendingApproval(
  row: ApprovalRow,
  opts: {
    appByAccountId?: Record<string, string>;
    botByConversationId?: Record<string, string | null>;
    now?: number;
  } = {},
): PendingApproval | null {
  if (row.status !== "pending" && row.status !== "running") return null;
  const now = opts.now ?? Date.now();
  if (isExpiredPending(row, now)) return null;
  const args = (row.arguments ?? {}) as Record<string, unknown>;
  const site = (SITE_ACTION_SLUGS as readonly string[]).includes(row.tool_slug);
  const expires = approvalExpiresAt(row);
  const base = {
    id: row.id,
    conversationId: row.conversation_id,
    botId: opts.botByConversationId?.[row.conversation_id] ?? null,
    status: row.status as "pending" | "running",
    createdAt: row.created_at,
    expiresAt: Number.isFinite(expires) ? new Date(expires).toISOString() : row.created_at,
  };
  if (site) {
    const host = String(args.host || row.account_id || "");
    const summary = String(args.summary || row.tool_slug);
    return {
      ...base, kind: "site", app: host, host: host || null,
      action: summary, summary,
      // Stored payload stays server-side; the summary was built with
      // approvalPreview() at gate time and is all the card may show.
      detail: approvalDetailPreview(summary),
      allowAlways: typeof args.alwaysKey === "string" && Boolean(args.alwaysKey),
    };
  }
  const app = opts.appByAccountId?.[row.account_id] || "app";
  const action = humanAction(row.tool_slug, app);
  return {
    ...base, kind: "integration", app, host: null,
    action, summary: `${action} on ${app}`,
    detail: approvalDetailPreview(args),
    // "Always allow" for a connected app is stored per app in
    // app_metadata.auto_approve_apps by integrationApproval.
    allowAlways: true,
  };
}
