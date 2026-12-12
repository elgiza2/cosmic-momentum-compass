import { afterEach, describe, expect, it, vi } from "vitest";
import { runAgentLoop } from "./agentLoop.server";
function reply(delta: object) { return new Response(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`); }
describe("steerable execution", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  it.each(["login", "show_user"])("pauses after %s without text or executing the next tool", async (action) => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const handoff = JSON.stringify({ type: "ceyo.widget", widget: "browser_handoff", handoff: "ceyo.browser_login" });
    const browserRun = vi.fn(async () => handoff);
    const nextRun = vi.fn(async () => "must not execute");
    const fetcher = vi.fn().mockResolvedValue(reply({ tool_calls: [
      { index: 0, id: "login", function: { name: "browser", arguments: JSON.stringify({ action }) } },
      { index: 1, id: "next", function: { name: "next_tool", arguments: "{}" } },
    ] }));
    vi.stubGlobal("fetch", fetcher);
    const events: Record<string, unknown>[] = [];
    const result = await runAgentLoop("Partner", [{ role: "user", content: "Open sign-in" }], (event) => events.push(event), new AbortController().signal, async () => [], {
      maxSteps: 1,
      extras: [
        { name: "browser", def: { type: "function", function: { name: "browser", parameters: { type: "object", properties: {} } } }, run: browserRun },
        { name: "next_tool", def: { type: "function", function: { name: "next_tool", parameters: { type: "object", properties: {} } } }, run: nextRun },
      ],
    });
    expect(result).toBe("");
    expect(browserRun).toHaveBeenCalledWith({ action });
    expect(nextRun).not.toHaveBeenCalled();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(events.some((event) => event.type === "agent.tool_result" && (event.part as Record<string, unknown>)?.result === handoff)).toBe(true);
  });
  it("does not mark step exhaustion as completion", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ content: "Starting", tool_calls: [{ index: 0, id: "c", function: { name: "test_tool", arguments: "{}" } }] })));
    await expect(runAgentLoop("Partner", [], () => {}, new AbortController().signal, async () => [], { maxSteps: 1, extras: [{ name: "test_tool", def: {}, run: async () => "done" }] })).rejects.toThrow("say \"continue\"");
  });
  it("rejects an empty final response even after successful tools", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const fetcher = vi.fn().mockImplementation(async () => reply({}));
    vi.stubGlobal("fetch", fetcher);
    await expect(runAgentLoop("Partner", [], () => {}, new AbortController().signal)).rejects.toThrow("did not complete");
    // The empty final step is retried exactly once, and the retry offers no tools.
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetcher.mock.calls[1][1].body).tools).toBeUndefined();
  });
  it("recovers when the provider rejects the tool schema (400) by degrading tools", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "invalid tool schema" }), { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "invalid tool schema" }), { status: 400 }))
      .mockResolvedValueOnce(reply({ content: "Still here." }));
    vi.stubGlobal("fetch", fetcher);
    await expect(runAgentLoop("Partner", [{ role: "user", content: "hi" }], () => {}, new AbortController().signal, async () => [], {
      extras: [{ name: "show_card", def: { type: "function", function: { name: "show_card", parameters: { type: "object", properties: {} } } }, run: async () => "ok" }],
    })).resolves.toBe("Still here.");
    const bodies = fetcher.mock.calls.map((c: any) => JSON.parse(c[1].body));
    expect(bodies[0].tools.length).toBeGreaterThan(4);
    expect(bodies[1].tools.length).toBe(4);
    expect(bodies[2].tools).toBeUndefined();
  });
  it("recovers when the retry of an empty final step answers", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const fetcher = vi.fn().mockResolvedValueOnce(reply({})).mockResolvedValueOnce(reply({ content: "Here is the answer." }));
    vi.stubGlobal("fetch", fetcher);
    await expect(runAgentLoop("Partner", [{ role: "user", content: "hi" }], () => {}, new AbortController().signal)).resolves.toBe("Here is the answer.");
  });
  it("does not execute a stale command when the user asks to stop", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const run = vi.fn(async () => "created");
    const fetcher = vi.fn().mockResolvedValueOnce(reply({ tool_calls: [{ index: 0, id: "call-1", function: { name: "create_bot", arguments: "{}" } }] })).mockResolvedValueOnce(reply({ content: "Stopped." }));
    vi.stubGlobal("fetch", fetcher);
    const poll = vi.fn().mockResolvedValueOnce(["Stop, don't create anything"]).mockResolvedValue([]);
    const result = await runAgentLoop("Partner", [{ role: "user", content: "Create a bot" }], () => {}, new AbortController().signal, poll, { extras: [{ name: "create_bot", def: { type: "function", function: { name: "create_bot", parameters: { type: "object", properties: {} } } }, run }] });
    expect(run).not.toHaveBeenCalled();
    expect(result).toBe("Stopped.");
    const request = JSON.parse(fetcher.mock.calls[1][1].body);
    expect(request.messages.filter((m: any) => m.content === "Stop, don't create anything")).toHaveLength(1);
  });
  it("refreshes Arabic reply context when the user changes language mid-run", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const fetcher = vi.fn().mockResolvedValueOnce(reply({ content: "Hello." })).mockResolvedValueOnce(reply({ content: "أهلاً يا صاحبي" }));
    vi.stubGlobal("fetch", fetcher);
    const poll = vi.fn().mockResolvedValueOnce(["كلمني بالمصري يا صاحبي"]).mockResolvedValue([]);
    await runAgentLoop("Reply in English", [{ role: "user", content: "Hello" }], () => {}, new AbortController().signal, poll);
    const request = JSON.parse(fetcher.mock.calls[1][1].body);
    // Internally the fixed prefix is pinned and the reply-language suffix is
    // rewritten per step; on the wire normalizeProviderBody merges all
    // system messages into ONE leading system message (providers 400 on a
    // system message anywhere else), fixed prefix first.
    expect(request.messages.filter((m: any) => m.role === "system")).toHaveLength(1);
    expect(request.messages[0].content.startsWith("Reply in English")).toBe(true);
    expect(request.messages[0].content).toContain("MUST be Arabic, not English");
    expect(request.messages[0].content).toContain("كلمني بالمصري يا صاحبي");
  });
});
describe("ask/plan/give-up gates (items 1, 2, 6)", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  const toolDef = (name: string) => ({ type: "function", function: { name, parameters: { type: "object", properties: {} } } });
  const call = (id: string, name: string, args: object) => reply({ tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] });

  it("rejects a technical ask_user once without showing a card, then continues", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const askRun = vi.fn(async () => "Question shown.");
    const fetcher = vi.fn()
      .mockResolvedValueOnce(call("a1", "ask_user", { question: "Please provide the chat_id so I can call getUpdates.", options: ["x"] }))
      .mockResolvedValueOnce(reply({ content: "Found it myself and finished." }));
    vi.stubGlobal("fetch", fetcher);
    const events: Record<string, unknown>[] = [];
    const result = await runAgentLoop("Partner", [{ role: "user", content: "the telegram thing" }], (e) => events.push(e), new AbortController().signal, async () => [], {
      extras: [{ name: "ask_user", def: toolDef("ask_user"), run: askRun }],
    });
    expect(askRun).not.toHaveBeenCalled();
    expect(events.some((e) => (e.part as any)?.tool_name === "ask_user")).toBe(false);
    expect(result).toContain("Found it myself");
    const second = JSON.parse(fetcher.mock.calls[1][1].body);
    expect(second.messages.some((m: any) => typeof m.content === "string" && m.content.includes("Not asked: that is a technical detail"))).toBe(true);
  });

  it("forces update_plan before other tools on big work (step 0)", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const searchRun = vi.fn(async () => "results");
    const fetcher = vi.fn()
      .mockResolvedValueOnce(call("s1", "web_search", { query: "shops" }))
      .mockResolvedValueOnce(call("p1", "update_plan", { steps: ["Design", "Pages", "Publish"] }))
      .mockResolvedValueOnce(call("s2", "web_search", { query: "shops" }))
      .mockResolvedValueOnce(reply({ content: "Site is ready." }))
      .mockResolvedValueOnce(reply({ content: "Site is ready." }));
    vi.stubGlobal("fetch", fetcher);
    const events: Record<string, unknown>[] = [];
    const result = await runAgentLoop("Partner", [{ role: "user", content: "Build a website for my shop" }], (e) => events.push(e), new AbortController().signal, async () => [], {
      extras: [{ name: "web_search", def: toolDef("web_search"), run: searchRun }],
    });
    expect(searchRun).toHaveBeenCalledTimes(1);
    expect(events.some((e) => e.type === "agent.plan")).toBe(true);
    expect(result).toContain("Site is ready");
    const second = JSON.parse(fetcher.mock.calls[1][1].body);
    expect(second.messages.some((m: any) => typeof m.content === "string" && m.content.includes("starts with a short plan"))).toBe(true);
  });

  it("sends a give-up final back for a second route after a tool failure", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const readRun = vi.fn(async () => "Price: 10");
    const fetcher = vi.fn()
      .mockResolvedValueOnce(call("b1", "browser", { action: "read", url: "https://example.com" }))
      .mockResolvedValueOnce(reply({ content: "I couldn't complete that, please try again later." }))
      .mockResolvedValueOnce(call("r1", "read_url", { url: "https://example.com" }))
      .mockResolvedValueOnce(reply({ content: "The price is 10." }))
      .mockResolvedValueOnce(reply({ content: "The price is 10." }));
    vi.stubGlobal("fetch", fetcher);
    const result = await runAgentLoop("Partner", [{ role: "user", content: "Check the price" }], () => {}, new AbortController().signal, async () => [], {
      extras: [
        { name: "browser", def: toolDef("browser"), run: async () => { throw new Error("browser down"); } },
        { name: "read_url", def: toolDef("read_url"), run: readRun },
      ],
    });
    expect(readRun).toHaveBeenCalledTimes(1);
    expect(result).toContain("price is 10");
    const third = JSON.parse(fetcher.mock.calls[2][1].body);
    expect(third.messages.some((m: any) => typeof m.content === "string" && m.content.includes("only tried 1 route"))).toBe(true);
    // The browser failure itself carried the mapped alternative route.
    expect(third.messages.some((m: any) => typeof m.content === "string" && m.content.includes("Alternative route"))).toBe(true);
  });

  it("refuses an exact repeat after repeated failures, with an alternative", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const flaky = vi.fn(async () => { throw new Error("nope"); });
    const fetcher = vi.fn()
      .mockResolvedValueOnce(call("f1", "flaky_tool", { x: 1 }))
      .mockResolvedValueOnce(call("f2", "flaky_tool", { x: 1 }))
      .mockResolvedValueOnce(call("f3", "flaky_tool", { x: 1 }))
      .mockResolvedValueOnce(call("f4", "flaky_tool", { x: 1 }))
      .mockResolvedValueOnce(reply({ content: "Here is what I found another way." }))
      .mockResolvedValueOnce(reply({ content: "Here is what I found another way." }));
    vi.stubGlobal("fetch", fetcher);
    const result = await runAgentLoop("Partner", [{ role: "user", content: "Check the thing" }], () => {}, new AbortController().signal, async () => [], {
      extras: [{ name: "flaky_tool", def: toolDef("flaky_tool"), run: flaky }],
    });
    expect(flaky).toHaveBeenCalledTimes(3);
    expect(result).toContain("another way");
    const fifth = JSON.parse(fetcher.mock.calls[4][1].body);
    expect(fifth.messages.some((m: any) => typeof m.content === "string" && m.content.includes("already failed 3 times"))).toBe(true);
  });

  it("steer injection tells the model to update the plan, user words last", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const fetcher = vi.fn()
      .mockResolvedValueOnce(reply({ content: "Working on it." }))
      .mockResolvedValueOnce(reply({ content: "Adjusted." }));
    vi.stubGlobal("fetch", fetcher);
    const poll = vi.fn().mockResolvedValueOnce(["Make it blue instead"]).mockResolvedValue([]);
    await runAgentLoop("Partner", [{ role: "user", content: "Hello" }], () => {}, new AbortController().signal, poll);
    const second = JSON.parse(fetcher.mock.calls[1][1].body);
    const userTexts = second.messages.filter((m: any) => m.role === "user").map((m: any) => m.content);
    expect(userTexts.some((t: string) => t.includes("update_plan now"))).toBe(true);
    expect(userTexts[userTexts.length - 1]).toBe("Make it blue instead");
  });
});
