import { createFileRoute } from "@tanstack/react-router";

// Same-origin relay to the public Supabase API for browsers whose network blocks *.supabase.co.
// It only forwards public API paths; the caller's own apikey/bearer decide what Supabase allows.
const ALLOWED = /^(auth|rest|storage|functions)\/v1\//;
const DROP = new Set(["host", "cookie", "connection", "content-length", "accept-encoding", "origin", "referer"]);

async function relay({ request, params }: { request: Request; params: { _splat?: string } }) {
  const path = params._splat || "";
  if (!ALLOWED.test(path)) return new Response("Not found", { status: 404 });
  // Public project URL (already in the browser bundle): the relay must keep
  // working on hosts where only the browser VITE_* vars were configured,
  // otherwise browsers that once fell back to the relay stay broken forever.
  const base = ((process.env["SUPABASE_URL"] || process.env["CEYO_SUPABASE_URL"]) || "https://kcrssdgsefhpzoidlhhm.supabase.co").replace(/\/+$/, "");
  const target = `${base}/${path}${new URL(request.url).search}`;
  const headers = new Headers();
  request.headers.forEach((v, k) => { if (!DROP.has(k.toLowerCase()) && !k.toLowerCase().startsWith("cf-") && !k.toLowerCase().startsWith("x-forwarded")) headers.set(k, v); });
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const res = await fetch(target, { method: request.method, headers, body: hasBody ? await request.arrayBuffer() : undefined, redirect: "manual" });
  const out = new Headers(res.headers);
  out.delete("content-encoding"); out.delete("content-length"); out.delete("set-cookie");
  out.set("cache-control", "no-store");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
}

export const Route = createFileRoute("/api/sb/$")({ server: { handlers: {
  GET: relay, POST: relay, PUT: relay, PATCH: relay, DELETE: relay, HEAD: relay, OPTIONS: relay,
} } });
