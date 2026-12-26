import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { httpsRedirect, SECURITY_CSP } from "./lib/security/httpsRedirect";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

/** Security headers on every response, regardless of hosting platform
 *  (vercel.json headers do not apply on Lovable/Cloudflare hosting). */
function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  if (!headers.has("strict-transport-security"))
    headers.set("strict-transport-security", "max-age=63072000; includeSubDomains; preload");
  if (!headers.has("x-content-type-options")) headers.set("x-content-type-options", "nosniff");
  // Clickjacking: frame-ancestors (not X-Frame-Options, which would break
  // the Lovable editor preview that legitimately frames the app).
  if (!headers.has("content-security-policy")) headers.set("content-security-policy", SECURITY_CSP);
  if (!headers.has("referrer-policy"))
    headers.set("referrer-policy", "strict-origin-when-cross-origin");
  if (!headers.has("permissions-policy"))
    headers.set(
      "permissions-policy",
      'camera=(self), microphone=(self), geolocation=(), payment=(self "https://checkout.kashier.io" "https://checkout.dodopayments.com")',
    );
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** Real health endpoint (previously /api/health fell through to the SPA
 *  shell and returned 200 HTML). Liveness only: no dependency checks, no
 *  secrets, never cached. */
export function healthResponse(request: Request): Response | null {
  let pathname: string;
  try { pathname = new URL(request.url).pathname; } catch { return null; }
  if (pathname !== "/api/health") return null;
  if (request.method !== "GET" && request.method !== "HEAD")
    return new Response(JSON.stringify({ ok: false, error: "method_not_allowed" }), {
      status: 405,
      headers: { "content-type": "application/json", "cache-control": "no-store", allow: "GET, HEAD" },
    });
  return new Response(
    request.method === "HEAD" ? null : JSON.stringify({ ok: true, service: "ceyo", time: new Date().toISOString() }),
    { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } },
  );
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const https = httpsRedirect(request);
      if (https) return withSecurityHeaders(https);
      const health = healthResponse(request);
      if (health) return withSecurityHeaders(health);
      const seo = await import("./lib/seo/hostRouting.server");
      const landing = await seo.landingHostResponse(request);
      if (landing) return withSecurityHeaders(landing);
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return withSecurityHeaders(seo.withRobotsTag(request, await normalizeCatastrophicSsrResponse(response)));
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
