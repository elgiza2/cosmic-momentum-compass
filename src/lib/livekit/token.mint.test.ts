// @vitest-environment node
import { describe, expect, it } from "vitest";
import { mintLivekitCallToken } from "./token.server";

const CREDS = { url: "wss://example.livekit.cloud", apiKey: "APtestkey123", apiSecret: "secretsecretsecretsecretsecretsecret12" };
const META = { v: 2 as const, userId: "u1", botId: "b1", conversationId: "c1", groupId: "", callId: "call1", agentName: "Dev", agentPrompt: "", reason: "follow-up", voiceId: "v1", ttsModel: "cartesia/sonic-3.6", language: "ar", turnUrl: "https://x/api/voice-turn", maxSeconds: 1800 };

function decode(token: string) {
  return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()) as Record<string, any>;
}

describe("mintLivekitCallToken", () => {
  it("returns the url and room alongside a three-part JWT", async () => {
    const out = await mintLivekitCallToken(CREDS, { room: "call-u1", identity: "user-1", name: "Hamza", metadata: META });
    expect(out.url).toBe("wss://example.livekit.cloud");
    expect(out.room).toBe("call-u1");
    expect(out.token.split(".")).toHaveLength(3);
  });

  it("signs the token with the api key as issuer and the identity as subject", async () => {
    const { token } = await mintLivekitCallToken(CREDS, { room: "r", identity: "user-9", metadata: META });
    const payload = decode(token);
    expect(payload.iss).toBe("APtestkey123");
    expect(payload.sub).toBe("user-9");
    expect(payload.name).toBeUndefined();
  });

  it("carries the display name when given", async () => {
    const { token } = await mintLivekitCallToken(CREDS, { room: "r", identity: "u", name: "Hamza", metadata: META });
    expect(decode(token).name).toBe("Hamza");
  });

  it("expires thirty minutes after issue (short-lived join token)", async () => {
    const before = Math.floor(Date.now() / 1000);
    const { token } = await mintLivekitCallToken(CREDS, { room: "r", identity: "u", metadata: META });
    const payload = decode(token);
    expect(payload.exp - payload.nbf).toBe(1800);
    expect(payload.nbf).toBeGreaterThanOrEqual(before - 5);
    expect(payload.nbf).toBeLessThanOrEqual(before + 60);
  });

  it("grants room join, publish and subscribe for exactly the requested room", async () => {
    const { token } = await mintLivekitCallToken(CREDS, { room: "call-xyz", identity: "u", metadata: META });
    expect(decode(token).video).toEqual({ roomJoin: true, room: "call-xyz", canPublish: true, canSubscribe: true, canPublishData: true });
  });

  it("embeds the ceyo voice agent dispatch with the metadata as JSON", async () => {
    const { token } = await mintLivekitCallToken(CREDS, { room: "r", identity: "u", metadata: META });
    const agents = decode(token).roomConfig.agents;
    expect(agents).toHaveLength(1);
    expect(agents[0].agentName).toBe("ceyo-voice-agent");
    expect(JSON.parse(agents[0].metadata)).toEqual(META);
  });

  it.each([
    ["call-a", "user-a", "en"],
    ["call-b", "user-b", "ar"],
    ["room_with-dash.1", "u_2", "fr"],
  ])("mints distinct tokens per room/identity/language (%s, %s, %s)", async (room, identity, language) => {
    const meta = { ...META, language };
    const out = await mintLivekitCallToken(CREDS, { room, identity, metadata: meta });
    expect(out.room).toBe(room);
    const payload = decode(out.token);
    expect(payload.sub).toBe(identity);
    expect(payload.video.room).toBe(room);
    expect(JSON.parse(payload.roomConfig.agents[0].metadata).language).toBe(language);
  });

  it.each([
    [{ agentName: "", agentPrompt: "", reason: "", voiceId: "", language: "en" }],
    [{ agentName: "A".repeat(100), agentPrompt: "p", reason: "r", voiceId: "v", language: "de" }],
  ])("round-trips metadata through the dispatch: %j", async (metadata) => {
    const { token } = await mintLivekitCallToken(CREDS, { room: "r", identity: "u", metadata });
    expect(JSON.parse(decode(token).roomConfig.agents[0].metadata)).toEqual(metadata);
  });

  it("mints different tokens for different secrets", async () => {
    const a = await mintLivekitCallToken(CREDS, { room: "r", identity: "u", metadata: META });
    const b = await mintLivekitCallToken({ ...CREDS, apiSecret: "anothersecretanothersecretanother1" }, { room: "r", identity: "u", metadata: META });
    expect(a.token).not.toBe(b.token);
    expect(decode(a.token).iss).toBe(decode(b.token).iss);
  });

  it("keeps the url from the credentials, not the room", async () => {
    const out = await mintLivekitCallToken({ ...CREDS, url: "wss://other.livekit.cloud" }, { room: "r", identity: "u", metadata: META });
    expect(out.url).toBe("wss://other.livekit.cloud");
  });
});
