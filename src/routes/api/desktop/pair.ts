import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
const noStore = { "Cache-Control": "no-store" };
async function handle(request: Request) {
  const parsed = z.object({
    code: z.string().min(6).max(12), name: z.string().max(80).default("Computer"),
    os: z.string().max(40).optional(), agent_version: z.string().max(40).optional(),
  }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid pairing request" }, { status: 400, headers: noStore });
  try {
    const { pairDevice } = await import("@/lib/ceyo/desktop.server");
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    return Response.json(await pairDevice(
      { code: parsed.data.code, name: parsed.data.name, os: parsed.data.os, agentVersion: parsed.data.agent_version }, ip,
    ), { headers: noStore });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Pairing failed" }, { status: 400, headers: noStore });
  }
}
export const Route = createFileRoute("/api/desktop/pair")({ server: { handlers: { POST: ({ request }) => handle(request) } } });
