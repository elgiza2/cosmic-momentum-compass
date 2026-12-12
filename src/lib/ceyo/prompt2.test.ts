import { describe, expect, it } from "vitest";
import { agentPrompt, todayInTimeZone, validPromptTimeZone } from "./prompt";

describe("agentPrompt", () => {
  const prompt = agentPrompt("Ceyo", "", true, "Africa/Cairo");
  it("names the assistant and describes the job", () => {
    expect(prompt).toContain("You are Ceyo, the user's personal assistant that gets things done for them");
  });
  it("says the date in the user's time zone as YYYY-MM-DD", () => {
    const today = todayInTimeZone("Africa/Cairo");
    expect(prompt).toContain(`Today (Africa/Cairo): ${today}.`);
  });
  it("marks the primary bot as the coordinator", () => {
    expect(prompt).toContain("You are the primary coordinator: create specialist bots, teams and groups and delegate concrete tasks");
  });
  it("tells a non-primary bot to work within its specialty", () => {
    const secondary = agentPrompt("Writer", "", false, "Africa/Cairo");
    expect(secondary).not.toContain("You are the primary coordinator");
    expect(secondary).toContain("Work within your specialty. If you coordinate a group, route each message");
    expect(secondary).toContain("delegate_to_bot tasks[]");
  });
  it("includes the core working rules", () => {
    expect(prompt).toContain("Never write tool calls as text or JSON; call the tool.");
    expect(prompt).toContain("Never claim something is done, running or verified without a successful tool result.");
    expect(prompt).toContain("Never invent sources, accounts or facts.");
    expect(prompt).toContain("Reply in the language and dialect of the user's latest message");
  });
  it("includes the wake-up and scheduling guidance", () => {
    expect(prompt).toContain("call_user");
    expect(prompt).toContain("create_routine");
    expect(prompt).toContain("Use create_routine only for genuinely recurring requests");
  });
  it("includes the ask_user guidance", () => {
    expect(prompt).toContain("batch every open question into ONE ask_user call");
    expect(prompt).toContain("ask ONLY when the answer would change the outcome");
    expect(prompt).toContain("never write the choices as JSON, a code block or a list in your reply text");
  });
  it("injects per-bot instructions as the specialization", () => {
    const withInstructions = agentPrompt("Helper", "Always reply in French.", true, "Africa/Cairo");
    expect(withInstructions).toContain("Your specialization: Always reply in French.");
    expect(agentPrompt("Helper", "", true, "Africa/Cairo").trimEnd().endsWith("Your specialization:")).toBe(true);
  });
  it("includes the visual-answer prompt", () => {
    expect(prompt.length).toBeGreaterThan(5000);
  });
  it("falls back to UTC for an invalid time zone", () => {
    const bad = agentPrompt("Ceyo", "", true, "Mars/Olympus");
    expect(bad).toContain(`Today (UTC): ${todayInTimeZone("UTC")}.`);
  });
  it("defaults the time zone to UTC when none is given", () => {
    const def = agentPrompt("Ceyo");
    expect(def).toContain(`Today (UTC): ${todayInTimeZone("UTC")}.`);
    expect(def).not.toContain("You are the primary coordinator");
  });
});

describe("agentPrompt user identity", () => {
  it("names the real user when a display name is given", () => {
    const prompt = agentPrompt("Ceyo", "", true, "Africa/Cairo", { displayName: "Hamza" });
    expect(prompt).toContain('The user\'s name is "Hamza"; never call them anything else.');
  });
  it("adds the usual language when given", () => {
    const prompt = agentPrompt("Ceyo", "", true, "Africa/Cairo", { displayName: "Hamza", language: "Arabic" });
    expect(prompt).toContain("The user's usual language is Arabic.");
  });
  it("invents no name or language when none is given", () => {
    const prompt = agentPrompt("Ceyo", "", true, "Africa/Cairo");
    expect(prompt).not.toContain("The user's name is");
    expect(prompt).not.toContain("usual language is");
  });
  it("ignores a blank display name", () => {
    const prompt = agentPrompt("Ceyo", "", true, "Africa/Cairo", { displayName: "   " });
    expect(prompt).not.toContain("The user's name is");
  });
});

describe("todayInTimeZone", () => {
  it("returns YYYY-MM-DD in the given zone", () => {
    const d = new Date("2026-12-11T01:00:00Z");
    expect(todayInTimeZone("Africa/Cairo", d)).toBe("2026-12-11");
    expect(todayInTimeZone("UTC", d)).toBe("2026-12-11");
    expect(todayInTimeZone("America/New_York", d)).toBe("2026-12-10");
  });
  it("falls back to UTC for an invalid zone", () => {
    const d = new Date("2026-12-11T01:00:00Z");
    expect(todayInTimeZone("Mars/Olympus", d)).toBe("2026-12-11");
    expect(todayInTimeZone(undefined, d)).toBe("2026-12-11");
  });
});

describe("validPromptTimeZone", () => {
  it.each([
    "Africa/Cairo",
    "Europe/London",
    "Europe/Paris",
    "Asia/Riyadh",
    "Asia/Dubai",
    "America/New_York",
    "America/Sao_Paulo",
    "Australia/Sydney",
    "Pacific/Auckland",
    "Asia/Tokyo",
    "UTC",
    "Etc/UTC",
  ])("accepts %j", (zone) => {
    expect(validPromptTimeZone(zone)).toBe(zone);
  });
  it.each(["Mars/Olympus", "UTC+3", "GMT+3", "Cairo", "", "Africa//Cairo", "Europe/Paris/", "  "])(
    "falls back to UTC for %j",
    (zone) => {
      expect(validPromptTimeZone(zone)).toBe("UTC");
    },
  );
  it("falls back to UTC for null or undefined", () => {
    expect(validPromptTimeZone(null)).toBe("UTC");
    expect(validPromptTimeZone(undefined)).toBe("UTC");
  });
});
