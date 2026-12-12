/**
 * Morning record settings card (bot profile → Scheduled).
 *
 * Explicit opt-in only: nothing is saved (and nothing ever sends) until
 * the user turns it on and taps Save. Time + time zone are editable,
 * sources are individually chosen, calendar/email are only selectable
 * when a connected account actually exists, and turning it off + Save
 * stops the next morning. Last delivery/failure is shown from real
 * server state.
 */
import { useMemo, useState } from "react";
import { MoonStar, Play, Save } from "lucide-react";
import { toast } from "sonner";
import {
  DEFAULT_MORNING_SOURCES, MORNING_SOURCE_KEYS,
  type MorningSettings, type MorningSourceKey,
} from "@/lib/ceyo/morningRecord";
import type { MorningRecordState } from "./botProfileData";
import { formatWhen } from "./botProfileData";

const SOURCE_LABELS: Record<MorningSourceKey, [string, string]> = {
  calendar: ["Today's appointments", "مواعيد النهارده"],
  tasks: ["Work and tasks", "الشغل والمهام"],
  email: ["Important email", "البريد المهم"],
  news: ["News", "الأخبار"],
  weather: ["Weather", "الطقس"],
};

const COMMON_ZONES = [
  "Africa/Cairo", "Asia/Riyadh", "Asia/Dubai", "Asia/Kuwait", "Asia/Qatar",
  "Asia/Baghdad", "Asia/Amman", "Asia/Beirut", "Asia/Jerusalem", "Europe/London",
  "Europe/Paris", "Europe/Berlin", "America/New_York", "America/Chicago",
  "America/Denver", "America/Los_Angeles", "Asia/Karachi", "Asia/Dhaka",
  "Asia/Kolkata", "Asia/Singapore", "Australia/Sydney", "UTC",
];

export function MorningRecordCard({ ar, state, onSave, onTest }: {
  ar: boolean;
  state: MorningRecordState;
  onSave: (settings: MorningSettings) => Promise<boolean>;
  onTest: () => Promise<string>;
}) {
  const L = (en: string, a: string) => (ar ? a : en);
  const deviceZone = useMemo(() => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
  }, []);
  const initial: MorningSettings = state.settings ?? {
    enabled: false, localTime: "08:00", timeZone: deviceZone,
    sources: { ...DEFAULT_MORNING_SOURCES }, city: "", newsQuery: "",
    language: ar ? "ar" : "en",
  };
  const [form, setForm] = useState<MorningSettings>(initial);
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [savedOnce, setSavedOnce] = useState(Boolean(state.settings));
  const zones = useMemo(
    () => [...new Set([deviceZone, form.timeZone, ...COMMON_ZONES])],
    [deviceZone, form.timeZone],
  );
  const last = state.lastDelivery;

  const sourceAvailable = (key: MorningSourceKey) =>
    key === "calendar" ? state.availability.calendar
      : key === "email" ? state.availability.email : true;

  const save = async () => {
    setBusy("save");
    const ok = await onSave({ ...form, language: ar ? "ar" : "en" }).catch(() => false);
    setBusy(null);
    if (ok) {
      setSavedOnce(true);
      toast.success(form.enabled
        ? L(`Morning record on — every day at ${form.localTime}`, `الريكورد الصباحي شغال — كل يوم الساعة ${form.localTime}`)
        : L("Morning record off", "الريكورد الصباحي وقف"));
    } else {
      toast.error(L("Could not save", "معرفناش نحفظ"));
    }
  };

  const test = async () => {
    setBusy("test");
    // Save first so the test uses exactly what is on screen.
    const saved = await onSave({ ...form, language: ar ? "ar" : "en" }).catch(() => false);
    if (!saved) {
      setBusy(null);
      toast.error(L("Could not save", "معرفناش نحفظ"));
      return;
    }
    setSavedOnce(true);
    const status = await onTest().catch(() => "failed");
    setBusy(null);
    if (status === "sent") toast.success(L("Test record sent to the chat", "بعتنا ريكورد تجريبي في الشات"));
    else if (status === "already") toast(L("Today's test was already sent — check the chat", "تجربة النهارده اتبعتت قبل كده — بص في الشات"));
    else toast.error(L("The test could not be sent", "التجربة ما اتبعتتش"));
  };

  return (
    <section className="bp-morning" aria-label={L("Morning record", "الريكورد الصباحي")}>
      <div className="bp-morning-head">
        <span className="bp-row-icon"><MoonStar size={18} /></span>
        <span className="bp-row-main">
          <strong>{L("Morning record", "الريكورد الصباحي")}</strong>
          <small>
            {L("A short voice note from your bot each morning: your day, work and important email.",
               "رسالة صوتية قصيرة من البوت كل صبح: يومك والشغل والبريد المهم.")}
          </small>
        </span>
        <button type="button" role="switch" aria-checked={form.enabled} data-on={form.enabled}
          className="bp-switch" aria-label={L("Morning record", "الريكورد الصباحي")}
          onClick={() => setForm((f) => ({ ...f, enabled: !f.enabled }))}>
          <i aria-hidden />
        </button>
      </div>

      <div className="bp-morning-grid">
        <label>
          <span>{L("Time", "الوقت")}</span>
          <input type="time" value={form.localTime} dir="ltr"
            onChange={(e) => setForm((f) => ({ ...f, localTime: e.target.value || "08:00" }))} />
        </label>
        <label>
          <span>{L("Time zone", "التوقيت المحلي")}</span>
          <select value={form.timeZone} dir="ltr"
            onChange={(e) => setForm((f) => ({ ...f, timeZone: e.target.value }))}>
            {zones.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
          </select>
        </label>
      </div>

      <p className="bp-morning-label">{L("Include", "يشمل")}</p>
      <div className="bp-morning-sources">
        {MORNING_SOURCE_KEYS.map((key) => {
          const available = sourceAvailable(key);
          const on = form.sources[key] && available;
          return (
            <button key={key} type="button" className="bp-morning-source"
              data-on={on} disabled={!available} aria-pressed={on}
              onClick={() => setForm((f) => ({
                ...f, sources: { ...f.sources, [key]: !f.sources[key] },
              }))}>
              {SOURCE_LABELS[key][ar ? 1 : 0]}
              {!available && <small>{L("not connected", "مش متصل")}</small>}
            </button>
          );
        })}
      </div>
      {(!state.availability.calendar || !state.availability.email) && (
        <p className="bp-morning-note">
          {L("Appointments and email join once you connect that account in Settings → Connectors.",
             "المواعيد والبريد هيشتغلوا لما توصّل الحساب من الإعدادات ← الموصلات.")}
        </p>
      )}
      {form.sources.weather && (
        <label className="bp-morning-field">
          <span>{L("Your city (for weather)", "مدينتك (للطقس)")}</span>
          <input type="text" value={form.city} maxLength={80}
            placeholder={L("e.g. Cairo", "مثلًا: القاهرة")}
            onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} />
        </label>
      )}
      {form.sources.news && (
        <label className="bp-morning-field">
          <span>{L("News topic (optional)", "موضوع الأخبار (اختياري)")}</span>
          <input type="text" value={form.newsQuery} maxLength={80}
            placeholder={L("Leave empty for top stories", "سيبه فاضي لأهم الأخبار")}
            onChange={(e) => setForm((f) => ({ ...f, newsQuery: e.target.value }))} />
        </label>
      )}

      {last && (
        <p className="bp-morning-last" role="status">
          {last.status === "ready"
            ? L(`Last record sent ${formatWhen(last.at, ar)}`, `آخر ريكورد اتبعت ${formatWhen(last.at, ar)}`)
            : last.status === "text_only"
              ? L(`Last time the voice failed, so the summary was sent as text (${formatWhen(last.at, ar)})`,
                  `آخر مرة الصوت وقع، فالملخص اتبعت مكتوب (${formatWhen(last.at, ar)})`)
              : L(`Last attempt failed (${formatWhen(last.at, ar)}) — it will retry in the morning window`,
                  `آخر محاولة فشلت (${formatWhen(last.at, ar)}) — هيحاول تاني في وقت الصبح`)}
          {last.notes?.length ? ` · ${last.notes.length} ${L("source note(s)", "ملحوظة مصدر")}` : ""}
        </p>
      )}

      <div className="bp-actions">
        <button type="button" className="bp-btn" data-variant="pink"
          disabled={busy !== null} onClick={() => void save()}>
          <Save size={16} />{L("Save", "احفظ")}
        </button>
        <button type="button" className="bp-btn" disabled={busy !== null}
          onClick={() => void test()}>
          <Play size={16} />{L("Send a test now", "ابعت تجربة دلوقتي")}
        </button>
      </div>
      {!savedOnce && !form.enabled && (
        <p className="bp-morning-note">
          {L("Off until you turn it on and save — nothing is sent before that.",
             "مقفول لحد ما تشغّله وتحفظ — مفيش حاجة بتتبعت قبل كده.")}
        </p>
      )}
    </section>
  );
}
