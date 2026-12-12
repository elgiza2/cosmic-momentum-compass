import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
const noStore = { "Cache-Control": "no-store" };
async function handle(request: Request) {
  const parsed = z.object({
    command_id: z.string().uuid(), ok: z.boolean(),
    result: z.unknown().optional(), error: z.string().max(500).optional(),
  }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid result" }, { status: 400, headers: noStore });
  try {
    const { postResult } = await import("@/lib/ceyo/desktop.server");
    return Response.json(await postResult(request, parsed.data), { headers: noStore });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 400, headers: noStore });
  }
}
export const Route = createFileRoute("/api/desktop/results")({ server: { handlers: { POST: ({ request }) => handle(request) } } });
