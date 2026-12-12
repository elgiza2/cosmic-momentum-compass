import { createFileRoute } from "@tanstack/react-router";
const noStore = { "Cache-Control": "no-store" };
async function handle(request: Request) {
  try {
    const { pollCommands } = await import("@/lib/ceyo/desktop.server");
    return Response.json(await pollCommands(request), { headers: noStore });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Unauthorized" }, { status: 401, headers: noStore });
  }
}
export const Route = createFileRoute("/api/desktop/commands")({ server: { handlers: { GET: ({ request }) => handle(request) } } });
