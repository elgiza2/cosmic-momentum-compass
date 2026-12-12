import { describe, expect, it } from "vitest";
import { cleanMemberAnswer, groupMemberPrompt, orderedStreams, pickSpeakers, type GroupMember } from "./groupChat";

const member = (id: string, name: string): GroupMember => ({ id, name, instructions: null });
const members = [member("m1", "Researcher"), member("m2", "Writer"), member("m3", "Editor"), member("m4", "Publisher"), member("m5", "Designer")];

/* ---------- pickSpeakers ---------- */

describe("pickSpeakers (Phase 5 coordinator routing)", () => {
  it("a greeting wakes only the coordinator", () => {
    expect(pickSpeakers(members.slice(0, 3), "m1", "hello all").map((m) => m.id)).toEqual(["m1"]);
    expect(pickSpeakers(members, "m1", "hello").map((m) => m.id)).toEqual(["m1"]);
  });
  it("chat is capped at 3 with the coordinator last", () => {
    const speakers = pickSpeakers(members, "m1", "what do you think about this idea?");
    expect(speakers.length).toBeLessThanOrEqual(3);
    expect(speakers[speakers.length - 1].id).toBe("m1");
  });
  it("work gives every member a turn, coordinator last to synthesize", () => {
    expect(pickSpeakers(members, "m1", "team, split this project and prepare it together").map((m) => m.id))
      .toEqual(["m2", "m3", "m4", "m5", "m1"]);
  });
  it("returns the mentioned members only", () => {
    expect(pickSpeakers(members, "m1", "hey @Writer what do you think?")).toEqual([member("m2", "Writer")]);
    expect(pickSpeakers(members, "m1", "@editor and @publisher please review")).toEqual([
      member("m3", "Editor"),
      member("m4", "Publisher"),
    ]);
  });
  it("matches mentions case-insensitively and with extra spaces", () => {
    expect(pickSpeakers(members, null, "@WRITER hi")).toEqual([member("m2", "Writer")]);
    expect(pickSpeakers([member("m1", "Data  Analyst")], null, "hey @data analyst")).toEqual([
      member("m1", "Data  Analyst"),
    ]);
  });
  it("caps mentioned members at 3 in chat", () => {
    const many = members.concat([member("m6", "Coder")]);
    const text = "@Researcher @Writer @Editor @Publisher @Designer @Coder go";
    expect(pickSpeakers(many, null, text)).toHaveLength(3);
  });
  it("returns the first member when the list is otherwise empty of speakers", () => {
    expect(pickSpeakers([], null, "hello")).toEqual([]);
    expect(pickSpeakers([member("m1", "Solo")], "m1", "hello")).toEqual([member("m1", "Solo")]);
  });
  it("handles a ghost coordinator who is not in the member list", () => {
    expect(pickSpeakers(members.slice(0, 2), "ghost", "hello").map((m) => m.id)).toEqual(["m1"]);
  });
  it("does not mention-match a bare name without @", () => {
    const speakers = pickSpeakers(members, "m1", "Writer, what do you think?");
    expect(speakers.length).toBeLessThanOrEqual(3);
    expect(speakers[speakers.length - 1].id).toBe("m1");
  });
});

/* ---------- groupMemberPrompt ---------- */

describe("groupMemberPrompt", () => {
  it("names the member, group and roster with (you)", () => {
    const prompt = groupMemberPrompt("Launch Team", member("m2", "Writer"), members.slice(0, 3));
    expect(prompt).toContain("You are Writer, one member of the team chat \"Launch Team\"");
    expect(prompt).toContain("- Researcher");
    expect(prompt).toContain("- Writer (you)");
    expect(prompt).toContain("- Editor");
  });
  it("tells the member to reply PASS when they have nothing to add", () => {
    expect(groupMemberPrompt("G", member("m1", "Researcher"), members.slice(0, 2))).toContain("reply exactly PASS");
  });
  it("warns against speaking for others and against name tags", () => {
    const prompt = groupMemberPrompt("G", member("m1", "Researcher"), members.slice(0, 2));
    expect(prompt).toContain("Never write speaker tags or speak for others");
    expect(prompt).toContain("Do not start your reply with your own name");
  });
  it("scopes labelled history to the member's own name", () => {
    const prompt = groupMemberPrompt("G", member("m2", "Writer"), members.slice(0, 2));
    expect(prompt).toContain('Only parts labelled "Writer:" are yours');
  });
  it("works for a single-member group", () => {
    const prompt = groupMemberPrompt("Solo", member("m1", "Researcher"), [member("m1", "Researcher")]);
    expect(prompt).toContain("- Researcher (you)");
  });
});

/* ---------- orderedStreams ---------- */

describe("orderedStreams", () => {
  it("emits the first stream live and buffers later ones until earlier finish", () => {
    const seen: string[] = [];
    const o = orderedStreams<string>(3, (e) => seen.push(e));
    o.emitter(1)("b1");
    o.emitter(2)("c1");
    o.emitter(0)("a1");
    expect(seen).toEqual(["a1"]);
    o.finish(0);
    expect(seen).toEqual(["a1", "b1"]);
    o.emitter(1)("b2");
    expect(seen).toEqual(["a1", "b1", "b2"]);
    o.finish(1);
    expect(seen).toEqual(["a1", "b1", "b2", "c1"]);
    o.finish(2);
    expect(seen).toEqual(["a1", "b1", "b2", "c1"]);
  });
  it("flushes several finished streams at once", () => {
    const seen: string[] = [];
    const o = orderedStreams<string>(3, (e) => seen.push(e));
    o.emitter(1)("b1");
    o.emitter(2)("c1");
    o.finish(2);
    o.finish(1);
    expect(seen).toEqual([]);
    o.finish(0);
    expect(seen).toEqual(["b1", "c1"]);
  });
  it("emits directly once a stream becomes live; events for a finished stream are dropped", () => {
    const seen: string[] = [];
    const o = orderedStreams<string>(2, (e) => seen.push(e));
    o.finish(0);
    o.emitter(1)("x");
    expect(seen).toEqual(["x"]);
    o.emitter(0)("late");
    expect(seen).toEqual(["x"]);
    o.finish(1);
    expect(seen).toEqual(["x"]);
  });
  it("handles a single stream", () => {
    const seen: string[] = [];
    const o = orderedStreams<string>(1, (e) => seen.push(e));
    o.emitter(0)("only");
    o.finish(0);
    expect(seen).toEqual(["only"]);
  });
  it("ignores events for an out-of-range index", () => {
    const seen: string[] = [];
    const o = orderedStreams<string>(2, (e) => seen.push(e));
    o.emitter(5)("ghost");
    o.finish(0);
    o.finish(1);
    expect(seen).toEqual([]);
  });
  it("preserves buffered order per stream", () => {
    const seen: string[] = [];
    const o = orderedStreams<string>(2, (e) => seen.push(e));
    o.emitter(1)("b1");
    o.emitter(1)("b2");
    o.emitter(1)("b3");
    o.finish(0);
    expect(seen).toEqual(["b1", "b2", "b3"]);
  });
});

/* ---------- cleanMemberAnswer ---------- */

describe("cleanMemberAnswer", () => {
  it.each([
    ["Nora: hello", "Nora", "hello"],
    ["Nora:hello", "Nora", "hello"],
    ["**Nora:** hello", "Nora", "hello"],
    ["**Nora**: hello", "Nora", "hello"],
    ["nora: hello", "Nora", "hello"],
    ["NORA: hello", "Nora", "hello"],
    ["Nora： hello", "Nora", "hello"],
    ["Nora:  hello world  ", "Nora", "hello world"],
    ["[[speaker: Nora]] hello", "Nora", "hello"],
    ["[[speaker: Omar]] Nora: hello", "Nora", "hello"],
    ["Omar: hello", "Nora", "Omar: hello"],
    ["Nora hello (no colon)", "Nora", "Nora hello (no colon)"],
    ["Hello from Nora", "Nora", "Hello from Nora"],
    ["", "Nora", ""],
    ["Nora:", "Nora", ""],
    ["Nora: ", "Nora", ""],
  ])("%j for %j -> %j", (answer, name, expected) => {
    expect(cleanMemberAnswer(answer, name)).toBe(expected);
  });
  it("escapes regex characters in the name", () => {
    expect(cleanMemberAnswer("Dr. Smith (PhD): hello", "Dr. Smith (PhD)")).toBe("hello");
    expect(cleanMemberAnswer("A+B: hi", "A+B")).toBe("hi");
  });
  it("strips only a leading label, not one mid-text", () => {
    expect(cleanMemberAnswer("Well, Nora: said hello", "Nora")).toBe("Well, Nora: said hello");
  });
  it("handles Arabic names", () => {
    expect(cleanMemberAnswer("أميرة: مرحبا", "أميرة")).toBe("مرحبا");
    expect(cleanMemberAnswer("[[speaker: أميرة]] مرحبا", "أميرة")).toBe("مرحبا");
  });
});
