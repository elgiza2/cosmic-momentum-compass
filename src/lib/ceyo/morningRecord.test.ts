import { describe, expect, it } from "vitest";
import {
  composeMorning, localParts, morningDue, morningIdempotencyKey,
  morningMetaFromMetadata, normalizeMorningSettings,
  type MorningContent, type MorningSettings,
} from "./morningRecord";
import { itemsFromPayload, parseNewsRss } from "./morningSources.server";

const settings = (over: Partial<MorningSettings> = {}): MorningSettings => ({
  enabled: true, localTime: "08:00", timeZone: "Africa/Cairo",
  sources: { calendar: true, tasks: true, email: true, news: false, weather: false },
  city: "", newsQuery: "", language: "ar", ...over,
});

describe("morning settings + due window", () => {
  it("never enabled = never due", () => {
    expect(morningDue(null, new Date("2026-12-12T06:00:00Z")).due).toBe(false);
    expect(morningDue(settings({ enabled: false }), new Date("2026-12-12T06:00:00Z")))
      .toMatchObject({ due: false, reason: "disabled" });
  });

  it("due at/after the local time inside the window, not before, not at midnight", () => {
    // Cairo is UTC+2 in December: 08:00 local = 06:00Z.
    expect(morningDue(settings(), new Date("2026-12-12T05:59:00Z")))
      .toMatchObject({ due: false, reason: "before_time", localDate: "2026-12-12" });
    expect(morningDue(settings(), new Date("2026-12-12T06:00:00Z")))
      .toEqual({ due: true, localDate: "2026-12-12" });
    expect(morningDue(settings(), new Date("2026-12-12T10:30:00Z")).due).toBe(true); // late tick still sends
    expect(morningDue(settings(), new Date("2026-12-12T14:01:00Z")))
      .toMatchObject({ due: false, reason: "window_passed" }); // 16:01 local
  });

  it("time-zone change re-derives the local date (west repeats, east skips)", () => {
    const instant = new Date("2026-12-12T06:30:00Z");
    expect(localParts(instant, "Africa/Cairo").date).toBe("2026-12-12");
    expect(localParts(instant, "America/New_York").date).toBe("2026-12-12");
    expect(localParts(instant, "Pacific/Auckland").date).toBe("2026-12-12");
    expect(localParts(new Date("2026-12-12T20:00:00Z"), "Pacific/Auckland").date).toBe("2026-12-13");
    // Same local date => same idempotency key => no second record.
    expect(morningIdempotencyKey("u", "b", "2026-12-12"))
      .toBe(morningIdempotencyKey("u", "b", "2026-12-12"));
    expect(morningIdempotencyKey("u", "b", "2026-12-12", true))
      .not.toBe(morningIdempotencyKey("u", "b", "2026-12-12"));
  });

  it("changing the time earlier sends today; later waits", () => {
    const now = new Date("2026-12-12T07:00:00Z"); // 09:00 Cairo
    expect(morningDue(settings({ localTime: "07:30" }), now).due).toBe(true);
    expect(morningDue(settings({ localTime: "10:00" }), now))
      .toMatchObject({ due: false, reason: "before_time" });
  });

  it("normalize rejects junk and keeps explicit opt-in only", () => {
    expect(normalizeMorningSettings(null)).toBeNull();
    expect(normalizeMorningSettings("yes")).toBeNull();
    const s = normalizeMorningSettings({ enabled: "true", localTime: "25:99", timeZone: "Mars/Olympus" });
    expect(s?.enabled).toBe(false); // only a real boolean true enables
    expect(s?.localTime).toBe("08:00");
    expect(s?.timeZone).toBe("UTC");
  });
});

describe("morning composition (real items only)", () => {
  const full: MorningContent = {
    calendar: [{ title: "اجتماع الفريق", detail: "10:00 ص" }],
    tasks: [{ title: "تقرير المبيعات", detail: "شغالة" }],
    email: [{ title: "فاتورة الاستضافة", detail: "billing@example.com" }],
    news: null,
    weather: { place: "القاهرة", tempNow: 18, tempMax: 24, tempMin: 13, rainChance: 10, condition: "صافي" },
  };

  it("known data produces a correct friend-style record + short summary", () => {
    const out = composeMorning(full, "ar");
    expect(out.empty).toBe(false);
    expect(out.spoken).toContain("صباح الخير");
    expect(out.spoken).toContain("اجتماع الفريق");
    expect(out.spoken).toContain("تقرير المبيعات");
    expect(out.spoken).toContain("فاتورة الاستضافة");
    expect(out.spoken).not.toMatch(/[#*`[\]]/); // plain spoken text, no markdown
    expect(out.summary).toContain("• اجتماع الفريق (10:00 ص)");
    expect(out.usedSources).toEqual(["calendar", "tasks", "email", "weather"]);
  });

  it("empty day is a short honest record, nothing invented", () => {
    const out = composeMorning(
      { calendar: [], tasks: [], email: null, news: null, weather: null }, "ar",
    );
    expect(out.empty).toBe(true);
    expect(out.spoken).toContain("مفيش مواعيد");
    expect(out.spoken.length).toBeLessThan(220);
  });

  it("a disconnected source (null) contributes nothing", () => {
    const out = composeMorning(
      { calendar: null, tasks: [{ title: "مهمة واحدة" }], email: null, news: null, weather: null }, "ar",
    );
    expect(out.usedSources).toEqual(["tasks"]);
    expect(out.spoken).not.toContain("بريد");
    expect(out.spoken).not.toContain("مواعيد");
  });

  it("caps items so the record stays short", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ title: `Item ${i}` }));
    const out = composeMorning(
      { calendar: many, tasks: many, email: many, news: many, weather: null }, "en",
    );
    expect(out.summary.split("\n").length).toBeLessThanOrEqual(17);
    expect(out.spoken.length).toBeLessThanOrEqual(1800);
  });
});

describe("source payload parsing (defensive)", () => {
  it("extracts calendar/email items and ignores junk shapes", () => {
    const cal = itemsFromPayload(
      { data: { items: [{ summary: "Standup", start: { dateTime: "2026-12-12T10:00:00+02:00" } }, { nope: 1 }] } },
      "calendar",
    );
    expect(cal).toEqual([{ title: "Standup", detail: "2026-12-12T10:00:00+02:00" }]);
    const mail = itemsFromPayload(
      [{ subject: "Invoice", from: { email: "a@b.c" } }, { subject: "Invoice" }],
      "email",
    );
    expect(mail).toHaveLength(1); // deduped
    expect(itemsFromPayload(null, "email")).toEqual([]);
    expect(itemsFromPayload({ random: true }, "calendar")).toEqual([]);
  });

  it("parses Google News RSS headlines without the source suffix", () => {
    const xml = `<rss><channel>
      <item><title>خبر مهم النهارده - جريدة الأهرام</title></item>
      <item><title><![CDATA[Second &amp; story - BBC]]></title></item>
    </channel></rss>`;
    expect(parseNewsRss(xml).map((i) => i.title)).toEqual(["خبر مهم النهارده", "Second & story"]);
  });

  it("chat metadata parsing is defensive", () => {
    expect(morningMetaFromMetadata(null)).toBeNull();
    expect(morningMetaFromMetadata({ morningRecord: { status: "ready" } })).toBeNull();
    expect(morningMetaFromMetadata({
      morningRecord: { status: "text_only", spokenText: "صباح الخير", language: "ar", date: "2026-12-12" },
    })).toMatchObject({ status: "text_only", language: "ar" });
  });
});
