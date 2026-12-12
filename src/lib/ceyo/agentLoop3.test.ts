import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CHECKPOINT_SUMMARY_PREFIX,
  CHECKPOINT_TURNS,
  VERIFY_DRAFT_PROMPT,
  maybeCheckpointSummary,
  runAgentLoop,
} from "./agentLoop.server";

const completionMocks = vi.hoisted(() => ({ generateCerebrasChatCompletion: vi.fn() }));
const documentSearchMocks = vi.hoisted(() => ({ searchDocuments: vi.fn() }));
vi.mock("./cerebrasCompletion.server", () => completionMocks);
vi.mock("@/lib/ceyo/documentSearch.server", () => documentSearchMocks);
vi.mock("./usage.server", () => ({ chargeUsage: vi.fn(async () => {}), recordDailyTokens: vi.fn(async () => {}) }));

function reply(delta: object) {
  return new Response(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
}

/** Parsed bodies of the calls that are actually model requests (not pool lookups). */
const modelBodies = (fetcher: any) =>
  fetcher.mock.calls
    .map((c: any[]) => {
      try { return JSON.parse(c[1]?.body); } catch { return null; }
    })
    .filter((b: any) => b && Array.isArray(b.messages));

const testTool = {
  name: "test_tool",
  def: { type: "function", function: { name: "test_tool", parameters: { type: "object", properties: {} } } },
  run: async () => "tool result",
};

describe("pinned system prompt", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("keeps messages[0] identical across steps and rewrites only the variable suffix", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const fetcher = vi.fn()
      .mockResolvedValueOnce(reply({ tool_calls: [{ index: 0, id: "c1", function: { name: "test_tool", arguments: "{}" } }] }))
      .mockResolvedValueOnce(reply({ content: "Done." }));
    vi.stubGlobal("fetch", fetcher);
    const result = await runAgentLoop("Fixed system", [{ role: "user", content: "Do it" }], () => {}, new AbortController().signal, async () => [], {
      maxSteps: 2,
      extras: [testTool],
    });
    expect(result).toBe("Done.");
    const bodies = modelBodies(fetcher);
    expect(bodies).toHaveLength(2);
    // On the wire all system messages merge into one leading message
    // (normalizeProviderBody; providers 400 otherwise), fixed prefix first,
    // per-step variable suffix after it — so only the suffix changes.
    for (const body of bodies) {
      expect(body.messages.filter((m: any) => m.role === "system")).toHaveLength(1);
      expect(body.messages[0].content.startsWith("Fixed system")).toBe(true);
      expect(body.messages[1].role).toBe("user");
    }
    expect(bodies[0].messages[0].content).toContain("Think, act, observe and verify");
    // The last step doubles as the verification step when tools were used.
    expect(bodies[1].messages[0].content).toContain("verify every factual claim");
  });
});

describe("verified summary before the final answer", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("runs one dedicated tool-free verification step after tools, and returns only the verified answer", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const fetcher = vi.fn()
      .mockResolvedValueOnce(reply({ tool_calls: [{ index: 0, id: "c1", function: { name: "test_tool", arguments: "{}" } }] }))
      .mockResolvedValueOnce(reply({ content: "Draft answer here." }))
      .mockResolvedValueOnce(reply({ content: "Verified answer here." }));
    vi.stubGlobal("fetch", fetcher);
    const result = await runAgentLoop("Fixed system", [{ role: "user", content: "Do it" }], () => {}, new AbortController().signal, async () => [], {
      maxSteps: 8,
      extras: [testTool],
    });
    expect(result).toBe("Verified answer here.");
    expect(result).not.toContain("Draft");
    const bodies = modelBodies(fetcher);
    expect(bodies).toHaveLength(3);
    // The verification step carries no tools and the verification instruction.
    expect(bodies[2].tools).toBeUndefined();
    const verifyMsg = bodies[2].messages.find((m: any) => m.role === "user" && m.content === VERIFY_DRAFT_PROMPT);
    expect(verifyMsg).toBeDefined();
    expect(bodies[2].messages.some((m: any) => m.role === "assistant" && m.content === "Draft answer here.")).toBe(true);
  });

  it("skips verification for plain chat with no tools", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const fetcher = vi.fn().mockResolvedValue(reply({ content: "Hello there." }));
    vi.stubGlobal("fetch", fetcher);
    const result = await runAgentLoop("Fixed system", [{ role: "user", content: "Hi" }], () => {}, new AbortController().signal);
    expect(result).toBe("Hello there.");
    expect(modelBodies(fetcher)).toHaveLength(1);
  });
});

describe("maybeCheckpointSummary", () => {
  afterEach(() => { vi.clearAllMocks(); });

  const turns = (n: number) => {
    const messages: { role: string; content: string }[] = [
      { role: "system", content: "Fixed" },
      { role: "system", content: "Variable" },
    ];
    for (let i = 1; i <= n; i++) {
      messages.push({ role: "user", content: `Q${i}` });
      messages.push({ role: "assistant", content: `A${i}` });
    }
    return messages;
  };

  it("replaces turns older than the last 6 with one summary, keeping the system messages (Phase 1 threshold)", async () => {
    completionMocks.generateCerebrasChatCompletion.mockResolvedValueOnce({ choices: [{ message: { content: "Old stuff summary" } }] });
    const messages = turns(20);
    const ok = await maybeCheckpointSummary(messages as never, new AbortController().signal);
    expect(ok).toBe(true);
    expect(completionMocks.generateCerebrasChatCompletion).toHaveBeenCalledTimes(1);
    const [summaryMessages] = completionMocks.generateCerebrasChatCompletion.mock.calls[0];
    const transcript = (summaryMessages as { content: string }[])[1].content;
    expect(transcript).toContain("Q1");
    expect(transcript).not.toContain("Q20");
    expect(messages[0]).toEqual({ role: "system", content: "Fixed" });
    expect(messages[1]).toEqual({ role: "system", content: "Variable" });
    expect(messages[2].role).toBe("system");
    expect(messages[2].content).toContain(CHECKPOINT_SUMMARY_PREFIX);
    expect(messages[2].content).toContain("Old stuff summary");
    expect(messages.filter((m) => m.role === "user").map((m) => m.content)).toEqual(["Q15", "Q16", "Q17", "Q18", "Q19", "Q20"]);
  });

  it(`does nothing at or below ${CHECKPOINT_TURNS} turns`, async () => {
    const messages = turns(CHECKPOINT_TURNS);
    const ok = await maybeCheckpointSummary(messages as never, new AbortController().signal);
    expect(ok).toBe(false);
    expect(completionMocks.generateCerebrasChatCompletion).not.toHaveBeenCalled();
    expect(messages).toHaveLength(2 + CHECKPOINT_TURNS * 2);
  });

  it("leaves history untouched when the summary call fails", async () => {
    completionMocks.generateCerebrasChatCompletion.mockRejectedValueOnce(new Error("boom"));
    const messages = turns(20);
    const before = JSON.stringify(messages);
    const ok = await maybeCheckpointSummary(messages as never, new AbortController().signal);
    expect(ok).toBe(false);
    expect(JSON.stringify(messages)).toBe(before);
  });

  it("rethrows when the signal was aborted", async () => {
    completionMocks.generateCerebrasChatCompletion.mockRejectedValueOnce(new Error("aborted"));
    const ctl = new AbortController();
    ctl.abort();
    await expect(maybeCheckpointSummary(turns(20) as never, ctl.signal)).rejects.toThrow("aborted");
  });

  it("checkpoints a long history inside the loop before the first step", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    completionMocks.generateCerebrasChatCompletion.mockResolvedValueOnce({ choices: [{ message: { content: "SUMMARY TEXT" } }] });
    const history: { role: string; content: string }[] = [];
    for (let i = 1; i <= 20; i++) {
      history.push({ role: "user", content: `Q${i}` });
      history.push({ role: "assistant", content: `A${i}` });
    }
    const fetcher = vi.fn().mockResolvedValue(reply({ content: "Done." }));
    vi.stubGlobal("fetch", fetcher);
    const result = await runAgentLoop("Fixed system", history, () => {}, new AbortController().signal);
    expect(result).toBe("Done.");
    const bodies = modelBodies(fetcher);
    expect(bodies).toHaveLength(1);
    // Checkpoint summary is a system message, merged into messages[0] on the wire.
    expect(bodies[0].messages[0].content).toContain("SUMMARY TEXT");
    expect(bodies[0].messages.filter((m: any) => m.role === "system")).toHaveLength(1);
    expect(bodies[0].messages.filter((m: any) => m.role === "user").map((m: any) => m.content)).toEqual(["Q15", "Q16", "Q17", "Q18", "Q19", "Q20"]);
  });
});

describe("search_documents", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("is registered with the owner scope, and hidden without an owner", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    // A fresh Response per call: one shared instance locks its stream after the first read.
    const fetcher = vi.fn(async () => reply({ content: "No docs needed." }));
    vi.stubGlobal("fetch", fetcher);
    await runAgentLoop("Fixed system", [{ role: "user", content: "Hi" }], () => {}, new AbortController().signal, async () => [], {
      usageOwner: "owner-1",
      botId: "bot-1",
    });
    const withOwner = modelBodies(fetcher)[0];
    const def = withOwner.tools.find((t: any) => t.function?.name === "search_documents");
    expect(def).toBeDefined();
    expect(def.function.parameters.required).toEqual(["query"]);
    expect(def.function.parameters.properties.query).toBeDefined();
    expect(def.function.parameters.properties.limit).toBeDefined();

    fetcher.mockClear();
    await runAgentLoop("Fixed system", [{ role: "user", content: "Hi" }], () => {}, new AbortController().signal);
    const withoutOwner = modelBodies(fetcher)[0];
    expect(withoutOwner.tools?.some((t: any) => t.function?.name === "search_documents")).toBe(false);
  });

  it("passes owner, bot, query and limit through and returns the matches", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    documentSearchMocks.searchDocuments.mockResolvedValueOnce([
      { id: "d1", title: "Cat notes", snippet: "cats sleep a lot", score: 0.9 },
    ]);
    const fetcher = vi.fn()
      .mockResolvedValueOnce(reply({ tool_calls: [{ index: 0, id: "c1", function: { name: "search_documents", arguments: JSON.stringify({ query: "cats", limit: 3 }) } }] }))
      .mockResolvedValueOnce(reply({ content: "Draft notes." }))
      // The tool call counts as tool use, so the loop verifies the draft before answering.
      .mockResolvedValueOnce(reply({ content: "Found your cat notes." }));
    vi.stubGlobal("fetch", fetcher);
    const events: Record<string, unknown>[] = [];
    const result = await runAgentLoop("Fixed system", [{ role: "user", content: "Find my cat notes" }], (e) => events.push(e), new AbortController().signal, async () => [], {
      maxSteps: 8,
      usageOwner: "owner-1",
      botId: "bot-1",
    });
    expect(result).toBe("Found your cat notes.");
    expect(documentSearchMocks.searchDocuments).toHaveBeenCalledWith({ ownerId: "owner-1", botId: "bot-1", query: "cats", limit: 3 });
    const toolResult = events.find((e) => e.type === "agent.tool_result" && (e.part as Record<string, unknown>)?.tool_name === "search_documents");
    expect(toolResult).toBeDefined();
    expect((toolResult!.part as Record<string, unknown>).status).toBe("ok");
    expect((toolResult!.part as Record<string, unknown>).result as string).toContain("Cat notes");
  });

  it("fails as one tool error — never a broken loop — when the search itself fails", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "test-only");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    documentSearchMocks.searchDocuments.mockRejectedValueOnce(new Error("DB down"));
    const fetcher = vi.fn()
      .mockResolvedValueOnce(reply({ tool_calls: [{ index: 0, id: "c1", function: { name: "search_documents", arguments: JSON.stringify({ query: "cats" }) } }] }))
      .mockResolvedValueOnce(reply({ content: "Draft notes." }))
      .mockResolvedValueOnce(reply({ content: "Got it." }));
    vi.stubGlobal("fetch", fetcher);
    const events: Record<string, unknown>[] = [];
    const result = await runAgentLoop("Fixed system", [{ role: "user", content: "Find my cat notes" }], (e) => events.push(e), new AbortController().signal, async () => [], {
      maxSteps: 8,
      usageOwner: "owner-1",
      botId: "bot-1",
    });
    expect(result).toBe("Got it.");
    const toolResult = events.find((e) => e.type === "agent.tool_result" && (e.part as Record<string, unknown>)?.tool_name === "search_documents");
    expect(toolResult).toBeDefined();
    expect((toolResult!.part as Record<string, unknown>).status).toBe("error");
  });
});
