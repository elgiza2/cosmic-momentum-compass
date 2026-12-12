import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

/** Settings UI for Ceyo Desktop (authenticated user only). */
export const desktopCreatePairingCode = createServerFn({ method: "POST" }).handler(async () => {
  const { authenticate } = await import("./auth.server");
  const { createPairingCode } = await import("./desktop.server");
  const { userId } = await authenticate(getRequest());
  return createPairingCode(userId);
});
export const desktopListDevices = createServerFn({ method: "POST" }).handler(async () => {
  const { authenticate } = await import("./auth.server");
  const { listDevices } = await import("./desktop.server");
  const { userId } = await authenticate(getRequest());
  return { devices: await listDevices(userId) };
});
export const desktopRevokeDevice = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ deviceId: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    const { authenticate } = await import("./auth.server");
    const { revokeDevice } = await import("./desktop.server");
    const { userId } = await authenticate(getRequest());
    return revokeDevice(userId, data.deviceId);
  });
