import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { handlersOf } from "./testHelpers";

import { Route } from "./sb.$";

const relay = (method: string, splat: string, headers?: Record<string, string>, body?: string) => {
  const url = `https://x/api/sb/${splat}`;
  const init: RequestInit = { method, headers };
  if (body !== undefined && method !== "GET" && method !== "HEAD") init.body = body;
  return handlersOf(Route)[method]({
    request: new Request(url, init),
    params: { _splat: splat },
  });
};

describe("relay /api/sb/$", () => {
  const UPSTREAM = "https://backend.supabase.co";
  const OLD_ENV = process.env.SUPABASE_URL;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SUPABASE_URL = UPSTREAM;
    vi.stubGlobal("fetch", vi.fn());
    vi.mocked(fetch).mockResolvedValue(new Response('{"ok":true}', {
      status: 200,
      headers: { "content-type": "application/json", "set-cookie": "x=1", "content-encoding": "gzip" },
    }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env.SUPABASE_URL = OLD_ENV;
  });

  it.each([
    ["auth/v1/token", "GET"],
    ["rest/v1/bots", "POST"],
    ["storage/v1/object/public/a.png", "PUT"],
    ["functions/v1/hello", "PATCH"],
    ["auth/v1/user", "DELETE"],
    ["rest/v1/x", "HEAD"],
    ["rest/v1/x", "OPTIONS"],
  ])("forwards %s %s to the supabase backend", async (splat, method) => {
    const res = await relay(method, splat, { "x-custom": "1" }, method === "GET" ? undefined : "{}");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const [target, init] = vi.mocked(fetch).mock.calls[0];
    expect(target).toBe(`${UPSTREAM}/${splat}`);
    expect(init.method).toBe(method);
    expect((init.headers as Headers).get("x-custom")).toBe("1");
  });

  it.each([
    ["", "GET"],
    ["graphql/v1", "GET"],
    ["auth/v2/token", "GET"],
    ["realtime/v1", "GET"],
    ["evil", "GET"],
    ["auth", "GET"],
  ])("returns 404 for a disallowed path: %s", async (splat) => {
    const res = await relay("GET", splat);
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("Not found");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("falls back to the public project URL when SUPABASE_URL is not set", async () => {
    delete process.env.SUPABASE_URL;
    const res = await relay("GET", "rest/v1/bots");
    expect(res.status).toBe(200);
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe("https://kcrssdgsefhpzoidlhhm.supabase.co/rest/v1/bots");
  });

  it("keeps the query string when forwarding", async () => {
    const res = await handlersOf(Route).GET({
      request: new Request("https://x/api/sb/rest/v1/bots?select=*&id=eq.1"),
      params: { _splat: "rest/v1/bots" },
    });
    expect(res.status).toBe(200);
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe(`${UPSTREAM}/rest/v1/bots?select=*&id=eq.1`);
  });

  it("drops hop-by-hop and tracking headers", async () => {
    await relay("GET", "rest/v1/bots", {
      host: "x",
      cookie: "session=1",
      connection: "keep-alive",
      "content-length": "5",
      "accept-encoding": "gzip",
      origin: "https://evil.test",
      referer: "https://evil.test/",
      "cf-ray": "abc",
      "x-forwarded-for": "1.2.3.4",
      authorization: "Bearer token",
      apikey: "key-1",
    });
    const sent = vi.mocked(fetch).mock.calls[0][1].headers as Headers;
    for (const dropped of ["host", "cookie", "connection", "content-length", "accept-encoding", "origin", "referer", "cf-ray", "x-forwarded-for"]) {
      expect(sent.get(dropped), dropped).toBeNull();
    }
    expect(sent.get("authorization")).toBe("Bearer token");
    expect(sent.get("apikey")).toBe("key-1");
  });

  it("does not send a body for GET or HEAD", async () => {
    await relay("GET", "rest/v1/bots");
    expect(vi.mocked(fetch).mock.calls[0][1].body).toBeUndefined();
  });

  it("forwards the body for POST", async () => {
    await relay("POST", "rest/v1/bots", { "content-type": "application/json" }, '{"name":"x"}');
    expect(vi.mocked(fetch).mock.calls[0][1].body).toBeInstanceOf(ArrayBuffer);
    expect(vi.mocked(fetch).mock.calls[0][1].redirect).toBe("manual");
  });

  it("strips set-cookie, content-encoding and content-length from the response and forces no-store", async () => {
    const res = await relay("GET", "rest/v1/bots");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(res.headers.get("content-encoding")).toBeNull();
    expect(res.headers.get("content-length")).toBeNull();
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-type")).toBe("application/json");
  });

  it("keeps the upstream status and status text", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response("nope", { status: 401, statusText: "Unauthorized" }));
    const res = await relay("GET", "auth/v1/user");
    expect(res.status).toBe(401);
    expect(res.statusText).toBe("Unauthorized");
  });
});
