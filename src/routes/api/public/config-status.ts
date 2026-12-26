/**
 * @doc Deployment readiness check endpoint.
 * Public response is only the overall ready boolean; per-setting detail
 * (which secret names are present) stays internal (atomTrace) so the
 * endpoint cannot be used for deployment recon.
 */
import { createFileRoute } from "@tanstack/react-router";
import { configStatus } from "@/lib/configStatus";

export const Route = createFileRoute("/api/public/config-status")({
  server: {
    handlers: {
      GET: async () =>
        new Response(JSON.stringify({ ready: configStatus(process.env).ready }), { status: configStatus(process.env).ready ? 200 : 503,
          headers: { "content-type": "application/json", "cache-control": "no-store" },
        }),
    },
  },
});
