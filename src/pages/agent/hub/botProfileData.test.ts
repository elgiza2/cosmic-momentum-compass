import { describe, expect, it } from "vitest";
import {
  activityFromJobs, activityFromTeamItems, activityFromUpdates, browserFromRows,
  browserFromSession, deriveLiveStatus, groupActivityByDay, mergeActivity,
  recurrenceLabel, scheduledFromRoutines, shareCardText, statusLabel,
  EMPTY_PROFILE_DATA, type ActivityItem,
} from "./botProfileData";

const now = Date.parse("2026-12-12T12:00:00Z");
const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
const act = (status: string, msAgo = 0): ActivityItem => ({
  id: `a-${status}-${msAgo}`, title: "t", detail: "", at: iso(msAgo), status, kind: "job",
});

describe("deriveLiveStatus — derived from real state only", () => {
  it("running job = working, even with older finished work", () => {
    expect(deriveLiveStatus({ activity: [act("completed"), act("running")], approvals: [] }).status).toBe("working");
  });
  it("waiting for the user = thinking with an honest detail", () => {
    const live = deriveLiveStatus({ activity: [act("waiting_user")], approvals: [] });
    expect(live).toEqual({ status: "thinking", detailKey: "waitingYou" });
  });
  it("internally queued task reads as working; pending approval = thinking", () => {
    expect(deriveLiveStatus({ activity: [act("queued")], approvals: [] }).status).toBe("working");
    expect(deriveLiveStatus({ activity: [], approvals: [{ id: "1", title: "x", detail: "", at: iso(0), status: "pending" }] }))
      .toEqual({ status: "thinking", detailKey: "waitingApproval" });
  });
  it("nothing active = available (never claims work)", () => {
    expect(deriveLiveStatus({ activity: [act("completed"), act("failed")], approvals: [] }).status).toBe("available");
    expect(deriveLiveStatus(EMPTY_PROFILE_DATA).status).toBe("available");
  });
});

describe("activity mappers — this bot only", () => {
  const jobs = [
    { id: "1", goal: "Mine", status: "running", bot_id: "bot-a", created_at: iso(1000), updated_at: iso(500) },
    { id: "2", goal: "Other bot", status: "running", bot_id: "bot-b", created_at: iso(1000), updated_at: iso(400) },
    { id: "3", goal: "Legacy", status: "completed", bot_id: null, created_at: iso(2000), updated_at: iso(1500) },
  ];
  it("drops other bots; legacy null-bot jobs only for the primary", () => {
    expect(activityFromJobs(jobs, "bot-a", false).map((a) => a.title)).toEqual(["Mine"]);
    expect(activityFromJobs(jobs, "bot-a", true).map((a) => a.title)).toEqual(["Mine", "Legacy"]);
  });
  it("team items and updates filter by bot and require taskUpdate metadata", () => {
    const team = activityFromTeamItems([
      { id: "t1", slice: "Research", status: "done", bot_id: "bot-a", updated_at: iso(10) },
      { id: "t2", slice: "Secret slice", status: "done", bot_id: "bot-b", updated_at: iso(10) },
    ], "bot-a");
    expect(team).toHaveLength(1);
    expect(team[0].status).toBe("completed");
    const updates = activityFromUpdates([
      { id: "m1", content: "بدأت الشغل", bot_id: "bot-a", created_at: iso(10), metadata: { taskUpdate: "started" } },
      { id: "m2", content: "عادي", bot_id: "bot-a", created_at: iso(10), metadata: {} },
      { id: "m3", content: "بتاع بوت تاني", bot_id: "bot-b", created_at: iso(10), metadata: { taskUpdate: "failed" } },
    ], "bot-a");
    expect(updates.map((u) => u.id)).toEqual(["update:m1"]);
  });
  it("merge dedupes, sorts newest first and groups by day", () => {
    const merged = mergeActivity([act("completed", 1000), act("completed", 1000)], [act("running", 0), act("failed", 3 * 86_400_000)]);
    expect(merged.map((a) => a.status)).toEqual(["running", "completed", "failed"]);
    const groups = groupActivityByDay(merged, now);
    expect(groups.map((g) => g.key)).toEqual(["today", "earlier"]);
  });
});

describe("browser + scheduled mappers", () => {
  it("browser rows filter by bot; live session only while lease/expiry is future", () => {
    const rows = browserFromRows([
      { id: "1", title: "example.com", host: "example.com", status: "completed", bot_id: "bot-a", updated_at: iso(5) },
      { id: "2", title: "other.com", host: "other.com", status: "completed", bot_id: "bot-b", updated_at: iso(5) },
    ], "bot-a");
    expect(rows.map((r) => r.host)).toEqual(["example.com"]);
    const live = { bot_id: "bot-a", session_id: "s", lease_until: iso(-60_000), session_expires_at: null, updated_at: iso(5) };
    expect(browserFromSession(live, "bot-a", now)).toHaveLength(1);
    expect(browserFromSession({ ...live, lease_until: iso(60_000) }, "bot-a", now)).toHaveLength(0);
    expect(browserFromSession(live, "bot-b", now)).toHaveLength(0);
  });
  it("routines only from this bot's conversations, with real state", () => {
    const items = scheduledFromRoutines([
      { id: "r1", title: "Morning brief", goal: "Summarize", active: true, next_run_at: iso(-3600_000), lease_until: null, interval_hours: 24, conversation_id: "c-a" },
      { id: "r2", title: "Other bot routine", goal: "x", active: true, next_run_at: iso(-3600_000), lease_until: null, interval_hours: 24, conversation_id: "c-b" },
      { id: "r3", title: "Paused one", goal: "y", active: false, next_run_at: iso(-3600_000), lease_until: null, interval_hours: 24, conversation_id: "c-a" },
    ], new Set(["c-a"]), now);
    expect(items.map((i) => i.title)).toEqual(["Morning brief", "Paused one"]);
    expect(items[1].state).toBe("paused");
    expect(recurrenceLabel("Daily at 9:00 AM", true)).toContain("كل يوم");
    expect(recurrenceLabel("Every 30 minutes", true)).toBe("كل 30 دقيقة");
  });
});

describe("share card — public fields only", () => {
  it("carries name + description, never instructions or memory", () => {
    const text = shareCardText({ name: "Layla", description: "Fitness coach" }, false);
    expect(text).toBe("Layla\nFitness coach\n— Ceyo · ceyo.si");
    expect(text).not.toContain("instructions");
  });
  it("empty or self-repeating description falls back to a generic line", () => {
    expect(shareCardText({ name: "Layla", description: "" }, true)).toContain("بوت شخصي على Ceyo");
    expect(shareCardText({ name: "Layla", description: "Layla — Ceyo agent" }, false)).toContain("A personal bot on Ceyo");
  });
  it("status labels are bilingual", () => {
    expect(statusLabel("running", true)).toBe("شغال");
    expect(statusLabel("pending", false)).toBe("Waiting for approval");
  });
});
