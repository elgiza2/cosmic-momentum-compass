import { afterEach, describe, expect, it, vi } from "vitest";
import { cerebrasRequest, isModelError, retryAfterSeconds } from "./agentLoop.server";
import type { CerebrasKey } from "@/lib/keys/cerebrasKey";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const coa: CerebrasKey = { id: "env-coarena", table: "env", api_key: "coa", failure_count: 0, provider: "coarena" };
const compat = (name: string): CerebrasKey => ({ id: `env-${name}`, table: "env", api_key: name, failure_count: 0, provider: "compat", name, url: `https://${name}.test/chat`, models: [`${name}-1`, `${name}-2`] });
const body = JSON.stringify({ model: "qwen-3.8-27b", messages: [{ role: "user", content: "hi" }], stream: true, reasoning_effort: "medium" });

describe("provider fallback audit", () => {
  it("a 403 key rotates to the next key instead of killing the reply", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response("forbidden", { status: 403 }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    const res = await cerebrasRequest(["bad", "good"], body, new AbortController().signal);
    expect(res.status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("a rejected CoArena key skips its remaining models", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response("bad key", { status: 401 }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    const res = await cerebrasRequest([compat("gemini"), "csk"], body, new AbortController().signal);
    expect(res.status).toBe(200);
    expect(fetcher.mock.calls.map((c) => c[0])).toEqual(["https://gemini.test/chat", "https://api.cerebras.ai/v1/chat/completions"]);
  });

  it("a model-shaped 400 advances the CoArena model chain", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: "model_not_found", message: "model gpt-6-luna does not exist" } }), { status: 400 }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    const res = await cerebrasRequest([coa], body, new AbortController().signal, 0, false, ["gpt-6-luna", "gemini-3-8-flash"]);
    expect(res.status).toBe(200);
    expect(fetcher.mock.calls.map((c) => JSON.parse(c[1].body).model)).toEqual(["gpt-6-luna", "gemini-3-8-flash"]);
  });

  it("a request-shaped 400 does not advance models or rotate keys", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("System message must be at the beginning", { status: 400 }));
    vi.stubGlobal("fetch", fetcher);
    const res = await cerebrasRequest([coa, "csk"], body, new AbortController().signal, 0, false, ["gpt-6-luna", "gemini-3-8-flash"]);
    // CoArena 400 falls through to Cerebras once; the same request error there ends it.
    expect(res.status).toBe(400);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("an unknown Cerebras model falls back to the second served model", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "model qwen-3.8-27b not found" } }), { status: 404 }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    const res = await cerebrasRequest(["csk"], body, new AbortController().signal);
    expect(res.status).toBe(200);
    expect(fetcher.mock.calls.map((c) => JSON.parse(c[1].body).model)).toEqual(["qwen-3.8-27b", "gpt-oss-120b"]);
  });

  it("strips reasoning_effort for Mistral/GitHub compat providers only", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    await cerebrasRequest([compat("mistral")], body, new AbortController().signal);
    expect(JSON.parse(fetcher.mock.calls[0][1].body).reasoning_effort).toBeUndefined();
    await cerebrasRequest([compat("gemini")], body, new AbortController().signal);
    expect(JSON.parse(fetcher.mock.calls[1][1].body).reasoning_effort).toBe("medium");
  });

  it("classifies model errors and Retry-After dates", () => {
    expect(isModelError(400, "model_not_found")).toBe(true);
    expect(isModelError(400, "System message must be at the beginning")).toBe(false);
    expect(isModelError(500, "model_not_found")).toBe(false);
    expect(retryAfterSeconds("45")).toBe(45);
    expect(retryAfterSeconds(new Date(Date.now() + 90_000).toUTCString())).toBeGreaterThan(80);
    expect(retryAfterSeconds("nonsense")).toBeUndefined();
  });
});
