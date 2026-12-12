/**
 * Morning record — pure core (no IO).
 *
 * A bot can send ONE short voice note each local morning, only after the
 * user explicitly enables it in the bot profile (Scheduled tab). Settings
 * live in bots.look.morningRecord (same place as voiceSettings and the
 * connector allowlist, so no schema change is needed to turn it on); the
 * delivery log table in docs/sql/20261212-morning-record.sql is an audit
 * extra and every write to it is fail-soft.
 *
 * Idempotency: the chat message id is deterministic from
 * user + bot + LOCAL date (in the setting's time zone), so scheduler
 * retries, restarts and double ticks can never produce two records for
 * the same local day. Changing the time zone re-derives the local date
 * from the new zone — flying west repeats a date (already sent, no
 * duplicate), flying east skips one (next date sends normally).
 *
 * Content is composed deterministically from real collected items only.
 * A source that is not connected / not permitted contributes nothing and
 * is reported as a note; nothing is ever invented. An empty day is a
 * short honest record.
 */

export type MorningSourceKey = "calendar" | "tasks" | "email" | "news" | "weather";
export type MorningSources = Record<MorningSourceKey, boolean>;
export const MORNING_SOURCE_KEYS: MorningSourceKey[] = ["calendar", "tasks", "email", "news", "weather"];

export interface MorningSettings {
  enabled: boolean;
  /** "HH:MM" 24h local wall time. */
  localTime: string;
  timeZone: string;
  sources: MorningSources;
  /** City for the weather source (open-meteo, keyless). Empty = weather unavailable. */
  city: string;
  /** Optional news topic; empty = general top stories for the language. */
  newsQuery: string;
  /** UI language captured when the user saved ("ar" | "en" | other base code). */
  language: string;
  updatedAt?: string;
}

export interface MorningLastDelivery {
  /** Local date the attempt belongs to. */
  date: string;
  status: "ready" | "text_only" | "failed" | "skipped";
  at: string;
  attempts: number;
  error?: string;
  /** Source notes (not connected / permission ask|deny / fetch failed). */
  notes?: string[];
  ttsChars?: number;
  durationSeconds?: number;
  test?: boolean;
}

export const DEFAULT_MORNING_SOURCES: MorningSources = {
  calendar: true, tasks: true, email: true, news: false, weather: false,
};

/** How long after the chosen time a late scheduler tick may still send.
 *  Past this the record is skipped for the day — a "morning" note at
 *  midnight helps nobody. */
export const MORNING_WINDOW_MINUTES = 8 * 60;
/** Pre-delivery failures retry on later ticks, capped per local day. */
export const MORNING_MAX_ATTEMPTS = 3;
/** Voice generation attempts per day (text is delivered regardless). */
export const MORNING_MAX_VOICE_ATTEMPTS = 2;

const clip = (s: unknown, n: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

export function isValidTimeZone(tz: string): boolean {
  if (!tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function parseLocalTime(raw: unknown): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(raw ?? "").trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** Normalize untrusted settings input (UI payload or stored look value).
 *  Returns null when there is nothing usable — callers treat that as
 *  "never enabled", which must never send. */
export function normalizeMorningSettings(raw: unknown): MorningSettings | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const localTime = parseLocalTime(r.localTime) ?? "08:00";
  const timeZone = typeof r.timeZone === "string" && isValidTimeZone(r.timeZone) ? r.timeZone : "UTC";
  const src = (r.sources ?? {}) as Record<string, unknown>;
  const sources = { ...DEFAULT_MORNING_SOURCES };
  for (const key of MORNING_SOURCE_KEYS) {
    if (typeof src[key] === "boolean") sources[key] = src[key] as boolean;
  }
  return {
    enabled: r.enabled === true,
    localTime,
    timeZone,
    sources,
    city: clip(r.city, 80),
    newsQuery: clip(r.newsQuery, 80),
    language: clip(r.language, 12).toLowerCase().split("-")[0] || "en",
    ...(typeof r.updatedAt === "string" ? { updatedAt: r.updatedAt } : {}),
  };
}

/** Settings stored on a bot row's look, or null when never configured. */
export function morningSettingsFromLook(look: unknown): MorningSettings | null {
  if (!look || typeof look !== "object") return null;
  return normalizeMorningSettings((look as Record<string, unknown>).morningRecord);
}

export function morningLastDeliveryFromLook(look: unknown): MorningLastDelivery | null {
  if (!look || typeof look !== "object") return null;
  const mr = (look as Record<string, unknown>).morningRecord as Record<string, unknown> | undefined;
  const last = mr?.lastDelivery as Record<string, unknown> | undefined;
  if (!last || typeof last.date !== "string" || typeof last.at !== "string") return null;
  const status = ["ready", "text_only", "failed", "skipped"].includes(String(last.status))
    ? (last.status as MorningLastDelivery["status"]) : "failed";
  return {
    date: last.date,
    status,
    at: last.at,
    attempts: Math.max(0, Number(last.attempts) || 0),
    ...(typeof last.error === "string" && last.error ? { error: clip(last.error, 200) } : {}),
    ...(Array.isArray(last.notes) ? { notes: last.notes.filter((n) => typeof n === "string").slice(0, 8) as string[] } : {}),
    ...(Number.isFinite(Number(last.ttsChars)) ? { ttsChars: Number(last.ttsChars) } : {}),
    ...(Number.isFinite(Number(last.durationSeconds)) ? { durationSeconds: Number(last.durationSeconds) } : {}),
    ...(last.test === true ? { test: true } : {}),
  };
}

/** Local wall-clock parts for an instant in a zone: date + minutes since midnight. */
export function localParts(now: Date, timeZone: string): { date: string; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  const hour = Number(get("hour")) % 24;
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: hour * 60 + Number(get("minute")),
  };
}

export type MorningDue =
  | { due: true; localDate: string }
  | { due: false; localDate: string; reason: "disabled" | "before_time" | "window_passed" | "attempts_exhausted" };

/** Is a record due right now? Pure; the caller additionally checks the
 *  deterministic message row so an already-delivered day never repeats. */
export function morningDue(
  settings: MorningSettings | null,
  now: Date,
  lastDelivery?: MorningLastDelivery | null,
): MorningDue {
  if (!settings) return { due: false, localDate: "", reason: "disabled" };
  const { date, minutes } = localParts(now, settings.timeZone);
  if (!settings.enabled) return { due: false, localDate: date, reason: "disabled" };
  const [h, m] = settings.localTime.split(":").map(Number);
  const target = h * 60 + m;
  if (minutes < target) return { due: false, localDate: date, reason: "before_time" };
  if (minutes >= target + MORNING_WINDOW_MINUTES) return { due: false, localDate: date, reason: "window_passed" };
  if (
    lastDelivery && lastDelivery.date === date && !lastDelivery.test &&
    lastDelivery.status === "failed" && lastDelivery.attempts >= MORNING_MAX_ATTEMPTS
  ) {
    return { due: false, localDate: date, reason: "attempts_exhausted" };
  }
  return { due: true, localDate: date };
}

/** One record per user+bot+local day. A user-requested test send gets its
 *  own once-per-day key so it never collides with (or blocks) the real one. */
export function morningIdempotencyKey(userId: string, botId: string, localDate: string, test = false): string {
  return `morning:${userId}:${botId}:${localDate}${test ? ":test" : ""}`;
}

/* ---------------- composition (real items only) ---------------- */

export interface MorningItem { title: string; detail?: string }
export interface MorningWeather {
  place: string;
  tempNow: number;
  tempMax: number;
  tempMin: number;
  rainChance?: number;
  condition: string;
}
export interface MorningContent {
  calendar: MorningItem[] | null;
  tasks: MorningItem[] | null;
  email: MorningItem[] | null;
  news: MorningItem[] | null;
  weather: MorningWeather | null;
}
export interface MorningComposed {
  spoken: string;
  summary: string;
  usedSources: MorningSourceKey[];
  empty: boolean;
}

const cleanItems = (items: MorningItem[] | null, cap: number): MorningItem[] =>
  (items ?? [])
    .map((i) => ({ title: clip(i.title, 140), detail: clip(i.detail, 80) }))
    .filter((i) => i.title)
    .slice(0, cap);

/**
 * Friend-style record in the user's language (Egyptian Arabic or English;
 * other languages get English text with their own native voice — never a
 * claim of fluency we do not have). Plain sentences, no theatrics, no
 * markdown in the spoken text. The summary under the player is short
 * plain lines.
 */
export function composeMorning(content: MorningContent, language: string): MorningComposed {
  const ar = language === "ar";
  const calendar = cleanItems(content.calendar, 5);
  const tasks = cleanItems(content.tasks, 5);
  const email = cleanItems(content.email, 3);
  const news = cleanItems(content.news, 3);
  const weather = content.weather;
  const usedSources: MorningSourceKey[] = [];
  if (content.calendar !== null) usedSources.push("calendar");
  if (content.tasks !== null) usedSources.push("tasks");
  if (content.email !== null) usedSources.push("email");
  if (content.news !== null) usedSources.push("news");
  if (weather) usedSources.push("weather");

  const spokenParts: string[] = [];
  const summaryLines: string[] = [];
  const itemLine = (i: MorningItem) => (i.detail ? `${i.title} (${i.detail})` : i.title);
  const joinSpoken = (items: MorningItem[]) => items.map(itemLine).join(ar ? "، و" : ", and ");

  if (weather) {
    spokenParts.push(ar
      ? `الجو في ${weather.place} ${weather.condition}، دلوقتي ${Math.round(weather.tempNow)} درجة، والنهارده من ${Math.round(weather.tempMin)} لـ ${Math.round(weather.tempMax)}${weather.rainChance != null && weather.rainChance >= 30 ? `، واحتمال المطر ${Math.round(weather.rainChance)}٪` : ""}.`
      : `Weather in ${weather.place}: ${weather.condition}, ${Math.round(weather.tempNow)}° now, between ${Math.round(weather.tempMin)}° and ${Math.round(weather.tempMax)}° today${weather.rainChance != null && weather.rainChance >= 30 ? `, with a ${Math.round(weather.rainChance)}% chance of rain` : ""}.`);
    summaryLines.push(ar
      ? `الجو: ${weather.place} ${Math.round(weather.tempNow)}° (${Math.round(weather.tempMin)}–${Math.round(weather.tempMax)}°) ${weather.condition}`
      : `Weather: ${weather.place} ${Math.round(weather.tempNow)}° (${Math.round(weather.tempMin)}–${Math.round(weather.tempMax)}°) ${weather.condition}`);
  }
  if (calendar.length) {
    spokenParts.push(ar
      ? `عندك النهارده ${calendar.length === 1 ? "معاد واحد" : `${calendar.length} مواعيد`}: ${joinSpoken(calendar)}.`
      : `You have ${calendar.length === 1 ? "one thing" : `${calendar.length} things`} on today: ${joinSpoken(calendar)}.`);
    summaryLines.push(...calendar.map((i) => `• ${itemLine(i)}`));
  }
  if (tasks.length) {
    spokenParts.push(ar
      ? `وبالنسبة للشغل: ${joinSpoken(tasks)}.`
      : `On the work side: ${joinSpoken(tasks)}.`);
    summaryLines.push(...tasks.map((i) => `• ${itemLine(i)}`));
  }
  if (email.length) {
    spokenParts.push(ar
      ? `ووصلك بريد مهم: ${joinSpoken(email)}.`
      : `Important email came in: ${joinSpoken(email)}.`);
    summaryLines.push(...email.map((i) => `• ${itemLine(i)}`));
  }
  if (news.length) {
    spokenParts.push(ar
      ? `ومن الأخبار: ${joinSpoken(news)}.`
      : `In the news: ${joinSpoken(news)}.`);
    summaryLines.push(...news.map((i) => `• ${i.title}`));
  }

  const empty = spokenParts.length === 0;
  const greeting = ar ? "صباح الخير." : "Good morning.";
  const spoken = empty
    ? (ar
      ? "صباح الخير. النهارده هادي، مفيش مواعيد ولا حاجة مستنياك على حد اللي شايفه. لو احتجت أي حاجة أنا هنا."
      : "Good morning. Today looks quiet — no appointments and nothing waiting on you, as far as I can see. I'm here if you need anything.")
    : `${greeting} ${spokenParts.join(" ")}${ar ? " لو عايز تفاصيل أي حاجة قولي." : " Tell me if you want details on any of it."}`;
  const summary = empty
    ? (ar ? "صباح الخير — النهارده هادي، مفيش مواعيد ولا حاجة مستنياك." : "Good morning — today looks quiet, nothing scheduled or waiting.")
    : `${greeting}\n${summaryLines.join("\n")}`;
  return { spoken: clip(spoken, 1800), summary: summary.slice(0, 1800), usedSources, empty };
}

/** Source note lines shown under the summary / in the Scheduled tab.
 *  Honest, short, never spoken (no daily nagging in the record itself). */
export function morningNoteText(note: string, language: string): string {
  const ar = language === "ar";
  const [source, reason] = note.split(":");
  const names: Record<string, [string, string]> = {
    calendar: ["Calendar", "المواعيد"], tasks: ["Work", "الشغل"], email: ["Email", "البريد"],
    news: ["News", "الأخبار"], weather: ["Weather", "الطقس"],
  };
  const name = names[source]?.[ar ? 1 : 0] ?? source;
  switch (reason) {
    case "not_connected": return ar ? `${name}: مش متصل، فمش داخل في الريكورد.` : `${name}: not connected, so it is not included.`;
    case "permission_ask": return ar ? `${name}: صلاحيته على «اسألني»، فمش بيتقري لوحده الصبح.` : `${name}: permission is set to Ask, so it is not read unattended.`;
    case "permission_deny": return ar ? `${name}: صلاحيته مقفولة من الإعدادات.` : `${name}: permission is denied in settings.`;
    case "bot_not_allowed": return ar ? `${name}: البوت ده مش مسموح له يستخدمه.` : `${name}: this bot is not allowed to use it.`;
    case "no_city": return ar ? `${name}: اكتب مدينتك في إعداد الريكورد عشان يدخل.` : `${name}: add your city in the record settings to include it.`;
    default: return ar ? `${name}: معرفناش نجيبه النهارده.` : `${name}: could not be fetched today.`;
  }
}

/** What the chat needs to render a delivered morning record. Stored in
 *  messages.metadata.morningRecord by the server; parsed defensively. */
export interface MorningMessageMeta {
  status: "sending" | "ready" | "text_only";
  date: string;
  spokenText: string;
  language: string;
  audioPath?: string;
  test?: boolean;
}

export function morningMetaFromMetadata(metadata: unknown): MorningMessageMeta | null {
  if (!metadata || typeof metadata !== "object") return null;
  const mr = (metadata as Record<string, unknown>).morningRecord;
  if (!mr || typeof mr !== "object") return null;
  const r = mr as Record<string, unknown>;
  const status = r.status === "ready" || r.status === "text_only" || r.status === "sending"
    ? r.status : null;
  if (!status || typeof r.spokenText !== "string" || !r.spokenText) return null;
  return {
    status,
    date: typeof r.date === "string" ? r.date : "",
    spokenText: r.spokenText.slice(0, 2000),
    language: typeof r.language === "string" ? r.language : "en",
    ...(typeof r.audioPath === "string" && r.audioPath ? { audioPath: r.audioPath } : {}),
    ...(r.test === true ? { test: true } : {}),
  };
}
