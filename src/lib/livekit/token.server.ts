/** LiveKit token minting + room checks. Keys stay server-side; the browser
 *  only ever receives the short-lived join token minted here. */
import { AccessToken, RoomAgentDispatch, RoomConfiguration, RoomServiceClient } from "livekit-server-sdk";
import type { LivekitCredentials } from "./credentials.server";
import { CALL_TOKEN_TTL, LIVEKIT_AGENT_NAME, MAX_CALL_SECONDS, type LivekitCallMetadata } from "./session";

export type LivekitCallToken = { token: string; url: string; room: string };

export async function mintLivekitCallToken(
  creds: LivekitCredentials,
  input: { room: string; identity: string; name?: string; metadata: LivekitCallMetadata },
): Promise<LivekitCallToken> {
  const token = new AccessToken(creds.apiKey, creds.apiSecret, {
    identity: input.identity,
    name: input.name,
    ttl: CALL_TOKEN_TTL,
  });
  token.addGrant({ roomJoin: true, room: input.room, canPublish: true, canSubscribe: true, canPublishData: true });
  token.roomConfig = new RoomConfiguration({
    // One user + the voice agent. Empty/departure timeouts close ghost
    // rooms quickly; the worker enforces the max call length itself.
    maxParticipants: 2,
    emptyTimeout: 120,
    departureTimeout: 60,
    agents: [
      new RoomAgentDispatch({
        agentName: LIVEKIT_AGENT_NAME,
        metadata: JSON.stringify(input.metadata),
      }),
    ],
  });
  return { token: await token.toJwt(), url: creds.url, room: input.room };
}

/** Room name for a call: user-scoped prefix so concurrency can be checked. */
export function callRoomName(userId: string, callId: string): string {
  return `ceyo-call-${userId.slice(0, 8)}-${callId.slice(0, 8)}`;
}

export function callRoomPrefix(userId: string): string {
  return `ceyo-call-${userId.slice(0, 8)}-`;
}

/**
 * Count the user's currently-live call rooms via LiveKit's RoomService.
 * Returns null when the check itself fails (caller decides; a failed check
 * must not silently claim "no call" nor block every call forever).
 */
export async function countActiveCallRooms(
  creds: LivekitCredentials,
  userId: string,
  deps: { listRooms?: () => Promise<Array<{ name: string; numParticipants?: number }>> } = {},
): Promise<number | null> {
  try {
    const rooms = deps.listRooms
      ? await deps.listRooms()
      : await new RoomServiceClient(creds.url.replace(/^wss:/, "https:"), creds.apiKey, creds.apiSecret).listRooms();
    const prefix = callRoomPrefix(userId);
    return rooms.filter((r) => r.name.startsWith(prefix) && (r.numParticipants ?? 0) > 0).length;
  } catch {
    return null;
  }
}

export { MAX_CALL_SECONDS };
