import { afterEach, describe, expect, it, vi } from "vitest";
import { CHAT_MODEL, chatModelResponse } from "./chatModel.server";

vi.mock("./cerebrasCompletion.server", () => ({
  requestCerebrasChatCompletion: vi.fn(async () => new Response("ok", { status: 200 })),
}));

const request = async () => (await import("./cerebrasCompletion.server")).requestCerebrasChatCompletion as unknown as ReturnType<typeof vi.fn>;

describe("CHAT_MODEL", () => {
  it("is the shared Cerebras text model", () => {
    expect(typeof CHAT_MODEL).toBe("string");
    expect(CHAT_MODEL.length).toBeGreaterThan(0);
  });
});

describe("chatModelResponse", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });
  const signal = new AbortController().signal;
  it("normalizes messages and tools and forwards them with stream + medium reasoning", async () => {
    const messages = [
      { role: "system", content: "Be nice." },
      { role: "user", content: "hi" },
      { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "web_search", arguments: "{}" } }] },
      { role: "tool", content: "result", tool_call_id: "c1" },
    ];
    const tools = [{ type: "function", function: { name: "web_search", description: "Search", parameters: { type: "object", properties: {} } } }];
    const res = await chatModelResponse(messages, tools, signal);
    expect(res.status).toBe(200);
    const fn = await request();
    expect(fn).toHaveBeenCalledTimes(1);
    const [body, passedSignal, models, fallback] = fn.mock.calls[0];
    expect(passedSignal).toBe(signal);
    expect(models).toBeUndefined();
    expect(fallback).toBe(false);
    expect(body.stream).toBe(true);
    expect(body.reasoning_effort).toBe("medium");
    expect(body.messages).toEqual([
      { role: "system", content: "Be nice." },
      { role: "user", content: "hi" },
      { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "web_search", arguments: "{}" } }] },
      { role: "tool", content: "result", tool_call_id: "c1" },
    ]);
    expect(body.tools).toEqual([{ type: "function", function: { name: "web_search", description: "Search", parameters: { type: "object", properties: {} } } }]);
  });
  it("passes coarena models and fallbackOnly through", async () => {
    await chatModelResponse([{ role: "user", content: "hi" }], [], signal, ["m1"], true);
    const fn = await request();
    expect(fn.mock.calls[0][2]).toEqual(["m1"]);
    expect(fn.mock.calls[0][3]).toBe(true);
  });
  it("defaults assistant content to null and tool arguments to {}", async () => {
    await chatModelResponse(
      [{ role: "assistant", tool_calls: [{ id: "c1", type: "function", function: { name: "x", arguments: "" } }] }],
      [],
      signal,
    );
    const fn = await request();
    const body = fn.mock.calls[0][0];
    expect(body.messages[0]).toEqual({
      role: "assistant",
      content: null,
      tool_calls: [{ id: "c1", type: "function", function: { name: "x", arguments: "" } }],
    });
  });
  it("accepts a user message with content parts", async () => {
    const parts = [{ type: "text", text: "hello" }, { type: "image_url", image_url: { url: "https://x/y.png" } }];
    await chatModelResponse([{ role: "user", content: parts }], [], signal);
    const fn = await request();
    expect(fn.mock.calls[0][0].messages[0].content).toEqual(parts);
  });
  it("coerces an unknown role instead of killing the reply", async () => {
    await expect(chatModelResponse([{ role: "admin", content: "hi" }], [], signal)).resolves.toBeInstanceOf(Response);
  });
  it("coerces a message with the wrong content type", async () => {
    await expect(chatModelResponse([{ role: "user", content: 42 }], [], signal)).resolves.toBeInstanceOf(Response);
  });
  it("accepts more than 8 user content parts", async () => {
    const parts = Array.from({ length: 9 }, (_, i) => ({ type: "text", text: String(i) }));
    await expect(chatModelResponse([{ role: "user", content: parts }], [], signal)).resolves.toBeInstanceOf(Response);
  });
  it("drops a tool with a non-function type", async () => {
    await expect(
      chatModelResponse([{ role: "user", content: "hi" }], [{ type: "custom", function: { name: "x" } }], signal),
    ).resolves.toBeInstanceOf(Response);
  });
  it("drops a tool call without a function name", async () => {
    await expect(
      chatModelResponse(
        [{ role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { arguments: "{}" } }] }],
        [],
        signal,
      ),
    ).resolves.toBeInstanceOf(Response);
  });
  it("coerces a tool message without a tool_call_id", async () => {
    await expect(chatModelResponse([{ role: "tool", content: "x" }], [], signal)).resolves.toBeInstanceOf(Response);
  });
});
