// ceyo-proxy v7 Dec 29: v6 + strong speed for public pages only.
// Apex public marketing HTML (no query) keeps the origin public cache
// policy and is edge-cached; app/web/telegram/API HTML stays no-store
// so a signed-in shell can never go stale. Origin is ceyo.vercel.app only.
// ceyo-proxy v5 Dec 27: v4 + phone-simulator framing.
// Origin CSP shipped frame-ancestors 'none', so app.ceyo.si refused to
// load inside U-Eyes (same-origin frame) and Grigora/ResponsiveTestTool
// (cross-origin frames): "refused to connect". Rewrite ONLY the
// frame-ancestors directive to an allowlist (self + ceyo.si + Lovable +
// the simulators Hamza tests in); every other CSP directive is passed
// through untouched. Never frame-ancestors * on the signed-in app.
// ceyo-proxy v4 Dec 27 superset2: ONE displayed code.
// Live v3 proxied app/web/telegram/apex/www to ceyo.vercel.app while
// PR deployments landed on cosmic-momentum-compass.vercel.app, so
// app.ceyo.si kept serving an older build ("two codes displayed").
// Publish gate: the ORIGIN project below must be the project that
// deploys main (verify /api/health build id on every host), or change
// ORIGIN to the project that does after copying its env. HTML and
// navigations are never edge-cached; hashed assets keep their own
// immutable policy from the origin.
const ORIGIN = "ceyo.vercel.app";
const APEX = "ceyo.si", WWW = "www.ceyo.si", WEB = "web.ceyo.si";
const NOINDEX = "noindex, nofollow";
const FRAME_ANCESTORS = "frame-ancestors 'self' https://ceyo.si https://*.ceyo.si https://*.lovableproject.com https://*.lovable.dev https://www.grigora.co https://grigora.co https://responsivetesttool.com https://www.responsivetesttool.com https://tumutuk.github.io";
function allowSimulatorFraming(headers) {
  // CSP is authoritative; a legacy X-Frame-Options would still block
  // the allowlisted cross-origin simulators, so drop it.
  headers.delete("x-frame-options");
  const csp = headers.get("content-security-policy");
  if (!csp) { headers.set("content-security-policy", FRAME_ANCESTORS); return; }
  headers.set("content-security-policy", /(^|;)\s*frame-ancestors\b[^;]*/.test(csp)
    ? csp.replace(/(^|;)\s*frame-ancestors\b[^;]*/, "$1 " + FRAME_ANCESTORS)
    : csp.replace(/;?\s*$/, "; " + FRAME_ANCESTORS));
}
function redirect(url, method) {
  url.protocol = "https:"; url.port = "";
  return Response.redirect(url.toString(), method === "GET" || method === "HEAD" ? 301 : 308);
}
export default {
  async fetch(request) {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();
    if (host === WWW) { url.hostname = APEX; return redirect(url, request.method); }
    if ((host === APEX || host === WEB) && url.protocol === "http:") return redirect(url, request.method);
    if (host === WEB && url.pathname === "/robots.txt") {
      return new Response("User-agent: *\nDisallow: /\n", { headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": NOINDEX, "cache-control": "no-store" } });
    }
    if (host === WEB && url.pathname === "/sitemap.xml") {
      return new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": NOINDEX, "cache-control": "no-store" } });
    }
    const target = new URL(url.pathname + url.search, "https://" + ORIGIN);
    const headers = new Headers(request.headers);
    headers.set("x-forwarded-host", host);
    // Vercel overwrites x-forwarded-host with its deployment host before
    // the function runs, so the origin also reads this stamp for the
    // visitor's real host (see requestHostOrigin in src/config/domains.ts).
    // Without it, "/" behind the proxy resolves to the deployment host and
    // serves the JS shell instead of the static landing HTML.
    headers.set("x-ceyo-host", host);
    headers.set("x-forwarded-proto", "https");
    const country = request.cf && typeof request.cf.country === "string" ? request.cf.country.toUpperCase() : "";
    if (/^[A-Z]{2}$/.test(country) && country !== "XX") {
      headers.set("cf-ipcountry", country);
      headers.set("x-vercel-ip-country", country);
    } else {
      headers.delete("cf-ipcountry");
      headers.delete("x-vercel-ip-country");
    }
    headers.delete("host");
    const init = { method: request.method, headers, redirect: "manual" };
    if (request.method !== "GET" && request.method !== "HEAD") init.body = request.body;
    // Never serve a stale shell: HTML/API/health always from origin,
    // except apex public marketing pages with no query string (no
    // ref/attribution baked in), which are identical for every visitor.
    const isAsset = /^\/assets\/.+-[\w-]{8,}\.(js|css|woff2?|png|jpe?g|webp|avif|svg)$/.test(url.pathname);
    const publicPage = host === APEX && (request.method === "GET" || request.method === "HEAD") && !url.search &&
      /^\/(pricing|[a-z]{2}(\/pricing)?|countries\/[^/]+|compare(\/[^/]+)?|about|refund|terms|privacy|docs(\/.*)?)?$/.test(url.pathname);
    if (publicPage) init.cf = { cacheEverything: false, cacheTtlByStatus: { "200": 0, "404": 0, "500-599": 0 } };
    else if (!isAsset) init.cf = { cacheTtl: 0, cacheEverything: false };
    const res = await fetch(target.toString(), init);
    const out = new Headers(res.headers);
    allowSimulatorFraming(out);
    out.delete("x-ceyo-origin");
    if (host === WEB) out.set("x-robots-tag", NOINDEX);
    const type = out.get("content-type") || "";
    const originCache = out.get("cache-control") || "";
    const keepPublicCache = false && publicPage && /\bpublic\b/i.test(originCache) && !/\b(private|no-store)\b/i.test(originCache);
    if (!isAsset && !keepPublicCache && (/text\/html/.test(type) || url.pathname.startsWith("/api/"))) {
      out.set("cache-control", "no-store, must-revalidate");
    }
    const loc = out.get("location");
    if (loc) {
      try {
        const l = new URL(loc, target);
        if (l.hostname === ORIGIN) { l.hostname = host; l.protocol = "https:"; l.port = ""; out.set("location", l.toString()); }
      } catch (e) {}
    }
    const cookies = typeof out.getSetCookie === "function" ? out.getSetCookie() : [];
    if (cookies.length) {
      out.delete("set-cookie");
      for (const c of cookies) out.append("set-cookie", c.replace(new RegExp(";\\s*Domain=" + ORIGIN.replace(/\./g, "\\."), "i"), ""));
    }
    if (res.webSocket) return new Response(null, { status: res.status, headers: out, webSocket: res.webSocket });
    const nullBody = [101, 204, 205, 304].includes(res.status);
    const textual = /^(text\/|application\/(json|javascript|xml))/.test(type);
    if (nullBody || !textual || !res.body) {
      return new Response(nullBody ? null : res.body, { status: res.status, statusText: res.statusText, headers: out });
    }
    const body = (await res.text()).split("https://" + ORIGIN).join("https://" + host).split("//" + ORIGIN).join("//" + host);
    out.delete("content-length"); out.delete("content-encoding");
    return new Response(body, { status: res.status, statusText: res.statusText, headers: out });
  },
};
