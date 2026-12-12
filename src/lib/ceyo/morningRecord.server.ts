/**
 * Morning record — server delivery.
 *
 * Runs from the existing signed scheduler tick (/api/public/ceyo-routines,
 * same external cron as routines/jobs — no new scheduler, no spend).
 * Only bots whose owner explicitly enabled the record in the bot profile
 * are considered; everyone else is never touched.
 *
 * Delivery order is claim-first: the chat message row (deterministic id
 * from user+bot+local date) is inserted BEFORE voice generation, so a
 * crash or a second tick can never duplicate the record. Voice failure
 * downgrades the same message to text-only with a clear note; a later
 * tick may retry the voice (bounded) and upgrade it in place.
 *
 * Sources are real and permission-checked: internal tasks/routines from
 * the owner's own tables; calendar/email only through a connected
 * Composio account whose read AND background permissions are Allow and
 * which this bot may use (Ask/Deny/not-connected = skipped with a note,
 * never invented, never an approval card at dawn); weather/news are the
 * existing keyless open-meteo / Google News RSS reads, opt-in only.
 */
import {
  composeMorning, localParts, morningDue, morningIdempotencyKey,
  morningLastDeliveryFromLook, morningNoteText, morningSettingsFromLook,
  MORNING_MAX_VOICE_ATTEMPTS,
  type MorningContent, type MorningLastDelivery, type MorningSettings, type MorningSourceKey,
} from "./morningRecord";
import { featureEnabled } from "./featureFlags.server";
import { deterministicUuid } from "@/lib/livekit/voiceTurnSign";

export interface MorningBotRow {
  id: string;
  owner_id: string;
  name: string;
  look: unknown;
}

export interface MorningMessageRow {
  id: string;
  content: string;
  metadata: Record<string, unknown> | null;
  created_at?: string;
}

export interface MorningDeps {
  now: () => Date;
  /** Latest 1:1 conversation for this bot, creating one when none exists. */
  conversationFor: (bot: MorningBotRow) => Promise<string>;
  existingMessage: (messageId: string) => Promise<MorningMessageRow | null>;
  /** Insert the claim message; false when the deterministic id already exists. */
  insertMessage: (row: {
    id: string; conversationId: string; userId: string; botId: string;
    content: string; metadata: Record<string, unknown>;
  }) => Promise<boolean>;
  updateMessage: (messageId: string, content: string, metadata: Record<string, unknown>) => Promise<void>;
  collect: (bot: MorningBotRow, settings: MorningSettings, localDate: string) =>
    Promise<{ content: MorningContent; notes: string[] }>;
  /** Generate + privately store the record audio. Throws on any failure. */
  synthesize: (bot: MorningBotRow, settings: MorningSettings, messageId: string, spoken: string) =>
    Promise<{ audioPath: string; ttsChars: number; durationSeconds: number }>;
  voiceEnabled: () => boolean;
  saveLastDelivery: (bot: MorningBotRow, last: MorningLastDelivery) => Promise<void>;
  logDelivery: (row: Record<string, unknown>) => Promise<void>;
  push: (bot: MorningBotRow, text: string) => Promise<void>;
  messageIdFor: (key: string) => string;
}

export type MorningOutcome =
  | { status: "sent"; voice: "ready" | "text_only"; localDate: string; messageId: string }
  | { status: "already"; localDate: string }
  | { status: "skipped"; reason: string; localDate: string }
  | { status: "failed"; localDate: string; error: string };

const STALE_SENDING_MS = 20 * 60_000;

function metaOf(row: MorningMessageRow | null): Record<string, unknown> {
  const mr = row?.metadata?.morningRecord;
  return mr && typeof mr === "object" ? (mr as Record<string, unknown>) : {};
}

/** Deliver (or honestly skip) one bot's record for its current local day. */
export async function deliverMorningRecord(
  deps: MorningDeps,
  bot: MorningBotRow,
  opts: { test?: boolean } = {},
): Promise<MorningOutcome> {
  const settings = morningSettingsFromLook(bot.look);
  const now = deps.now();
  const last = morningLastDeliveryFromLook(bot.look);
  // A test send is an explicit user tap: it needs saved settings but not
  // the enabled flag or the morning window. The scheduled path needs both.
  const due = opts.test
    ? (settings
      ? { due: true as const, localDate: localParts(now, settings.timeZone).date }
      : { due: false as const, localDate: "", reason: "disabled" as const })
    : morningDue(settings, now, last);
  if (!settings || !due.due) {
    return {
      status: "skipped",
      reason: due.due ? "disabled" : (due as { reason: string }).reason,
      localDate: due.localDate,
    };
  }
  const localDate = due.localDate;
  const key = morningIdempotencyKey(bot.owner_id, bot.id, localDate, opts.test === true);
  const messageId = deps.messageIdFor(key);
  const attemptsToday = last && last.date === localDate && Boolean(last.test) === Boolean(opts.test)
    ? last.attempts : 0;

  const record = async (entry: MorningLastDelivery) => {
    await deps.saveLastDelivery(bot, entry).catch(() => { /* status is best-effort */ });
    await deps.logDelivery({
      idempotency_key: key, user_id: bot.owner_id, bot_id: bot.id, local_date: localDate,
      status: entry.status, message_id: messageId, attempts: entry.attempts,
      tts_chars: entry.ttsChars ?? null, duration_seconds: entry.durationSeconds ?? null,
      error: entry.error ?? null, notes: entry.notes ?? [], test: opts.test === true,
    }).catch(() => { /* audit table is fail-soft until its SQL is applied */ });
  };

  try {
    const existing = await deps.existingMessage(messageId);
    if (existing) {
      const meta = metaOf(existing);
      const state = String(meta.status || "");
      const voiceAttempts = Number(meta.voiceAttempts) || 0;
      const staleSending = state === "sending" &&
        now.getTime() - Date.parse(String(meta.at || existing.created_at || "")) > STALE_SENDING_MS;
      const retryVoice = (state === "text_only" || staleSending) &&
        voiceAttempts < MORNING_MAX_VOICE_ATTEMPTS && deps.voiceEnabled();
      if (!retryVoice) return { status: "already", localDate };
      // Upgrade the same message in place — never a second record.
      return await finishVoice(deps, bot, settings, {
        messageId, localDate, key, test: opts.test === true,
        summary: existing.content.replace(/\n\n[^\n]*$/, (tail) =>
          meta.voiceNote === true ? "" : tail),
        spoken: String(meta.spokenText || existing.content),
        notes: Array.isArray(meta.notes) ? (meta.notes as string[]) : [],
        usedSources: Array.isArray(meta.sources) ? (meta.sources as MorningSourceKey[]) : [],
        voiceAttempts, attemptsToday, record, push: false,
      });
    }

    const { content, notes } = await deps.collect(bot, settings, localDate);
    const composed = composeMorning(content, settings.language);
    const conversationId = await deps.conversationFor(bot);
    const metadata: Record<string, unknown> = {
      morningRecord: {
        status: "sending", date: localDate, at: now.toISOString(),
        spokenText: composed.spoken, language: settings.language,
        sources: composed.usedSources, notes, voiceAttempts: 0,
        ...(opts.test ? { test: true } : {}),
      },
    };
    const inserted = await deps.insertMessage({
      id: messageId, conversationId, userId: bot.owner_id, botId: bot.id,
      content: composed.summary, metadata,
    });
    if (!inserted) return { status: "already", localDate };
    return await finishVoice(deps, bot, settings, {
      messageId, localDate, key, test: opts.test === true,
      summary: composed.summary, spoken: composed.spoken, notes,
      usedSources: composed.usedSources, voiceAttempts: 0,
      attemptsToday, record, push: true,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Morning record failed";
    await record({
      date: localDate, status: "failed", at: now.toISOString(),
      attempts: attemptsToday + 1, error: message.slice(0, 200),
      ...(opts.test ? { test: true } : {}),
    });
    return { status: "failed", localDate, error: message };
  }
}

async function finishVoice(
  deps: MorningDeps,
  bot: MorningBotRow,
  settings: MorningSettings,
  input: {
    messageId: string; localDate: string; key: string; test: boolean;
    summary: string; spoken: string; notes: string[];
    usedSources: MorningSourceKey[]; voiceAttempts: number;
    attemptsToday: number; push: boolean;
    record: (entry: MorningLastDelivery) => Promise<void>;
  },
): Promise<MorningOutcome> {
  const now = deps.now();
  const noteLines = input.notes.map((n) => morningNoteText(n, settings.language));
  let voice: "ready" | "text_only" = "text_only";
  let audioPath = "";
  let ttsChars = 0;
  let durationSeconds = 0;
  let voiceError = "";
  if (!deps.voiceEnabled()) {
    voiceError = "voice_disabled";
  } else {
    try {
      const made = await deps.synthesize(bot, settings, input.messageId, input.spoken);
      voice = "ready";
      audioPath = made.audioPath;
      ttsChars = made.ttsChars;
      durationSeconds = made.durationSeconds;
    } catch (error) {
      voiceError = (error instanceof Error ? error.message : "Voice failed").slice(0, 200);
    }
  }
  const voiceNote = voice !== "ready";
  const content = [
    input.summary,
    ...(voiceNote
      ? [settings.language === "ar"
        ? "الصوت ما اتولدش المرة دي، فبعتلك الملخص مكتوب."
        : "The voice note could not be generated this time, so here is the written summary."]
      : []),
    ...noteLines,
  ].join("\n\n");
  await deps.updateMessage(input.messageId, content, {
    morningRecord: {
      status: voice, date: input.localDate, at: now.toISOString(),
      spokenText: input.spoken, language: settings.language,
      sources: input.usedSources, notes: input.notes,
      voiceAttempts: input.voiceAttempts + 1, voiceNote,
      ...(audioPath ? { audioPath } : {}),
      ...(ttsChars ? { ttsChars } : {}),
      ...(durationSeconds ? { durationSeconds } : {}),
      ...(voiceError ? { voiceError } : {}),
      ...(input.test ? { test: true } : {}),
    },
  });
  await input.record({
    date: input.localDate, status: voice, at: now.toISOString(),
    attempts: input.attemptsToday + 1, notes: input.notes,
    ...(ttsChars ? { ttsChars } : {}),
    ...(durationSeconds ? { durationSeconds } : {}),
    ...(voiceError ? { error: voiceError } : {}),
    ...(input.test ? { test: true } : {}),
  });
  if (input.push) {
    await deps.push(bot, input.summary).catch(() => { /* push is best-effort */ });
  }
  return { status: "sent", voice, localDate: input.localDate, messageId: input.messageId };
}

/* ---------------- real wiring ---------------- */

type Db = {
  from: (table: string) => any;
  auth: { admin: { getUserById: (id: string) => Promise<{ data: { user: { app_metadata?: Record<string, unknown> } | null } }> } };
  storage: { from: (bucket: string) => any };
};

async function collectReal(
  db: Db, bot: MorningBotRow, settings: MorningSettings, localDate: string,
): Promise<{ content: MorningContent; notes: string[] }> {
  const notes: string[] = [];
  const content: MorningContent = { calendar: null, tasks: null, email: null, news: null, weather: null };
  const wanted = settings.sources;
  const { collectTasks, collectConnected, collectWeather, collectNews } =
    await import("./morningSources.server");
  const jobs: Promise<void>[] = [];
  if (wanted.tasks) {
    jobs.push(collectTasks(db, bot, settings, localDate)
      .then((items) => { content.tasks = items; })
      .catch(() => { notes.push("tasks:failed"); }));
  }
  if (wanted.calendar || wanted.email) {
    jobs.push(collectConnected(db, bot, settings, localDate).then((got) => {
      if (wanted.calendar) content.calendar = got.calendar;
      if (wanted.email) content.email = got.email;
      notes.push(...got.notes);
    }).catch(() => {
      if (wanted.calendar) notes.push("calendar:failed");
      if (wanted.email) notes.push("email:failed");
    }));
  }
  if (wanted.weather) {
    if (!settings.city) notes.push("weather:no_city");
    else jobs.push(collectWeather(settings)
      .then((w) => { content.weather = w; if (!w) notes.push("weather:failed"); })
      .catch(() => { notes.push("weather:failed"); }));
  }
  if (wanted.news) {
    jobs.push(collectNews(settings)
      .then((items) => { content.news = items; })
      .catch(() => { notes.push("news:failed"); }));
  }
  await Promise.all(jobs);
  return { content, notes };
}

export function realMorningDeps(db: Db): MorningDeps {
  return {
    now: () => new Date(),
    conversationFor: async (bot) => {
      const { data } = await db.from("conversations").select("id")
        .eq("user_id", bot.owner_id).eq("bot_id", bot.id).is("group_id", null)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (data?.id) return String(data.id);
      const created = await db.from("conversations")
        .insert({ user_id: bot.owner_id, bot_id: bot.id, title: bot.name || "Ceyo" })
        .select("id").single();
      if (created.error || !created.data) throw new Error("Conversation unavailable");
      return String(created.data.id);
    },
    existingMessage: async (messageId) => {
      const { data } = await db.from("messages").select("id,content,metadata,created_at")
        .eq("id", messageId).maybeSingle();
      return data ?? null;
    },
    insertMessage: async (row) => {
      const { error } = await db.from("messages").insert({
        id: row.id, conversation_id: row.conversationId, user_id: row.userId,
        bot_id: row.botId, role: "assistant", content: row.content, metadata: row.metadata,
      });
      if (!error) return true;
      if (/duplicate|unique|23505/i.test(`${error.code || ""} ${error.message || ""}`)) return false;
      throw new Error(error.message || "Could not save the morning record");
    },
    updateMessage: async (messageId, content, metadata) => {
      const { error } = await db.from("messages").update({ content, metadata }).eq("id", messageId);
      if (error) throw new Error(error.message || "Could not update the morning record");
    },
    collect: (bot, settings, localDate) => collectReal(db, bot, settings, localDate),
    synthesize: async (bot, settings, messageId, spoken) => {
      const { chargeUsage } = await import("./usage.server");
      // One usage debit per record, keyed by the message id: a voice retry
      // reuses the same operation key instead of charging twice.
      await chargeUsage(bot.owner_id, `morning-record:${messageId}`);
      const { requireLivekitCredentialsAsync } = await import("@/lib/livekit/credentials.server");
      const creds = await requireLivekitCredentialsAsync();
      const { resolveCallVoice } = await import("@/lib/livekit/catalogue");
      const voiceSettings = ((bot.look as Record<string, unknown>)?.voiceSettings ?? {}) as Record<string, unknown>;
      const resolved = resolveCallVoice({
        language: settings.language,
        storedVoiceId: typeof voiceSettings.voice === "string" && voiceSettings.voice !== "Not set"
          ? voiceSettings.voice
          : (typeof voiceSettings.autoVoiceId === "string" ? voiceSettings.autoVoiceId : ""),
        storedLanguage: typeof voiceSettings.language === "string" ? voiceSettings.language : "",
      });
      const { synthesizeSpeech } = await import("@/lib/livekit/speech.server");
      const { wav, durationSeconds } = await synthesizeSpeech(creds, {
        text: spoken, voiceId: resolved.voiceId, language: resolved.language,
      });
      const audioPath = `${bot.owner_id}/morning/${messageId}.wav`;
      const upload = await db.storage.from("agent-artifacts")
        .upload(audioPath, wav, { contentType: "audio/wav", upsert: true });
      if (upload.error) throw new Error("Could not store the morning record audio");
      return { audioPath, ttsChars: spoken.length, durationSeconds };
    },
    // CEYO_FLAG_VOICE kill switch: off = text-only record, never silent.
    voiceEnabled: () => featureEnabled("voice"),
    saveLastDelivery: async (bot, last) => {
      const { data } = await db.from("bots").select("look").eq("id", bot.id).eq("owner_id", bot.owner_id).maybeSingle();
      const look = (data?.look ?? bot.look ?? {}) as Record<string, unknown>;
      const mr = (look.morningRecord ?? {}) as Record<string, unknown>;
      await db.from("bots").update({ look: { ...look, morningRecord: { ...mr, lastDelivery: last } } })
        .eq("id", bot.id).eq("owner_id", bot.owner_id);
    },
    logDelivery: async (row) => {
      await db.from("morning_record_deliveries").upsert(row, { onConflict: "idempotency_key" });
    },
    push: async (bot, text) => {
      const { sendPhonePush } = await import("./phonePush.server");
      await sendPhonePush(bot.owner_id, {
        kind: "message", id: `morning:${bot.id}:${Date.now()}`,
        botName: bot.name || "Ceyo", text,
        path: "/?chat=" + encodeURIComponent("bot:" + bot.id),
      });
    },
    messageIdFor: (key) => deterministicUuid(key),
  };
}

/** Scheduler entry: every explicitly-enabled bot, once per local day. */
export async function runDueMorningRecords(now = new Date()) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as Db;
  const deps = realMorningDeps(db);
  deps.now = () => now;

  let bots: MorningBotRow[] = [];
  const filtered = await db.from("bots").select("id,owner_id,name,look")
    .eq("look->morningRecord->>enabled", "true").limit(200);
  if (!filtered.error && Array.isArray(filtered.data)) {
    bots = filtered.data as MorningBotRow[];
  } else {
    // Fail-soft: if the JSON filter is unavailable, scan a bounded page and
    // parse settings locally — disabled/unconfigured bots are skipped.
    const scanned = await db.from("bots").select("id,owner_id,name,look").limit(500);
    bots = ((scanned.data ?? []) as MorningBotRow[])
      .filter((b) => morningSettingsFromLook(b.look)?.enabled);
  }
  const results: { botId: string; status: string }[] = [];
  for (const bot of bots.slice(0, 100)) {
    const outcome = await deliverMorningRecord(deps, bot).catch(
      (e): MorningOutcome => ({ status: "failed", localDate: "", error: String(e) }),
    );
    results.push({ botId: bot.id, status: outcome.status });
  }
  return results;
}

/** Explicit "send a test now" from the bot profile (owner-verified caller). */
export async function sendMorningTest(bot: MorningBotRow): Promise<MorningOutcome> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as Db;
  return deliverMorningRecord(realMorningDeps(db), bot, { test: true });
}
