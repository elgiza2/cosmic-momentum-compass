import { createFileRoute } from "@tanstack/react-router";
import { PLAN_PRICES } from "@/lib/payments/plans";
import type { SupabaseClient } from "@supabase/supabase-js";

// Untyped owner-scoped client, same as usage.server's entitlement reads:
// live profile columns differ from the generated types.
type Db = SupabaseClient<any, any, any>;

const noStore = { "Cache-Control": "no-store" };

/**
 * Account snapshot for the Ceyo Control companion app (si.ceyo.control, a
 * separate Android app). It signs in with the same Supabase email OTP and
 * calls this with its Bearer access token to show the real account and plan.
 * Read-only: never returns tokens, secrets, or raw token counts — usage is
 * a percentage only.
 */

type ProfileBits = { displayName: string | null; username: string | null };

/** Owner-scoped profile read; column sets degrade rich -> single -> none so a
 * schema without one of the columns still returns the other (fail-soft). */
async function readProfile(db: Db, userId: string): Promise<ProfileBits> {
  for (const cols of ["display_name,username", "display_name", "username"]) {
    try {
      const { data, error } = await db.from("profiles").select(cols).eq("id", userId).maybeSingle();
      if (!error) {
        const row = (data ?? {}) as { display_name?: unknown; username?: unknown };
        return {
          displayName: typeof row.display_name === "string" && row.display_name ? row.display_name : null,
          username: typeof row.username === "string" && row.username ? row.username : null,
        };
      }
    } catch { /* try the next column set */ }
  }
  return { displayName: null, username: null };
}

/** The caller's own email from the verified bearer token; fail-soft null. */
async function readEmail(db: Db, request: Request, userId: string): Promise<string | null> {
  try {
    const token = /^Bearer\s+(.+)$/i.exec((request.headers.get("authorization") || "").trim())?.[1]?.trim() || "";
    if (!token || typeof db.auth?.getUser !== "function") return null;
    const { data, error } = await db.auth.getUser(token);
    if (error || data?.user?.id !== userId) return null;
    return typeof data.user.email === "string" && data.user.email ? data.user.email : null;
  } catch {
    return null;
  }
}

async function handle(request: Request) {
  // Two real callers: the signed-in user (browser/app session) and a linked
  // Ceyo Control phone (device token from the ceyo.si/link approval flow).
  let auth: { db: any; userId: string } | null = null;
  const bearer = /^Bearer\s+(.+)$/i.exec((request.headers.get("authorization") || "").trim())?.[1]?.trim() || "";
  if (bearer.startsWith("ceyo_ctrl_")) {
    try {
      const { authenticateControlDevice } = await import("@/lib/ceyo/control.server");
      const { db, device } = await authenticateControlDevice(request);
      auth = { db, userId: device.user_id };
    } catch {
      return Response.json({ error: "This phone was unlinked. Link it again in Ceyo Control." }, { status: 401, headers: noStore });
    }
  } else {
    const { authenticate } = await import("@/lib/ceyo/auth.server");
    auth = await authenticate(request).catch(() => null);
  }
  if (!auth) return Response.json({ error: "Please sign in" }, { status: 401, headers: noStore });

  const { getUsageStatus } = await import("@/lib/ceyo/usage.server");
  let usage;
  try {
    usage = await getUsageStatus(auth.db, auth.userId);
  } catch {
    return Response.json(
      { error: "Could not check usage. Please try again later.", code: "usage_unavailable" },
      { status: 503, headers: noStore },
    );
  }

  const [profile, email] = await Promise.all([
    readProfile(auth.db, auth.userId),
    readEmail(auth.db, request, auth.userId),
  ]);

  const usagePercent = usage.tokenLimit > 0
    ? Math.min(100, Math.max(0, Math.round((usage.tokensToday / usage.tokenLimit) * 100)))
    : 0;

  return Response.json({
    userId: auth.userId,
    email,
    displayName: profile.displayName,
    username: profile.username,
    plan: usage.plan,
    isPaid: usage.isPaid,
    hasAccess: usage.hasAccess,
    trialActive: usage.trialActive,
    trialEndsAt: usage.trialEndsAt,
    usagePercent,
    pricing: { plus: PLAN_PRICES.plus.monthly, pro: PLAN_PRICES.pro.monthly, ultra: PLAN_PRICES.ultra.monthly },
    app: { package: "si.ceyo.control", minAndroid: 12 },
  }, { headers: noStore });
}

export const Route = createFileRoute("/api/control/me")({
  server: { handlers: { GET: async ({ request }) => handle(request) } },
});
