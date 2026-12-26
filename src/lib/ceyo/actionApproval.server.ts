import { fetchPublic, publicBrowserUrl } from "@/lib/computer/browserRules";
import { redactSecrets } from "@/lib/secrets";
import { httpApprovalSummary } from "./egressPolicy";

/** One canonical HTTP approval summary (egressPolicy): names and shape
 *  only, never query/header/body values. Re-exported for existing callers. */
export { httpApprovalSummary };

/**
 * Approval gate for consequential actions (browser send/buy/delete,
 * non-GET http_request, dispatch_webhook, telegram_bot writes,
 * message_person, publish_website, paid apify_run above the free cap,
 * desktop/phone steps), built on the same agent_action_requests +
 * single-claim approval card as Composio integrations. The stored payload
 * executes exactly once, only after the user taps Allow, and only within
 * APPROVAL_TTL_MS of being asked — a stale card can never execute later.
 * "Always allow" is scoped per action type + target (alwaysKey, e.g.
 * "http:api.example.com" never opens browser/webhook on that host) and
 * lives in server-written auth app_metadata.auto_approve_sites, so the
 * browser can never grant itself approvals. Legacy bare-host entries are
 * deliberately no longer honoured: they opened every action type at once.
 */
export type SiteActionKind = "browser" | "http" | "webhook" | "desktop" | "phone" | "telegram" | "message" | "publish" | "apify" | "code" | "vault";
export const SITE_ACTION_SLUGS: Record<SiteActionKind, string> = {
  browser: "CEYO_BROWSER_ACTION",
  http: "CEYO_HTTP_REQUEST",
  webhook: "CEYO_DISPATCH_WEBHOOK",
  desktop: "CEYO_DESKTOP_COMMAND",
  phone: "CEYO_PHONE_TASK",
  telegram: "CEYO_TELEGRAM_BOT",
  message: "CEYO_MESSAGE_PERSON",
  publish: "CEYO_PUBLISH_WEBSITE",
  apify: "CEYO_APIFY_RUN",
  code: "CEYO_RUN_CODE",
  vault: "CEYO_VAULT_FILL",
};
/** Pending approval cards expire: deciding later must re-ask, never run stale. */
export const APPROVAL_TTL_MS = 15 * 60_000;
export function approvalExpired(createdAt: unknown, args: unknown, now = Date.now()): boolean {
  const expiresAt = Date.parse(String((args as { expires_at?: unknown } | null)?.expires_at ?? ""));
  if (Number.isFinite(expiresAt)) return now > expiresAt;
  const created = Date.parse(String(createdAt ?? ""));
  return Number.isFinite(created) && now - created > APPROVAL_TTL_MS;
}
/** Short, secret-safe preview of a payload value for the approval card. */
export function approvalPreview(value: unknown, max = 300): string {
  let text: string;
  try { text = typeof value === "string" ? value : JSON.stringify(value) ?? ""; } catch { text = String(value); }
  text = redactSecrets(text)
    .text.replace(/("(?:[^"]*(?:pass|secret|token|api[_-]?key|auth|credential)[^"]*)"\s*:\s*)"(?:[^"\\]|\\.)*"/gi, '$1"[masked]"')
    .replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}
export function isSiteActionSlug(slug: string): boolean {
  return Object.values(SITE_ACTION_SLUGS).includes(slug);
}
export function hostOf(rawUrl: string): string | null {
  try { return new URL(publicBrowserUrl(rawUrl)).hostname.toLowerCase().replace(/^www\./, ""); } catch { return null; }
}
/** Always-allow matching ignores a leading www. on either side. */
export const normalizeHost = (host: string) => host.toLowerCase().replace(/^www\./, "");

type GateInput = {
  userId: string;
  conversationId?: string | null;
  botId?: string | null;
  kind: SiteActionKind;
  host: string;
  summary: string;
  payload: Record<string, unknown>;
  /**
   * Scope of an "Always allow" grant for this action, or null when this
   * action must be approved every time (spend, publish, phone, desktop).
   * Defaults to `${kind}:${host}` for browser/http/webhook only.
   */
  alwaysKey?: string | null;
};

/**
 * Returns null when the action may run now (user set Always allow for this
 * site), otherwise the approval-card widget JSON the tool must return
 * instead of executing. Without a conversation there is nowhere to show
 * the card, so the action is refused with directions to the app.
 */
export async function gateSiteAction(input: GateInput): Promise<string | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: me } = await supabaseAdmin.auth.admin.getUserById(input.userId).catch(() => ({ data: { user: null } }));
  const host = normalizeHost(input.host);
  const alwaysKey = input.alwaysKey !== undefined
    ? input.alwaysKey
    : (input.kind === "browser" || input.kind === "http" || input.kind === "webhook" ? `${input.kind}:${host}` : null);
  const grants: string[] = Array.isArray(me?.user?.app_metadata?.auto_approve_sites)
    ? me.user.app_metadata.auto_approve_sites.map((h: string) => String(h)) : [];
  // Preview-shell Permissions consumer: permRules + autoReview
  // (user_settings.notifications.preview). never denies outright,
  // alwaysAsk forces the card even over an Always-allow grant,
  // allow-rule / Run Everything auto-runs ONLY alwaysKey-eligible
  // actions (see permissionDecision safety bound).
  try {
    const { loadPreviewSettings } = await import("./previewSettings.server");
    const { permissionDecision } = await import("./previewSettings");
    const decision = permissionDecision(await loadPreviewSettings(input.userId), {
      kind: input.kind, host, summary: input.summary, alwaysKeyEligible: Boolean(alwaysKey),
    });
    if (decision.decision === "deny") {
      return JSON.stringify({ executed: false, denied: true, instruction: `The owner set a Never rule (${JSON.stringify(decision.rule)}) covering this ${input.kind} action on ${host}. Do not perform it or work around it; tell the user they can change it in Settings > Permissions.` });
    }
    if (decision.decision === "allow") return null;
    if (decision.decision === "ask") {
      // fall through to the card, skipping the grant check below
    } else if (alwaysKey && grants.includes(alwaysKey)) return null;
  } catch {
    if (alwaysKey && grants.includes(alwaysKey)) return null;
  }
  if (!input.conversationId) {
    return JSON.stringify({
      approval_required: true, executed: false,
      instruction: `This action on ${input.host} needs the user's approval, and approval cards only work inside the Ceyo app. Do not perform it here. Tell the user, in their language, to open the Ceyo app chat and ask there so they can approve it.`,
    });
  }
  const stored = {
    kind: input.kind, host, botId: input.botId ?? null, summary: input.summary,
    payload: input.payload, alwaysKey, expires_at: new Date(Date.now() + APPROVAL_TTL_MS).toISOString(),
  };
  // Dedupe: asking again before deciding re-shows the same pending card
  // instead of stacking a second executable copy of the same action. An
  // expired copy is closed and a fresh card is asked instead.
  const { data: existing } = await supabaseAdmin.from("agent_action_requests")
    .select("id,arguments,created_at").eq("user_id", input.userId).eq("conversation_id", input.conversationId)
    .eq("tool_slug", SITE_ACTION_SLUGS[input.kind]).eq("status", "pending")
    .order("created_at", { ascending: false }).limit(5);
  const sameAction = (row: { arguments: unknown }) => {
    const a = (row.arguments ?? {}) as Record<string, unknown>;
    return a.kind === stored.kind && a.host === stored.host && a.summary === stored.summary
      && JSON.stringify(a.payload) === JSON.stringify(stored.payload);
  };
  const duplicate = (existing ?? []).find((row: { arguments: unknown; created_at?: string }) => sameAction(row) && !approvalExpired(row.created_at, row.arguments));
  const card = (id: string, instruction: string) => JSON.stringify({
    type: "ceyo.widget", widget: "action_approval",
    // The widget carries only the summary — never the payload (headers/body
    // may hold credentials the model supplied; they stay in the DB row).
    data: { id, app: host, host, kind: input.kind, action: input.summary, description: input.summary, allow_always: Boolean(alwaysKey), expires_at: stored.expires_at },
    instruction,
  });
  if (duplicate) {
    return card(duplicate.id, "An approval card for this exact action is already shown to the user. Stop and wait for their decision; do not repeat or work around this action.");
  }
  for (const row of existing ?? []) {
    if (sameAction(row) && approvalExpired(row.created_at, row.arguments)) {
      await supabaseAdmin.from("agent_action_requests").update({ status: "expired" }).eq("id", row.id).eq("user_id", input.userId).eq("status", "pending");
    }
  }
  const { data: request, error } = await supabaseAdmin.from("agent_action_requests").insert({
    user_id: input.userId,
    conversation_id: input.conversationId,
    account_id: host,
    tool_slug: SITE_ACTION_SLUGS[input.kind],
    arguments: stored as never,
  }).select("id").single();
  if (error || !request) throw new Error("Approval request could not be saved; the action was not performed.");
  return card(request.id, "An approval card is shown to the user. Stop and wait for their decision; do not repeat or work around this action. When they approve, it runs exactly as stored and you continue from the result. The card expires in 15 minutes.");
}

const clip = (s: string, n = 15000) => (s.length > n ? `${s.slice(0, n)}\n…[truncated]` : s);

/** Executes one stored http_request payload through the SSRF-guarded fetch. */
export async function executeHttpRequest(payload: Record<string, unknown>): Promise<string> {
  const method = String(payload.method || "GET").toUpperCase();
  const headers: Record<string, string> = { ...(payload.headers as Record<string, string> | undefined) };
  let body: string | undefined;
  if (payload.body !== undefined && method !== "GET") {
    body = typeof payload.body === "string" ? payload.body : JSON.stringify(payload.body);
    if (typeof payload.body !== "string" && !Object.keys(headers).some((h) => h.toLowerCase() === "content-type")) headers["Content-Type"] = "application/json";
  }
  const r = await fetchPublic(String(payload.url), { method, headers, body });
  return JSON.stringify({ status: r.status, ok: r.ok, content_type: r.headers.get("content-type"), body: clip(await r.text()) });
}

/** Executes one stored dispatch_webhook payload through the SSRF-guarded fetch. */
export async function executeWebhook(payload: Record<string, unknown>): Promise<string> {
  const r = await fetchPublic(String(payload.url), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload.payload ?? {}),
  });
  return JSON.stringify({ status: r.status, ok: r.ok, body: clip(await r.text(), 2000) });
}

/**
 * Runs an approved site action exactly as stored. Called only from the
 * approval endpoint after its single-claim transition to "running".
 */
export async function executeApprovedSiteAction(
  userId: string,
  pending: { tool_slug: string; arguments: unknown; conversation_id?: string },
  // The approving user's own RLS client, when the caller has it: kinds whose
  // RPCs read auth.uid() (message_person) must run as the user, not admin.
  userDb?: { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>; from: (table: string) => any },
): Promise<unknown> {
  const args = (pending.arguments ?? {}) as { kind?: SiteActionKind; botId?: string | null; payload?: Record<string, unknown> };
  const payload = args.payload ?? {};
  if (args.kind === "http") return { result: await executeHttpRequest(payload) };
  if (args.kind === "webhook") return { result: await executeWebhook(payload) };
  if (args.kind === "telegram" || args.kind === "publish") {
    // Re-run the exact tool with the gate pre-satisfied by this approval;
    // the Telegram token was stored vault-encrypted, never in plain text.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { extraTools } = await import("./extraTools.server");
    const toolName = String(payload.tool || (args.kind === "publish" ? "publish_website" : "telegram_bot"));
    const tool = extraTools({ db: supabaseAdmin as never, userId, conversationId: pending.conversation_id, botId: args.botId ?? null, preApproved: true })
      .find((t) => t.name === toolName);
    if (!tool) throw new Error("Approved action tool unavailable");
    const { tool: _tool, token_ciphertext, ...rest } = payload;
    let token: string | undefined;
    if (token_ciphertext) {
      const { decryptVaultSecret } = await import("./vaultCrypto.server");
      token = await decryptVaultSecret(String(token_ciphertext)) ?? undefined;
      if (!token) throw new Error("Approved Telegram action could not be decrypted; it was not performed. Ask again in chat.");
    }
    return { result: await tool.run({ ...rest, ...(token ? { token } : {}) }) };
  }
  if (args.kind === "message") {
    if (!userDb) throw new Error("Approved message needs the user's session; it was not sent.");
    const username = String(payload.username || "").replace(/^@/, "").toLowerCase();
    const opened = await userDb.rpc("open_direct_thread", { p_username: username });
    if (opened.error) throw new Error(/No user|not found/i.test(opened.error.message) ? `No Ceyo user is called @${username}.` : opened.error.message);
    const sent = await userDb.from("people_messages")
      .insert({ thread_id: opened.data as string, sender_id: userId, content: String(payload.text || "") })
      .select("id,created_at").single();
    if (sent.error) throw new Error(/row-level security|policy|blocked/i.test(sent.error.message) ? `Messages to @${username} are blocked.` : sent.error.message);
    return { result: JSON.stringify({ sent: true, to: `@${username}`, thread_id: opened.data, message_id: sent.data.id }) };
  }
  if (args.kind === "apify") {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { apifyTools } = await import("./apifyTools.server");
    const tool = apifyTools({ db: supabaseAdmin as never, userId, signal: AbortSignal.timeout(55_000), preApproved: true })
      .find((t) => t.name === "apify_run");
    if (!tool) throw new Error("Approved Apify action unavailable");
    return { result: await tool.run(payload) };
  }
  if (args.kind === "desktop") {
    const { runDesktopCommand } = await import("./desktop.server");
    return { result: await runDesktopCommand(userId, payload.command as never, (payload.args ?? {}) as Record<string, unknown>, 55_000) };
  }
  if (args.kind === "phone") {
    const { runPhoneTask } = await import("./control.server");
    return { result: await runPhoneTask(userId, String(payload.task || ""), 55_000, { sensitiveApproved: true, source: payload.source === "voice" ? "voice" : "chat" }) };
  }
  if (args.kind === "browser") {
    if (!args.botId) throw new Error("Browser action has no bot");
    const { createBotBrowser } = await import("@/lib/computer/browser.server");
    const browser = createBotBrowser(userId, args.botId);
    try {
      // The approval card was the gate: DOM classification must not
      // re-block the exact action the user approved (secret-field refusal
      // still applies inside — approval never licenses typing secrets).
      return { result: await browser.run(payload, { approved: true }) };
    } finally {
      await browser.close().catch(() => undefined);
    }
  }
  if (args.kind === "code") {
    // Egress-gated run_code, approved exactly as stored. Runs in the same
    // per-conversation sandbox the loop uses, so files persist.
    const { createComputer } = await import("@/lib/computer/e2b.server");
    const { normalizeLanguage } = await import("@/lib/computer/execution");
    const conversationId = typeof payload.conversationId === "string" ? payload.conversationId : pending.conversation_id;
    const computer = createComputer(conversationId ? { conversationId, userId } : undefined);
    try {
      const out = await computer.run(String(payload.code || ""), normalizeLanguage(payload.language as string | undefined));
      if (!out.ok) throw new Error(`Code failed, fix it or try another approach:\n${out.output}`);
      return { result: out.output };
    } finally {
      await computer.close().catch(() => undefined);
    }
  }
  if (args.kind === "vault") {
    // Standing-password fill the user confirmed for one exact hostname.
    // The secret is re-resolved server-side at execution; it was never in
    // the stored payload. fillVaultField re-reads the actual page origin
    // and refuses if the page moved to another host since confirmation.
    if (!args.botId) throw new Error("Vault fill has no bot");
    const { createBotBrowser } = await import("@/lib/computer/browser.server");
    const { fillVaultField } = await import("./vaultFill.server");
    const browser = createBotBrowser(userId, args.botId);
    try {
      const outcome = await fillVaultField({
        userId, browser,
        selector: String(payload.selector || ""),
        field: "permanent_password",
        confirmedHost: String(payload.confirmedHost || ""),
      });
      if (!outcome.filled) throw new Error("Vault fill was not confirmed for this site; nothing was filled.");
      return { result: JSON.stringify({ filled_from_vault: true, field: "permanent_password", site: outcome.host }) };
    } finally {
      await browser.close().catch(() => undefined);
    }
  }
  throw new Error("Unknown approved action");
}

/** Sensitive phone step on a voice call: store it pending and ask BY VOICE.
 * No chat approval card is shown; the next spoken approve/deny resolves it. */
export async function requestVoicePhoneApproval(input: { userId: string; conversationId: string; botId: string | null; task: string }): Promise<string> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const stored = { kind: "phone", host: "ceyo-control", botId: input.botId, summary: `Phone: ${input.task.slice(0, 500)}`, payload: { task: input.task, sensitive: true, source: "voice" }, alwaysKey: null, expires_at: new Date(Date.now() + 10 * 60_000).toISOString() };
  const { data: existing } = await supabaseAdmin.from("agent_action_requests")
    .select("id,arguments,created_at").eq("user_id", input.userId).eq("conversation_id", input.conversationId)
    .eq("tool_slug", SITE_ACTION_SLUGS.phone).eq("status", "pending")
    .order("created_at", { ascending: false }).limit(5);
  const duplicate = (existing ?? []).find((row: { arguments: any; created_at?: string }) =>
    row.arguments?.payload?.task === input.task && row.arguments?.payload?.source === "voice"
    && !approvalExpired(row.created_at, row.arguments));
  if (!duplicate) {
    const { error } = await supabaseAdmin.from("agent_action_requests").insert({
      user_id: input.userId, conversation_id: input.conversationId, account_id: "ceyo-control",
      tool_slug: SITE_ACTION_SLUGS.phone, arguments: stored as never,
    });
    if (error) throw new Error("Approval request could not be saved; the phone action was not performed.");
  }
  return JSON.stringify({
    approval_required: true, executed: false, channel: "voice",
    instruction: "This phone step is sensitive, so it has NOT run yet. Ask the user OUT LOUD on this call, in their language, to say approve (وافق) to do it or cancel (إلغاء) to stop. Do NOT mention chat, cards, or tapping anything. Then stop and wait for their spoken answer.",
  });
}

/** Resolve a pending voice phone approval from a spoken approve/deny.
 * Returns null when the words are not a decision or nothing is pending. */
export async function resolveVoicePhoneApproval(input: { userId: string; conversationId: string; transcript: string; language?: string }): Promise<{ handled: true; spoken: string } | null> {
  const { voiceApprovalDecision } = await import("./phoneSensitivity");
  const decision = voiceApprovalDecision(input.transcript);
  if (!decision) return null;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: rows } = await supabaseAdmin.from("agent_action_requests")
    .select("id,arguments,created_at").eq("user_id", input.userId).eq("conversation_id", input.conversationId)
    .eq("tool_slug", SITE_ACTION_SLUGS.phone).eq("status", "pending")
    .order("created_at", { ascending: false }).limit(5);
  const pending = (rows ?? []).find((r: any) => r.arguments?.payload?.source === "voice" && !approvalExpired(r.created_at, r.arguments));
  if (!pending) return null;
  const arabic = (input.language || "").startsWith("ar") || /[\u0600-\u06FF]/.test(input.transcript);
  const { data: claimed } = await supabaseAdmin.from("agent_action_requests")
    .update({ status: decision === "approve" ? "running" : "rejected" })
    .eq("id", pending.id).eq("user_id", input.userId).eq("status", "pending").select("id");
  if (!claimed?.length) return null;
  if (decision === "deny") return { handled: true, spoken: arabic ? "تمام، لغيتها ومش هنفذها." : "Okay, cancelled — I won't do it." };
  try {
    const result = await executeApprovedSiteAction(input.userId, { tool_slug: SITE_ACTION_SLUGS.phone, arguments: pending.arguments });
    await supabaseAdmin.from("agent_action_requests").update({ status: "completed", result: result as never }).eq("id", pending.id).eq("user_id", input.userId);
    const pendingPhone = Boolean((result as any)?.result?.pending);
    return { handled: true, spoken: pendingPhone
      ? (arabic ? "تمام، بعتها للتليفون ولسه مستني رده." : "Done — sent to your phone, still waiting for its reply.")
      : (arabic ? "تمام، نفذتها على تليفونك." : "Done, executed on your phone.") };
  } catch (e) {
    await supabaseAdmin.from("agent_action_requests").update({ status: "failed" }).eq("id", pending.id).eq("user_id", input.userId);
    return { handled: true, spoken: arabic ? `معلش، مقدرتش أنفذها: ${e instanceof Error ? e.message.slice(0, 160) : "حصلت مشكلة"}` : `Sorry, I couldn't do it: ${e instanceof Error ? e.message.slice(0, 160) : "something went wrong"}` };
  }
}
