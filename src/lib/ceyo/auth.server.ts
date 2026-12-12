import { createClient } from "@supabase/supabase-js";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/lib/api/supabaseServerConfig";

export async function authenticate(request: Request) {
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) throw new Error("Please sign in");
  // The project URL and publishable key are public values already shipped in
  // the browser bundle (see supabaseServerConfig), so a host that only set
  // the browser VITE_* vars must not break every /api route (chat, billing,
  // usage, integrations). Server env vars still win when present.
  const url = (process.env.SUPABASE_URL || process.env.CEYO_SUPABASE_URL) || SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || SUPABASE_PUBLISHABLE_KEY;
  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw new Error("Please sign in");
  return { db, userId: data.user.id, appMetadata: (data.user.app_metadata ?? {}) as Record<string, unknown> };
}
