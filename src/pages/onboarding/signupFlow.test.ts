import { describe, expect, it } from "vitest";
import { appNamesPhrase, buildWelcomeMessage, lookShapeFor, agentColorForHex, SIGNUP_SHAPES, SIGNUP_COLORS } from "./signupFlow";
import { BOT_SHAPES } from "@/pages/agent/hub/botLooks";
import { buildTranscript } from "@/lib/agentsky/transcript";

describe("signup flow helpers", () => {
  it("maps every approved shape to a real bot-look shape and every colour to an agent colour", () => {
    for (const shape of SIGNUP_SHAPES) {
      expect(BOT_SHAPES.some((s) => s.id === lookShapeFor(shape.id))).toBe(true);
    }
    // Six distinguishable avatars, not one normalized fallback.
    expect(new Set(SIGNUP_SHAPES.map((s) => s.lookShape)).size).toBe(6);
    expect(SIGNUP_SHAPES).toHaveLength(6);
    expect(SIGNUP_COLORS).toHaveLength(8);
    expect(agentColorForHex("#15100e")).toBe("mono");
    expect(agentColorForHex("#ff309b")).toBe("rose");
  });

  it("phrases app names like the preview", () => {
    expect(appNamesPhrase(["Gmail"])).toBe("Gmail");
    expect(appNamesPhrase(["Gmail", "Slack"])).toBe("Gmail and Slack");
    expect(appNamesPhrase(["Gmail", "Slack", "Notion", "Zoom"])).toBe("Gmail, Slack and 2 more");
  });

  it("welcome message renders in the real chat transcript as two bubbles plus the connect card", () => {
    const welcome = buildWelcomeMessage("Hamza Hassan", "Nova", [
      { app: "gmail", name: "Gmail", description: "Read mail" },
      { app: "slack", name: "Slack", description: "Chat" },
    ]);
    const turns = buildTranscript(welcome.metadata.transcript as never, "en", false);
    expect(turns).toHaveLength(1);
    const turn = turns[0] as { messages?: string[]; cards: { kind: string; name?: string; data?: { apps?: { name: string }[] } }[] };
    expect(turn.messages).toEqual([
      "Hey Hamza. I'm Nova — fresh start, I'm here.",
      "Want me to connect to Gmail and Slack so I can start helping right away?",
    ]);
    expect(turn.cards).toHaveLength(1);
    expect(turn.cards[0]).toMatchObject({ kind: "widget", name: "connect_app" });
    expect(turn.cards[0].data?.apps?.map((a) => a.name)).toEqual(["Gmail", "Slack"]);
  });

  it("no picked apps means no connect card", () => {
    const welcome = buildWelcomeMessage("", "Ceyo", []);
    expect(JSON.stringify(welcome.metadata.transcript)).not.toContain("connect_app");
    expect(welcome.content).toContain("Hey there. I'm Ceyo");
  });
});
