import { createFileRoute } from "@tanstack/react-router";

// English is the site default and lives at "/" — /en is a duplicate of
// the home page, so it permanently redirects there (canonical "/") and
// is kept out of the sitemap. Query string (ref/UTM) is preserved.
export const Route = createFileRoute("/en/")({
  server: { handlers: { GET: ({ request }) => {
    const url = new URL(request.url);
    return Response.redirect(`https://ceyo.si/${url.search}`, 301);
  } } },
});
