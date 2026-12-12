import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Pure people-chat rules: mentions, message merge/unread, invite capture, local thread cache. */

const authState = vi.hoisted(() => ({ userId: "user-1" as string | null }));
vi.mock("@/lib/authStore", () => ({ getAuthState: () => ({ userId: authState.userId }) }));

import { botsToAnswer, MAX_GROUP_REPLIES, mentionedBots } from "./mentions";
import { canChangeMessage, firstUnreadMessage, mergeMessages } from "./messageState";
import {
  captureGroupInvite,
  clearGroupInvite,
  pendingGroupInvite,
  pendingGroupUsername,
} from "./inviteState";
import { readThread, writeThread } from "./threadCache";
import type { PeopleMessage } from "./peopleApi";

const bots = [
  { name: "Nova" },
  { name: "Maya" },
  { name: "حمزة" },
  { name: "Helper-Bot" },
];

describe("mentionedBots", () => {
  it.each([
    ["hello @nova", ["Nova"]],
    ["@NOVA please help", ["Nova"]],
    ["@Nova and @maya both", ["Nova", "Maya"]],
    ["no mentions here", []],
    ["@unknown bot", []],
    ["@nova", ["Nova"]],
    ["email nova@example.com", []],
    ["@حمزة hi", ["حمزة"]],
    ["@HAMZA hi", []],
    ["@helper-bot do it", ["Helper-Bot"]],
    ["@helper", []],
    ["@@nova", ["Nova"]],
    ["@novabot", ["Nova"]],
    ["talk to @maya!", ["Maya"]],
  ])("mentionedBots(%s)", (text, expected) => {
    expect(mentionedBots(text as string, bots).map((b) => b.name)).toEqual(expected);
  });

  it("returns an empty list when there are no bots", () => {
    expect(mentionedBots("@nova hi", [])).toEqual([]);
  });
  it("returns an empty list for empty text", () => {
    expect(mentionedBots("", bots)).toEqual([]);
  });
});

describe("botsToAnswer", () => {
  it("need-based replies when nobody is mentioned (Phase 5)", () => {
    expect(botsToAnswer("hello", bots)).toHaveLength(1);
    expect(botsToAnswer("hello everyone, anyone know?", bots)).toHaveLength(3);
    expect(botsToAnswer("وصلت البيت", bots)).toEqual([]);
  });
  it("an @mention narrows the reply to the named bots", () => {
    expect(botsToAnswer("@maya what do you think?", bots).map((b) => b.name)).toEqual(["Maya"]);
  });
  it("caps replies at MAX_GROUP_REPLIES", () => {
    expect(MAX_GROUP_REPLIES).toBe(3);
    const many = Array.from({ length: 12 }, (_, i) => ({ name: `Bot${i}` }));
    expect(botsToAnswer("anyone know?", many)).toHaveLength(3);
    expect(botsToAnswer("anyone know?", many)[0].name).toBe("Bot0");
  });
  it("caps mentioned bots too", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ name: `Bot${i}` }));
    const text = many.map((b) => `@${b.name}`).join(" ");
    expect(botsToAnswer(text, many)).toHaveLength(3);
  });
  it("returns [] when there are no bots", () => {
    expect(botsToAnswer("hello", [])).toEqual([]);
  });
});

const msg = (over: Partial<PeopleMessage> = {}): PeopleMessage => ({
  id: "m1",
  thread_id: "t1",
  sender_id: "user-1",
  bot_id: null,
  content: "hi",
  created_at: "2026-12-11T10:00:00Z",
  ...over,
});

describe("canChangeMessage", () => {
  it.each([
    [msg(), "user-1", true],
    [msg({ sender_id: "user-2" }), "user-1", false],
    [msg({ sender_id: null }), "user-1", false],
    [msg({ deleted_at: "2026-12-11T10:01:00Z" }), "user-1", false],
    [msg(), "", false],
    [msg({ sender_id: "bot", bot_id: "b1" }), "bot", true],
    [msg({ edited_at: "2026-12-11T10:02:00Z" }), "user-1", true],
  ])("canChangeMessage(%s, %s) = %s", (message, userId, expected) => {
    expect(canChangeMessage(message as PeopleMessage, userId as string)).toBe(expected);
  });
});

describe("firstUnreadMessage", () => {
  const marker = { last_read_at: "2026-12-11T10:00:00Z", joined_at: "2026-12-11T09:00:00Z" };
  const list = [
    msg({ id: "m1", sender_id: "user-1", created_at: "2026-12-11T10:01:00Z" }),
    msg({ id: "m2", sender_id: "user-2", created_at: "2026-12-11T10:02:00Z" }),
    msg({ id: "m3", sender_id: "user-2", created_at: "2026-12-11T10:03:00Z" }),
  ];
  it("returns the first message from someone else after the marker", () => {
    expect(firstUnreadMessage(list, "user-1", marker)).toBe("m2");
  });
  it("returns null when everything is read", () => {
    expect(
      firstUnreadMessage(list, "user-1", { last_read_at: "2026-12-11T10:05:00Z", joined_at: "2026-12-11T09:00:00Z" }),
    ).toBeNull();
  });
  it("skips my own messages", () => {
    const mine = [msg({ id: "m1", sender_id: "user-1", created_at: "2026-12-11T10:02:00Z" })];
    expect(firstUnreadMessage(mine, "user-1", marker)).toBeNull();
  });
  it("skips deleted messages", () => {
    const deleted = [
      msg({ id: "m2", sender_id: "user-2", created_at: "2026-12-11T10:02:00Z", deleted_at: "2026-12-11T10:04:00Z" }),
      msg({ id: "m3", sender_id: "user-2", created_at: "2026-12-11T10:03:00Z" }),
    ];
    expect(firstUnreadMessage(deleted, "user-1", marker)).toBe("m3");
  });
  it("skips messages sent before I joined", () => {
    const before = [
      msg({ id: "m0", sender_id: "user-2", created_at: "2026-12-11T08:59:00Z" }),
      msg({ id: "m2", sender_id: "user-2", created_at: "2026-12-11T10:02:00Z" }),
    ];
    expect(firstUnreadMessage(before, "user-1", marker)).toBe("m2");
  });
  it("includes a message exactly at joined_at", () => {
    const atJoin = [msg({ id: "m0", sender_id: "user-2", created_at: "2026-12-11T09:00:00Z" })];
    expect(
      firstUnreadMessage(atJoin, "user-1", {
        last_read_at: "2026-12-11T08:00:00Z",
        joined_at: "2026-12-11T09:00:00Z",
      }),
    ).toBe("m0");
  });
  it("excludes a message exactly at last_read_at", () => {
    const atRead = [msg({ id: "m0", sender_id: "user-2", created_at: "2026-12-11T10:00:00Z" })];
    expect(firstUnreadMessage(atRead, "user-1", marker)).toBeNull();
  });
  it("returns null for an empty list", () => {
    expect(firstUnreadMessage([], "user-1", marker)).toBeNull();
  });
});

describe("mergeMessages", () => {
  it("merges new messages and sorts by created_at", () => {
    const out = mergeMessages(
      [msg({ id: "m1", created_at: "2026-12-11T10:00:00Z" })],
      [msg({ id: "m2", created_at: "2026-12-11T10:01:00Z" })],
    );
    expect(out.map((m) => m.id)).toEqual(["m1", "m2"]);
  });
  it("lets a newer edit replace the old content", () => {
    const out = mergeMessages(
      [msg({ id: "m1", content: "old" })],
      [msg({ id: "m1", content: "new", edited_at: "2026-12-11T10:05:00Z" })],
    );
    expect(out).toHaveLength(1);
    expect(out[0].content).toBe("new");
  });
  it("does not let a delayed older edit resurrect old content", () => {
    const out = mergeMessages(
      [msg({ id: "m1", content: "new", edited_at: "2026-12-11T10:05:00Z" })],
      [msg({ id: "m1", content: "old" })],
    );
    expect(out[0].content).toBe("new");
  });
  it("lets a delete win over an edit", () => {
    const out = mergeMessages(
      [msg({ id: "m1", content: "new", edited_at: "2026-12-11T10:05:00Z" })],
      [msg({ id: "m1", content: "new", deleted_at: "2026-12-11T10:06:00Z" })],
    );
    expect(out[0].deleted_at).toBe("2026-12-11T10:06:00Z");
  });
  it("does not let a delayed insert resurrect a deleted message", () => {
    const out = mergeMessages(
      [msg({ id: "m1", deleted_at: "2026-12-11T10:06:00Z" })],
      [msg({ id: "m1", content: "hi" })],
    );
    expect(out[0].deleted_at).toBe("2026-12-11T10:06:00Z");
  });
  it("keeps both lists unchanged in size when nothing is new", () => {
    const out = mergeMessages([msg()], [msg()]);
    expect(out).toHaveLength(1);
  });
  it("handles empty inputs", () => {
    expect(mergeMessages([], [])).toEqual([]);
    expect(mergeMessages([msg()], [])).toHaveLength(1);
    expect(mergeMessages([], [msg()])).toHaveLength(1);
  });
  it("sorts out-of-order arrivals", () => {
    const out = mergeMessages(
      [msg({ id: "m2", created_at: "2026-12-11T10:02:00Z" })],
      [msg({ id: "m1", created_at: "2026-12-11T10:01:00Z" })],
    );
    expect(out.map((m) => m.id)).toEqual(["m1", "m2"]);
  });
});

describe("group invite capture (sessionStorage)", () => {
  const KEY = "ceyo-pending-group-invite";
  const UUID = "123e4567-e89b-12d3-a456-426614174000";
  beforeEach(() => {
    sessionStorage.clear();
    window.history.replaceState({}, "", "/");
  });
  afterEach(() => {
    sessionStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  it("captures a valid groupInvite token from the query string", () => {
    window.history.replaceState({}, "", `/?groupInvite=${UUID}`);
    captureGroupInvite();
    expect(pendingGroupInvite()).toBe(UUID);
    expect(pendingGroupUsername()).toBeNull();
  });
  it("captures a group username from the /g/<name> path", () => {
    window.history.replaceState({}, "", "/g/mygroup");
    captureGroupInvite();
    expect(pendingGroupUsername()).toBe("mygroup");
    expect(pendingGroupInvite()).toBeNull();
  });
  it("captures a group username from the ?group= param", () => {
    window.history.replaceState({}, "", "/?group=MyGroup");
    captureGroupInvite();
    expect(pendingGroupUsername()).toBe("mygroup");
  });
  it("prefers the token when both token and username are present", () => {
    window.history.replaceState({}, "", `/g/mygroup?groupInvite=${UUID}`);
    captureGroupInvite();
    expect(pendingGroupInvite()).toBe(UUID);
    expect(pendingGroupUsername()).toBe("mygroup");
  });
  it("ignores a malformed token", () => {
    window.history.replaceState({}, "", "/?groupInvite=not-a-uuid");
    captureGroupInvite();
    expect(pendingGroupInvite()).toBeNull();
  });
  it("ignores a too-short group username", () => {
    window.history.replaceState({}, "", "/g/ab");
    captureGroupInvite();
    expect(pendingGroupUsername()).toBeNull();
  });
  it("ignores an uppercase path username (regex is lowercase only)", () => {
    window.history.replaceState({}, "", "/g/MyGroup");
    captureGroupInvite();
    expect(pendingGroupUsername()).toBeNull();
  });
  it("ignores a username with a dash in the path", () => {
    window.history.replaceState({}, "", "/g/my-group");
    captureGroupInvite();
    expect(pendingGroupUsername()).toBeNull();
  });
  it("does nothing when there is no invite in the URL", () => {
    window.history.replaceState({}, "", "/settings");
    captureGroupInvite();
    expect(pendingGroupInvite()).toBeNull();
    expect(pendingGroupUsername()).toBeNull();
  });
  it("returns null for an expired pending invite", () => {
    sessionStorage.setItem(
      KEY,
      JSON.stringify({ token: UUID, until: Date.now() - 1000 }),
    );
    expect(pendingGroupInvite()).toBeNull();
  });
  it("returns null for corrupt stored JSON", () => {
    sessionStorage.setItem(KEY, "{not json");
    expect(pendingGroupInvite()).toBeNull();
    expect(pendingGroupUsername()).toBeNull();
  });
  it("clearGroupInvite removes the stored invite and the query params", () => {
    window.history.replaceState({}, "", `/g/mygroup?groupInvite=${UUID}`);
    captureGroupInvite();
    expect(pendingGroupInvite()).toBe(UUID);
    clearGroupInvite();
    expect(pendingGroupInvite()).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(window.location.search).not.toContain("groupInvite");
  });
  it("clearGroupInvite moves a /g/ path back to /index", () => {
    window.history.replaceState({}, "", "/g/mygroup");
    captureGroupInvite();
    clearGroupInvite();
    expect(window.location.pathname).toBe("/index");
  });
});

describe("threadCache (localStorage, per account)", () => {
  beforeEach(() => {
    localStorage.clear();
    authState.userId = "user-1";
  });
  afterEach(() => {
    localStorage.clear();
    authState.userId = "user-1";
  });

  it("returns [] for a thread never cached", () => {
    expect(readThread("t1")).toEqual([]);
  });
  it("writes and reads messages back", () => {
    writeThread("t1", [{ id: "m1" }, { id: "m2" }]);
    expect(readThread("t1")).toEqual([{ id: "m1" }, { id: "m2" }]);
  });
  it("keeps only the last 60 messages", () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ id: `m${i}` }));
    writeThread("t1", many);
    const out = readThread<{ id: string }>("t1");
    expect(out).toHaveLength(60);
    expect(out[0].id).toBe("m20");
    expect(out[59].id).toBe("m79");
  });
  it("keeps threads separate", () => {
    writeThread("t1", [{ id: "a" }]);
    writeThread("t2", [{ id: "b" }]);
    expect(readThread("t1")).toEqual([{ id: "a" }]);
    expect(readThread("t2")).toEqual([{ id: "b" }]);
  });
  it("keeps accounts separate", () => {
    writeThread("t1", [{ id: "a" }]);
    authState.userId = "user-2";
    expect(readThread("t1")).toEqual([]);
    writeThread("t1", [{ id: "b" }]);
    authState.userId = "user-1";
    expect(readThread("t1")).toEqual([{ id: "a" }]);
  });
  it("does not write when signed out", () => {
    authState.userId = null;
    writeThread("t1", [{ id: "a" }]);
    expect(localStorage.length).toBe(0);
  });
  it("returns [] when signed out (key uses '-')", () => {
    writeThread("t1", [{ id: "a" }]);
    authState.userId = null;
    expect(readThread("t1")).toEqual([]);
  });
  it("returns [] for corrupt JSON", () => {
    localStorage.setItem("ceyo_pp_cache_v1:user-1:t1", "{bad");
    expect(readThread("t1")).toEqual([]);
  });
  it("returns [] when the stored value is not an array", () => {
    localStorage.setItem("ceyo_pp_cache_v1:user-1:t1", JSON.stringify({ id: "x" }));
    expect(readThread("t1")).toEqual([]);
  });
  it("overwrites an older cache", () => {
    writeThread("t1", [{ id: "old" }]);
    writeThread("t1", [{ id: "new" }]);
    expect(readThread("t1")).toEqual([{ id: "new" }]);
  });
});
