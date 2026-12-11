import { Suspense, lazy } from "react";
import type { OrbState } from "@/components/agent/AgentOrb";
import type { BotAvatarTypeId } from "./botLooks";

/** bot-avatars (Libraries.dev) plush-fur shapes, lazy-loaded off the main bundle. */
const BotAvatarCanvas = lazy(() =>
  import("bot-avatars").then((m) => ({ default: m.BotAvatar })),
);

export function furStateFor(state: OrbState): "default" | "working" | "sleeping" {
  if (state === "sleeping") return "sleeping";
  if (state === "thinking" || state === "tool" || state === "talking" || state === "awakening") return "working";
  return "default";
}

export function seedFor(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return (Math.abs(h) % 1000) / 1000;
}

export function FurBotAvatar({
  type,
  size,
  state = "idle",
  color,
  seedId,
}: {
  type: BotAvatarTypeId;
  size: number;
  state?: OrbState;
  color?: string;
  seedId: string;
}) {
  return (
    <Suspense fallback={<span style={{ width: size, height: size, display: "inline-block" }} aria-hidden />}>
      <BotAvatarCanvas
        type={type}
        size={size}
        state={furStateFor(state)}
        shading="fabric"
        furLength={1.4}
        furDensity={2}
        furFuzz={1}
        furClumps={0.55}
        color={color}
        seed={seedFor(seedId)}
        interactive={false}
      />
    </Suspense>
  );
}
