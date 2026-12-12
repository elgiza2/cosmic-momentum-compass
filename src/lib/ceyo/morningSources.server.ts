/**
 * Morning record — real source collectors.
 *
 * Every collector returns only data it actually read:
 * - tasks: the owner's agent_jobs (this bot's, plus unassigned) and the
 *   routines scheduled for today, from our own tables.
 * - calendar/email: a connected Composio account only, and only when the
 *   user's read AND background permissions for that app are Allow and
 *   this bot may use the app. Ask/Deny/not-connected produce a note, not
 *   data and not an approval card. Read-only actions only.
 * - weather: open-meteo (keyless, same as the weather tool) for the city
 *   the user typed in the record settings.
 * - news: Google News RSS (same as the news_feed tool), opt-in.
 * Parsing of connector payloads is defensive: unknown shapes yield no
 * items rather than invented ones.
 */
import type { MorningItem, MorningSettings, MorningWeather } from "./morningRecord";
import type { MorningBotRow } from "./morningRecord.server";

type Db = {
  from: (table: string) => any;
  auth: { admin: { getUserById: (id: string) => Promise<{ data: { user: { app_metadata?: Record<string, unknown> } | null } }> } };
};

const clip = (s: unknown, n = 120) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

function timeInZone(iso: string, timeZone: string, ar: boolean): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  try {
    return new Intl.DateTimeFormat(ar ? "ar-EG" : "en-US", {
      timeZone, hour: "numeric", minute: "2-digit",
    }).format(new Date(t));
  } catch {
    return "";
  }
}

/* ---------------- internal work ---------------- */

export async function collectTasks(
  db: Db, bot: MorningBotRow, settings: MorningSettings, localDate: string,
): Promise<MorningItem[]> {
  const ar = settings.language === "ar";
  const items: MorningItem[] = [];
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { data: jobs } = await db.from("agent_jobs")
    .select("id,goal,status,bot_id,updated_at")
    .eq("user_id", bot.owner_id)
    .or(`bot_id.eq.${bot.id},bot_id.is.null`)
    .gte("updated_at", since)
    .order("updated_at", { ascending: false })
    .limit(30);
  const label: Record<string, [string, string]> = {
    running: ["in progress", "شغالة"], queued: ["queued", "في الانتظار"],
    waiting_user: ["waiting for you", "مستنية ردك"], tracked: ["in progress", "بتتقدم"],
    tracked_waiting: ["waiting for you", "مستنية ردك"],
    completed: ["finished", "خلصت"], failed: ["failed, needs a look", "وقفت ومحتاجة نظرة"],
  };
  const rank: Record<string, number> = {
    waiting_user: 0, tracked_waiting: 0, running: 1, tracked: 1, queued: 2, failed: 3, completed: 4,
  };
  const relevant = ((jobs ?? []) as Record<string, unknown>[])
    .filter((j) => String(j.status) in label)
    .sort((a, b) => (rank[String(a.status)] ?? 9) - (rank[String(b.status)] ?? 9));
  for (const job of relevant.slice(0, 4)) {
    const goal = clip(job.goal, 90);
    if (!goal) continue;
    items.push({ title: goal, detail: label[String(job.status)][ar ? 1 : 0] });
  }
  // Routines that will run today (local date in the record's zone).
  const { data: routines } = await db.from("agent_routines")
    .select("id,title,active,next_run_at,conversation_id")
    .eq("user_id", bot.owner_id).eq("active", true)
    .order("next_run_at", { ascending: true }).limit(50);
  const { localParts } = await import("./morningRecord");
  for (const routine of (routines ?? []) as Record<string, unknown>[]) {
    if (items.length >= 5) break;
    const next = String(routine.next_run_at || "");
    if (!next || Number.isNaN(Date.parse(next))) continue;
    if (localParts(new Date(next), settings.timeZone).date !== localDate) continue;
    const title = clip(routine.title, 90);
    if (!title) continue;
    items.push({
      title,
      detail: `${ar ? "روتين" : "routine"} ${timeInZone(next, settings.timeZone, ar)}`.trim(),
    });
  }
  return items.slice(0, 5);
}

/* ---------------- connected calendar / email ---------------- */

const CALENDAR_APPS = ["googlecalendar", "outlook", "microsoftoutlook", "applecalendar"];
const EMAIL_APPS = ["gmail", "outlook", "microsoftoutlook", "yahoo", "icloudmail"];

/** Defensive item extraction from an unknown connector payload. */
export function itemsFromPayload(payload: unknown, kind: "calendar" | "email", cap = 5): MorningItem[] {
  const out: MorningItem[] = [];
  const seen = new Set<string>();
  const visit = (node: unknown, depth: number) => {
    if (out.length >= cap || depth > 6 || node == null) return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child, depth + 1);
      return;
    }
    if (typeof node !== "object") return;
    const r = node as Record<string, unknown>;
    const title = kind === "calendar"
      ? clip(r.summary ?? r.title ?? r.subject ?? r.name)
      : clip(r.subject ?? r.title ?? r.snippet);
    const startRaw = r.start as Record<string, unknown> | string | undefined;
    const start = typeof startRaw === "string" ? startRaw
      : clip((startRaw as Record<string, unknown> | undefined)?.dateTime ?? (startRaw as Record<string, unknown> | undefined)?.date ?? r.start_time ?? r.date, 40);
    const from = clip(
      (r.from as Record<string, unknown> | undefined)?.email ??
      (r.sender as Record<string, unknown> | undefined)?.email ?? r.from ?? r.sender, 60,
    );
    if (title && (kind === "email" ? true : Boolean(start || r.start || r.end))) {
      const key = title.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ title, detail: kind === "calendar" ? start : from });
      }
    }
    for (const value of Object.values(r)) visit(value, depth + 1);
  };
  visit(payload, 0);
  return out;
}

export interface ConnectedResult {
  calendar: MorningItem[] | null;
  email: MorningItem[] | null;
  notes: string[];
  /** Which sources have a usable connected account (for the settings UI). */
  availability: { calendar: boolean; email: boolean };
}

/** Availability only (settings UI): a connected ACTIVE account exists.
 *  Permission state is enforced again at delivery time. */
export async function morningSourceAvailability(userId: string): Promise<{ calendar: boolean; email: boolean }> {
  try {
    const { accounts } = await import("./composio.server");
    const list = await Promise.race([
      accounts(userId),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 4000)),
    ]);
    const active = list.filter((a) => a.status === "ACTIVE").map((a) => a.app.toLowerCase());
    return {
      calendar: CALENDAR_APPS.some((app) => active.includes(app)),
      email: EMAIL_APPS.some((app) => active.includes(app)),
    };
  } catch {
    return { calendar: false, email: false };
  }
}

export async function collectConnected(
  db: Db, bot: MorningBotRow, settings: MorningSettings, localDate: string,
): Promise<ConnectedResult> {
  const notes: string[] = [];
  const result: ConnectedResult = {
    calendar: null, email: null, notes,
    availability: { calendar: false, email: false },
  };
  const { accounts, executeAction, findTools } = await import("./composio.server");
  const { resolvePermissions, backgroundGate, botConnectorAllowed } =
    await import("./integrationPermissions");
  const { isReadOnlyAction, GMAIL_FETCH_ACTION } = await import("./integrationPolicy");

  let connected: Awaited<ReturnType<typeof accounts>> = [];
  try {
    connected = (await accounts(bot.owner_id)).filter((a) => a.status === "ACTIVE");
  } catch {
    if (settings.sources.calendar) notes.push("calendar:failed");
    if (settings.sources.email) notes.push("email:failed");
    return result;
  }
  const { data: me } = await db.auth.admin.getUserById(bot.owner_id).catch(() => ({ data: { user: null } }));
  const meta = me?.user?.app_metadata ?? {};

  const gate = (app: string): "run" | "ask" | "deny" | "bot" => {
    if (!botConnectorAllowed(bot.look, app)) return "bot";
    const perms = resolvePermissions(
      meta.integration_permissions as never, app, meta.auto_approve_apps,
    );
    if (perms.read === "deny") return "deny";
    if (perms.read === "ask") return "ask";
    const bg = backgroundGate(perms, true);
    return bg === "run" ? "run" : bg;
  };
  const noteFor = (source: string, g: string) =>
    notes.push(`${source}:${g === "bot" ? "bot_not_allowed" : g === "deny" ? "permission_deny" : "permission_ask"}`);

  if (settings.sources.calendar) {
    const account = connected.find((a) => CALENDAR_APPS.includes(a.app.toLowerCase()));
    result.availability.calendar = Boolean(account);
    if (!account) notes.push("calendar:not_connected");
    else {
      const g = gate(account.app);
      if (g !== "run") noteFor("calendar", g);
      else {
        try {
          // Discover the app's real read-only events action instead of
          // guessing a slug; execute only a LIST/GET/FIND events tool.
          const tools = await findTools(account.app, "list events");
          const tool = tools.find((t) =>
            isReadOnlyAction(t.slug) && /EVENT/i.test(t.slug) && /(LIST|GET|FIND|SEARCH)/i.test(t.slug));
          if (!tool) notes.push("calendar:failed");
          else {
            const dayStart = `${localDate}T00:00:00`;
            const dayEnd = `${localDate}T23:59:59`;
            const args: Record<string, unknown> = {};
            const props = ((tool.input_parameters as Record<string, unknown>)?.properties ?? {}) as Record<string, unknown>;
            for (const key of Object.keys(props)) {
              if (/time_?min|start/i.test(key)) args[key] = dayStart;
              else if (/time_?max|end/i.test(key)) args[key] = dayEnd;
              else if (/max_?results|limit|count/i.test(key)) args[key] = 10;
              else if (/calendar_?id/i.test(key)) args[key] = "primary";
              else if (/time_?zone|timezone/i.test(key)) args[key] = settings.timeZone;
            }
            const raw = await executeAction(bot.owner_id, {
              account_id: account.id, tool_slug: tool.slug, arguments: args,
            });
            const ar = settings.language === "ar";
            result.calendar = itemsFromPayload((raw as Record<string, unknown>)?.data ?? raw, "calendar")
              .map((i) => ({ title: i.title, detail: i.detail ? timeInZone(i.detail, settings.timeZone, ar) || i.detail : "" }))
              .filter((i) => i.title);
          }
        } catch {
          notes.push("calendar:failed");
        }
      }
    }
  }

  if (settings.sources.email) {
    const account = connected.find((a) => EMAIL_APPS.includes(a.app.toLowerCase()));
    result.availability.email = Boolean(account);
    if (!account) notes.push("email:not_connected");
    else {
      const g = gate(account.app);
      if (g !== "run") noteFor("email", g);
      else {
        try {
          let slug = account.app.toLowerCase() === "gmail" ? GMAIL_FETCH_ACTION : "";
          let args: Record<string, unknown> = { max_results: 10, query: "in:inbox is:unread newer_than:1d" };
          if (!slug) {
            const tools = await findTools(account.app, "list messages");
            const tool = tools.find((t) =>
              isReadOnlyAction(t.slug) && /(MESSAGE|EMAIL|MAIL)/i.test(t.slug) && /(LIST|GET|FETCH|SEARCH)/i.test(t.slug));
            if (!tool) throw new Error("no read action");
            slug = tool.slug;
            args = {};
            const props = ((tool.input_parameters as Record<string, unknown>)?.properties ?? {}) as Record<string, unknown>;
            for (const key of Object.keys(props)) {
              if (/max|limit|count|top/i.test(key)) args[key] = 10;
              else if (/query|search|filter/i.test(key)) args[key] = "is:unread";
            }
          }
          const raw = await executeAction(bot.owner_id, {
            account_id: account.id, tool_slug: slug, arguments: args,
          });
          result.email = itemsFromPayload((raw as Record<string, unknown>)?.data ?? raw, "email", 3);
        } catch {
          notes.push("email:failed");
        }
      }
    }
  }
  return result;
}

/* ---------------- weather / news (keyless, opt-in) ---------------- */

const WEATHER_CONDITIONS: Record<number, [string, string]> = {
  0: ["clear", "صافي"], 1: ["mostly clear", "صافي غالبًا"], 2: ["partly cloudy", "غيوم خفيفة"],
  3: ["cloudy", "غائم"], 45: ["foggy", "ضباب"], 48: ["foggy", "ضباب"],
  51: ["light drizzle", "رذاذ خفيف"], 53: ["drizzle", "رذاذ"], 55: ["drizzle", "رذاذ"],
  61: ["light rain", "مطر خفيف"], 63: ["rain", "مطر"], 65: ["heavy rain", "مطر غزير"],
  71: ["light snow", "تلج خفيف"], 73: ["snow", "تلج"], 75: ["heavy snow", "تلج كتير"],
  80: ["showers", "زخات مطر"], 81: ["showers", "زخات مطر"], 82: ["heavy showers", "زخات غزيرة"],
  95: ["thunderstorms", "عواصف رعدية"], 96: ["thunderstorms", "عواصف رعدية"], 99: ["thunderstorms", "عواصف رعدية"],
};

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function collectWeather(settings: MorningSettings): Promise<MorningWeather | null> {
  const ar = settings.language === "ar";
  const geo = await getJson(
    `https://geocoding-api.open-meteo.com/v1/search?count=1&language=${ar ? "ar" : "en"}&name=${encodeURIComponent(settings.city)}`,
  );
  const place = geo?.results?.[0];
  if (!place) return null;
  const w = await getJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
    `&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
    `&forecast_days=1&timezone=${encodeURIComponent(settings.timeZone)}`,
  );
  const tempNow = Number(w?.current?.temperature_2m);
  const tempMax = Number(w?.daily?.temperature_2m_max?.[0]);
  const tempMin = Number(w?.daily?.temperature_2m_min?.[0]);
  if (![tempNow, tempMax, tempMin].every(Number.isFinite)) return null;
  const code = Number(w?.current?.weather_code);
  const rain = Number(w?.daily?.precipitation_probability_max?.[0]);
  return {
    place: clip(place.name, 60) || settings.city,
    tempNow, tempMax, tempMin,
    ...(Number.isFinite(rain) ? { rainChance: rain } : {}),
    condition: (WEATHER_CONDITIONS[code] ?? ["", ""])[ar ? 1 : 0] || (ar ? "الجو متغير" : "changeable"),
  };
}

export function parseNewsRss(xml: string, cap = 3): MorningItem[] {
  const items: MorningItem[] = [];
  const seen = new Set<string>();
  for (const match of xml.matchAll(/<item>[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/g)) {
    if (items.length >= cap) break;
    let title = match[1]
      .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">");
    // Google News appends " - Source"; the headline alone reads better aloud.
    title = clip(title.replace(/\s+-\s+[^-]{2,60}$/, ""), 140);
    if (!title || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    items.push({ title });
  }
  return items;
}

export async function collectNews(settings: MorningSettings): Promise<MorningItem[]> {
  const ar = settings.language === "ar";
  const locale = ar ? "hl=ar-EG&gl=EG&ceid=EG:ar" : "hl=en-US&gl=US&ceid=US:en";
  const url = settings.newsQuery
    ? `https://news.google.com/rss/search?q=${encodeURIComponent(settings.newsQuery)}&${locale}`
    : `https://news.google.com/rss?${locale}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseNewsRss(await res.text());
}
