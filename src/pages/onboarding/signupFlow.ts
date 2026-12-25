/**
 * Pure helpers for the approved signup slides (preview:
 * ceyo-onboarding-preview/signup.html, approved 2026-12-25): welcome →
 * name your bot + shape + colour → pick apps → the real bot chat, where the
 * bot greets the user and shows a Connect card for the picked apps only.
 */
import type { AgentColor } from "@/lib/agentsky/client";
import type { Integration } from "@/lib/integrationsData";

/** The six approved shapes. `lookShape` is the matching id in the app's
 *  real bot-look catalogue (src/pages/agent/hub/botLooks.ts BOT_SHAPES:
 *  the landing robots + Shodi characters), one distinct character per
 *  shape, so the choice is what the home list and chat avatar render
 *  afterwards. (The old flat ids ceyo/circle/drop/pill/square/egg all
 *  normalize to landing-lavender in that catalogue, which would erase
 *  the user's pick.) */
export const SIGNUP_SHAPES = [
  { id: "blob", lookShape: "landing-ceyo-black", label: "Blob shape" },
  { id: "circle", lookShape: "landing-lavender", label: "Circle shape" },
  { id: "drop", lookShape: "landing-ceyo", label: "Drop shape" },
  { id: "oval", lookShape: "landing-aurora", label: "Oval shape" },
  { id: "squircle", lookShape: "shodi-anchor", label: "Squircle shape" },
  { id: "egg", lookShape: "shodi-shodi", label: "Egg shape" },
] as const;
export type SignupShapeId = (typeof SIGNUP_SHAPES)[number]["id"];

/** The eight approved colours, each mapped to the app's AgentColor family
 *  (bots.look.color) while the exact hex is kept for the avatar fill. */
export const SIGNUP_COLORS: { hex: string; agent: AgentColor; label: string }[] = [
  { hex: "#15100e", agent: "mono", label: "Black" },
  { hex: "#ff6700", agent: "ember", label: "Orange" },
  { hex: "#ff309b", agent: "rose", label: "Pink" },
  { hex: "#7c5cff", agent: "aurora", label: "Purple" },
  { hex: "#1084fe", agent: "ocean", label: "Blue" },
  { hex: "#00a99a", agent: "mint", label: "Teal" },
  { hex: "#00c972", agent: "mint", label: "Green" },
  { hex: "#ff263c", agent: "ember", label: "Red" },
];

export function lookShapeFor(shape: SignupShapeId): string {
  return SIGNUP_SHAPES.find((s) => s.id === shape)?.lookShape ?? "landing-ceyo-black";
}
export function agentColorForHex(hex: string): AgentColor {
  return SIGNUP_COLORS.find((c) => c.hex === hex)?.agent ?? "mono";
}

/** "Gmail, Slack and 3 more" — the preview's phrasing for the greeting. */
export function appNamesPhrase(names: string[]): string {
  if (names.length <= 2) return names.join(" and ");
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

export function welcomeTexts(userName: string, botName: string, appNames: string[]): [string, string] {
  const first = userName.trim().split(/\s+/)[0];
  const hello = first ? `Hey ${first}. I'm ${botName} — fresh start, I'm here.` : `Hey there. I'm ${botName} — fresh start, I'm here.`;
  const second = appNames.length
    ? `Want me to connect to ${appNamesPhrase(appNames)} so I can start helping right away?`
    : "What's the main thing you want me on, day to day? Work, life admin, research, something else?";
  return [hello, second];
}

/**
 * The greeting saved into the bot's real thread as one assistant message.
 * metadata.transcript carries two text segments (two bubbles, like the
 * preview) plus — only when apps were picked — the same ceyo.widget
 * connect_app tool result the agent itself emits, so HubChat renders the
 * real ConnectAppsCard whose Authorize buttons run the real Composio
 * connect flow (connectInline) for exactly the picked apps.
 */
export function buildWelcomeMessage(userName: string, botName: string, apps: Pick<Integration, "app" | "name" | "description">[]) {
  const [hello, second] = welcomeTexts(userName, botName, apps.map((a) => a.name));
  const transcript: Record<string, unknown>[] = [
    { id: "welcome-run", type: "session.status_running" },
    { id: "welcome-hello", type: "agent.message", parts: [{ type: "text", text: hello, stream_id: "welcome-hello" }] },
    { id: "welcome-next", type: "agent.message", parts: [{ type: "text", text: second, stream_id: "welcome-next" }] },
  ];
  if (apps.length) {
    transcript.push({
      id: "welcome-connect",
      type: "agent.tool_result",
      part: {
        type: "tool_result",
        call_id: "welcome-connect",
        tool_name: "connect_app",
        status: "ok",
        result: JSON.stringify({
          type: "ceyo.widget",
          widget: "connect_app",
          data: {
            title: "Connect your apps",
            apps: apps.map((a) => ({ id: a.app, name: a.name, description: a.description })),
          },
        }),
      },
    });
  }
  transcript.push({ id: "welcome-idle", type: "session.status_idle", stop_reason: { type: "end_turn" } });
  return {
    content: `${hello}\n\n${second}`,
    metadata: { onboarding_welcome: true, transcript },
  };
}
