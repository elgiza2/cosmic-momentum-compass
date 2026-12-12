import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

export const integrationAccounts = createServerFn({ method: "POST" }).handler(async () => {
  const { authenticate } = await import("./auth.server");
  const { accounts } = await import("./composio.server");
  const { userId } = await authenticate(getRequest());
  return { accounts: await accounts(userId) };
});
export const integrationToolkits = createServerFn({ method: "POST" }).handler(async () => {
  const { authenticate } = await import("./auth.server");
  const { listToolkits } = await import("./composio.server");
  await authenticate(getRequest());
  // Slim wire shape: defaults omitted (available=true, managed/no-auth),
  // ~844KB -> ~527KB for 2,259 rows (owner lag report Dec 12 02:47).
  const toolkits = (await listToolkits()).map((t) => ({
    slug: t.slug, name: t.name, description: t.description, categories: t.categories,
    ...(t.logo ? { logo: t.logo } : {}),
    ...(t.available ? {} : { available: false as const }),
    ...(t.authType === "oauth_app" || t.authType === "own_credentials" ? { authType: t.authType } : {}),
    ...(t.docsUrl ? { docsUrl: t.docsUrl } : {}),
    ...(t.domain ? { domain: t.domain } : {}),
  }));
  return { toolkits };
});
/** Per-user OAuth auth-config mapping in server-written app_metadata
 *  (config id + slug only — the client secret is never stored). */
async function oauthConfigStore(userId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const read = async (): Promise<Record<string, string>> => {
    const { data: u } = await supabaseAdmin.auth.admin.getUserById(userId);
    const map = u.user?.app_metadata?.composio_oauth_configs;
    return map && typeof map === "object" ? (map as Record<string, string>) : {};
  };
  return {
    get: async (slug: string) => (await read())[slug] || null,
    set: async (slug: string, configId: string) => {
      const { data: u } = await supabaseAdmin.auth.admin.getUserById(userId);
      const map = { ...(await read()), [slug]: configId };
      await supabaseAdmin.auth.admin.updateUserById(userId, { app_metadata: { ...(u.user?.app_metadata || {}), composio_oauth_configs: map } });
    },
  };
}
export const integrationConnect = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ app: z.string().min(1).max(100) }).parse(input))
  .handler(async ({ data }) => {
    const { authenticate } = await import("./auth.server");
    const { connectAccount } = await import("./composio.server");
    const request = getRequest();
    const { userId } = await authenticate(request);
    const origin = new URL(request.url).origin;
    return connectAccount(userId, data.app, `${origin}/connected?app=${encodeURIComponent(data.app)}`, await oauthConfigStore(userId));
  });
/** OAuth-only toolkits (542): the user's own developer-app credentials go
 *  straight to Composio; only the created config id is kept for reuse. */
export const integrationConnectOAuthApp = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ app: z.string().min(1).max(100), clientId: z.string().trim().min(1).max(500), clientSecret: z.string().trim().min(1).max(1000) }).parse(input))
  .handler(async ({ data }) => {
    const { authenticate } = await import("./auth.server");
    const { connectWithOAuthApp } = await import("./composio.server");
    const request = getRequest();
    const { userId } = await authenticate(request);
    const origin = new URL(request.url).origin;
    return connectWithOAuthApp(userId, data.app, data.clientId, data.clientSecret, `${origin}/connected?app=${encodeURIComponent(data.app)}`, await oauthConfigStore(userId));
  });
export const integrationDisconnect = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ accountId: z.string().min(1).max(200) }).parse(input))
  .handler(async ({ data }) => {
    const { authenticate } = await import("./auth.server");
    const { ownedAccount, composio } = await import("./composio.server");
    const { userId } = await authenticate(getRequest());
    await ownedAccount(userId, data.accountId);
    await composio(`/connected_accounts/${encodeURIComponent(data.accountId)}`, "DELETE");
    return { ok: true };
  });
export const integrationApproval = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ id: z.string().uuid(), approved: z.boolean(), always: z.boolean().optional() }).parse(input))
  .handler(async ({ data }) => {
    const { authenticate } = await import("./auth.server");
    const { executeAction, accounts: listAccounts } = await import("./composio.server");
    const { db, userId } = await authenticate(getRequest());
    const { data: pending, error } = await db.from("agent_action_requests").select("*").eq("id", data.id).eq("user_id", userId).single();
    if (error || !pending) throw new Error("Request not found");
    if (pending.status !== "pending") return { status: pending.status };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: claimed, error: claimError } = await supabaseAdmin.from("agent_action_requests").update({ status: data.approved ? "running" : "rejected" }).eq("id", pending.id).eq("user_id", userId).eq("status", "pending").select("id");
    if (claimError) throw new Error(claimError.message);
    if (!claimed?.length) return { status: "running" };
    if (!data.approved) return { status: "rejected" };
    const { isSiteActionSlug, executeApprovedSiteAction } = await import("./actionApproval.server");
    if (isSiteActionSlug(pending.tool_slug)) {
      // Browser/http/webhook gate (actionApproval.server): "Always allow" is
      // per site host, stored server-side like auto_approve_apps.
      const host = String((pending.arguments as { host?: string } | null)?.host || pending.account_id || "");
      if (data.always && host.includes(".")) {
        const { data: u } = await supabaseAdmin.auth.admin.getUserById(userId);
        const list = new Set<string>(Array.isArray(u.user?.app_metadata?.auto_approve_sites) ? u.user.app_metadata.auto_approve_sites : []);
        list.add(host);
        await supabaseAdmin.auth.admin.updateUserById(userId, { app_metadata: { ...(u.user?.app_metadata || {}), auto_approve_sites: [...list] } });
      }
      let siteResult;
      try {
        siteResult = await executeApprovedSiteAction(userId, pending);
      } catch (error) {
        await supabaseAdmin.from("agent_action_requests").update({ status: "failed" }).eq("id", pending.id).eq("user_id", userId);
        throw error;
      }
      const { error: siteWriteError } = await supabaseAdmin.from("agent_action_requests").update({ status: "completed", result: siteResult as never }).eq("id", pending.id).eq("user_id", userId);
      if (siteWriteError) throw new Error("The action ran, but its receipt could not be saved. Do not repeat the action.");
      const summary = String((pending.arguments as { summary?: string } | null)?.summary || pending.tool_slug);
      const { error: siteDeliveryError } = await db.from("messages").upsert({ id: pending.id, user_id: userId, conversation_id: pending.conversation_id, role: "assistant", content: `✓ ${summary}`, metadata: { internal: true, action_id: pending.id, action_result: JSON.stringify(siteResult).slice(0, 4000) } }, { onConflict: "id", ignoreDuplicates: true });
      if (siteDeliveryError) throw new Error("The action completed, but its chat receipt could not be saved.");
      return { status: "completed" };
    }
    if (data.always) {
      // "Always allow" is the user's own choice for this app; stored where only the server can write it.
      const app = (await listAccounts(userId)).find((a: { id: string }) => a.id === pending.account_id)?.app;
      if (app) {
        const { data: u } = await supabaseAdmin.auth.admin.getUserById(userId);
        const list = new Set<string>(Array.isArray(u.user?.app_metadata?.auto_approve_apps) ? u.user.app_metadata.auto_approve_apps : []);
        list.add(String(app));
        await supabaseAdmin.auth.admin.updateUserById(userId, { app_metadata: { ...(u.user?.app_metadata || {}), auto_approve_apps: [...list] } });
      }
    }
    let result;
    try {
      result = await executeAction(userId, { account_id: pending.account_id, tool_slug: pending.tool_slug, arguments: pending.arguments });
    } catch (error) {
      await supabaseAdmin.from("agent_action_requests").update({ status: "failed" }).eq("id", pending.id).eq("user_id", userId);
      throw error;
    }
    const { error: writeError } = await supabaseAdmin.from("agent_action_requests").update({ status: "completed", result }).eq("id", pending.id).eq("user_id", userId);
    if (writeError) throw new Error("The action ran, but its receipt could not be saved. Do not repeat the action.");
    const { error: deliveryError } = await db.from("messages").upsert({ id: pending.id, user_id: userId, conversation_id: pending.conversation_id, role: "assistant", content: `✓ ${pending.tool_slug.replace(/_/g, " ").toLowerCase()}`, metadata: { internal: true, action_id: pending.id, action_result: JSON.stringify(result.data || result).slice(0, 4000) } }, { onConflict: "id", ignoreDuplicates: true });
    if (deliveryError) throw new Error("The action completed, but its chat receipt could not be saved.");
    return { status: "completed" };
  });
export const integrationApprovalStatus = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    const { authenticate } = await import("./auth.server");
    const { db, userId } = await authenticate(getRequest());
    const { data: request, error } = await db.from("agent_action_requests").select("status").eq("id", data.id).eq("user_id", userId).single();
    if (error) throw new Error(error.message);
    return { status: request.status };
  });/** Per-app Allow/Ask permissions for the Connectors page. Stored in
 * server-written app_metadata (browser cannot grant itself approvals). */
export const integrationPermissions = createServerFn({ method: "POST" }).handler(async () => {
  const { authenticate } = await import("./auth.server");
  const { userId } = await authenticate(getRequest());
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: u } = await supabaseAdmin.auth.admin.getUserById(userId);
  const meta = u.user?.app_metadata || {};
  return {
    permissions: (meta.integration_permissions && typeof meta.integration_permissions === "object" ? meta.integration_permissions : {}) as Record<string, { read?: string; write?: string; background?: string }>,
    autoApproveApps: (Array.isArray(meta.auto_approve_apps) ? meta.auto_approve_apps : []) as string[],
  };
});
export const integrationPermissionSet = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({
    app: z.string().min(1).max(100),
    kind: z.enum(["read", "write", "background"]),
    mode: z.enum(["allow", "ask", "deny"]),
  }).parse(input))
  .handler(async ({ data }) => {
    const { authenticate } = await import("./auth.server");
    const { userId } = await authenticate(getRequest());
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: u } = await supabaseAdmin.auth.admin.getUserById(userId);
    const meta = u.user?.app_metadata || {};
    const all = { ...(meta.integration_permissions && typeof meta.integration_permissions === "object" ? meta.integration_permissions : {}) } as Record<string, Record<string, string>>;
    all[data.app] = { ...(all[data.app] || {}), [data.kind]: data.mode };
    // Keep legacy auto_approve_apps in sync with the write permission.
    const auto = new Set<string>(Array.isArray(meta.auto_approve_apps) ? meta.auto_approve_apps : []);
    if (data.kind === "write") { if (data.mode === "allow") auto.add(data.app); else auto.delete(data.app); }
    await supabaseAdmin.auth.admin.updateUserById(userId, { app_metadata: { ...meta, integration_permissions: all, auto_approve_apps: [...auto] } });
    return { ok: true };
  });
