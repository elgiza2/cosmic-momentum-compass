import { createFileRoute } from "@tanstack/react-router";

// /refund is the canonical refund policy page; this alias permanently redirects to it.
export const Route = createFileRoute("/refund-policy")({
  server: { handlers: { GET: ({ request }) => {
    const url = new URL(request.url);
    return Response.redirect(`https://ceyo.si/refund${url.search}`, 301);
  } } },
});
