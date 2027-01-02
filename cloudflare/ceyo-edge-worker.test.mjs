import worker from "./ceyo-edge-worker.js";
let originCalls = [], originReply = () => new Response("<html>ok</html>", { status: 200, headers: { "content-type": "text/html" } });
globalThis.fetch = async (url, init) => { originCalls.push({ url, headers: new Headers(init?.headers), init }); return originReply(); };
const run = (u, init) => worker.fetch(new Request(u, init));
let pass = 0, fail = 0;
const eq = (n, g, w) => { if (g === w) pass++; else { fail++; console.log(`FAIL ${n}: got ${g} want ${w}`); } };
// www one hop, both schemes, path+query, port stripped
let r = await run("http://www.ceyo.si/pricing?x=1");
eq("www http one-hop", r.headers.get("location"), "https://ceyo.si/pricing?x=1"); eq("www status", r.status, 301);
r = await run("https://www.ceyo.si/docs"); eq("www https", r.headers.get("location"), "https://ceyo.si/docs");
r = await run("http://www.ceyo.si:80/pricing"); eq("www port stripped", r.headers.get("location"), "https://ceyo.si/pricing");
// http -> https apex + web
r = await run("http://ceyo.si/pricing"); eq("apex http->https", r.headers.get("location"), "https://ceyo.si/pricing");
r = await run("http://web.ceyo.si/chat"); eq("web http->https", r.headers.get("location"), "https://web.ceyo.si/chat");
// non-GET keeps method/body semantics via 308
r = await run("http://ceyo.si/api/x", { method: "POST", body: "{}" });
eq("POST http 308", r.status, 308); eq("POST location", r.headers.get("location"), "https://ceyo.si/api/x");
r = await run("https://www.ceyo.si/api/x", { method: "POST", body: "{}" }); eq("www POST 308", r.status, 308);
// web noindex + forwarded headers (spoof overwritten)
originCalls = []; r = await run("https://web.ceyo.si/", { headers: { "x-forwarded-host": "evil.example", "x-ceyo-host": "evil.example", "x-forwarded-proto": "http" } });
eq("web noindex", r.headers.get("x-robots-tag"), "noindex, nofollow");
eq("web xfh overwritten", originCalls[0].headers.get("x-forwarded-host"), "web.ceyo.si");
eq("web xfp", originCalls[0].headers.get("x-forwarded-proto"), "https");
eq("web x-ceyo-host overwritten", originCalls[0].headers.get("x-ceyo-host"), "web.ceyo.si");
r = await run("https://web.ceyo.si/robots.txt");
eq("web robots disallow", (await r.text()).trim(), "User-agent: *\nDisallow: /");
eq("web robots noindex", r.headers.get("x-robots-tag"), "noindex, nofollow");
r = await run("https://web.ceyo.si/sitemap.xml"); eq("web sitemap 404", r.status, 404);
// web null-body status does not throw, still noindex
originReply = () => new Response(null, { status: 204 });
r = await run("https://web.ceyo.si/api/ping"); eq("web 204 passthrough", r.status, 204);
eq("web 204 noindex", r.headers.get("x-robots-tag"), "noindex, nofollow");
originReply = () => new Response("<html>ok</html>", { status: 200, headers: { "content-type": "text/html" } });
// apex passthrough: no noindex added, forwarded host set
originCalls = []; r = await run("https://ceyo.si/pricing");
eq("apex status", r.status, 200); eq("apex no noindex", r.headers.get("x-robots-tag"), null);
eq("apex xfh", originCalls[0].headers.get("x-forwarded-host"), "ceyo.si");
eq("apex x-ceyo-host", originCalls[0].headers.get("x-ceyo-host"), "ceyo.si");
// apex robots/sitemap untouched (origin serves them)
originCalls = []; r = await run("https://ceyo.si/robots.txt");
eq("apex robots reaches origin", originCalls.length, 1);
// unknown host (route added too broadly) untouched
originCalls = []; r = await run("https://frontdesk.ceyo.si/");
eq("other host xfh set", originCalls[0].headers.get("x-forwarded-host"), "frontdesk.ceyo.si");
eq("other host no noindex", r.headers.get("x-robots-tag"), null);

// v7 public cache: apex pricing keeps origin public policy; web stays no-store
originReply = () => new Response("<html>ok</html>", { status: 200, headers: { "content-type": "text/html", "cache-control": "public, max-age=300, s-maxage=3600" } });
r = await run("https://ceyo.si/pricing");
eq("apex pricing keeps public cache", r.headers.get("cache-control"), "public, max-age=300, s-maxage=3600");
r = await run("https://ceyo.si/pricing?ref=abc");
eq("apex pricing with query no-store", r.headers.get("cache-control"), "no-store, must-revalidate");
r = await run("https://web.ceyo.si/");
eq("web html no-store", r.headers.get("cache-control"), "no-store, must-revalidate");
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
