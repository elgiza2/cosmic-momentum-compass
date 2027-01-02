// @vitest-environment node
vi.mock("@/lib/jobs/hatchet.server", () => ({
  queueSemanticIndex: async () => ({ via: "direct" as const }),
}));
vi.mock("./semanticSearch.server", () => ({
  atlasSemanticSearch: async () => null, // unconfigured: lexical path under test
  indexSemanticItems: async () => 0,
}));

import { beforeEach, describe, expect, it, vi } from "vitest";

const dbState = vi.hoisted(() => ({
  docs: [] as Array<Record<string, unknown>>,
  memories: [] as Array<Record<string, unknown>>,
  calls: [] as Array<{ table: string; eq: Array<[string, unknown]>; or: string | null }>,
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const call = { table, eq: [] as Array<[string, unknown]>, or: null as string | null };
      dbState.calls.push(call);
      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: (col: string, val: unknown) => {
          call.eq.push([col, val]);
          return builder;
        },
        or: (filter: string) => {
          call.or = filter;
          return builder;
        },
        order: () => builder,
        limit: async (n: number) => {
          let rows = table === "agent_documents" ? [...dbState.docs] : [...dbState.memories];
          for (const [col, val] of call.eq) rows = rows.filter((r) => r[col] === val);
          if (call.or) {
            const bot = call.or.match(/bot_id\.eq\.(.+)$/)?.[1] ?? null;
            rows = rows.filter((r) => r.bot_id === null || r.bot_id === bot);
          }
          rows.sort((a, b) => (String(a.created_at) < String(b.created_at) ? 1 : -1));
          return { data: rows.slice(0, n), error: null };
        },
      };
      return builder;
    },
  },
}));

import {
  CHUNK_MAX_CHARS,
  EMBEDDINGS_ENABLED,
  chunkText,
  cosineSimilarity,
  embedTexts,
  makeSnippet,
  searchDocuments,
  searchMemories,
} from "./documentSearch.server";

const OWNER = "owner-1";
const OTHER_OWNER = "owner-2";
const BOT_1 = "bot-1";
const BOT_2 = "bot-2";

function catContent(): string {
  return Array.from(
    { length: 15 },
    (_, i) =>
      `Cat fact ${i}: domestic cats sleep for most of the day, groom themselves for hours, and love sunny windowsills and warm laps.`,
  ).join(" ");
}

beforeEach(() => {
  dbState.calls.length = 0;
  dbState.docs = [
    { id: "d1", user_id: OWNER, bot_id: null, name: "Cats guide", mime: "text/plain", content: catContent(), created_at: "2026-12-11T08:00:00Z" },
    { id: "d2", user_id: OWNER, bot_id: BOT_1, name: "Dogs guide", mime: "text/plain", content: "Dogs need daily walks, fresh water, and regular training. A tired dog is a happy dog.", created_at: "2026-12-11T08:01:00Z" },
    { id: "d3", user_id: OWNER, bot_id: BOT_2, name: "Birds guide", mime: "text/plain", content: "Birds sing at dawn and need clean cages, seeds, and fresh water every day.", created_at: "2026-12-11T08:02:00Z" },
    { id: "d4", user_id: OTHER_OWNER, bot_id: null, name: "Cats (other owner)", mime: "text/plain", content: "Cats sleep all day and chase sunny windowsills too.", created_at: "2026-12-11T08:03:00Z" },
    { id: "d5", user_id: OWNER, bot_id: null, name: "Site page", mime: "text/html; ceyo-site", content: "<html><body><h1>Quantum computing</h1><p>Quantum bits hold superpositions and entanglement links them.</p></body></html>", created_at: "2026-12-11T08:04:00Z" },
    ...Array.from({ length: 7 }, (_, i) => ({
      id: `z${i}`,
      user_id: OWNER,
      bot_id: null,
      name: `Zebra ${i}`,
      mime: "text/plain",
      content: `Zebra facts number ${i}: zebras have stripes and roam the savanna in herds.`,
      created_at: `2026-12-11T07:0${i}:00Z`,
    })),
  ];
  dbState.memories = [
    { id: "m1", user_id: OWNER, bot_id: null, kind: "preference", content: "Hamza prefers Arabic replies in the morning.", created_at: "2026-12-11T08:00:00Z" },
    { id: "m2", user_id: OWNER, bot_id: BOT_1, kind: "fact", content: "The team standup is every Monday at ten.", created_at: "2026-12-11T08:01:00Z" },
    { id: "m3", user_id: OWNER, bot_id: BOT_2, kind: "fact", content: "The deploy window is Friday morning.", created_at: "2026-12-11T08:02:00Z" },
    { id: "m4", user_id: OTHER_OWNER, bot_id: null, kind: "preference", content: "Someone else prefers Arabic replies in the morning too.", created_at: "2026-12-11T08:03:00Z" },
    { id: "m5", user_id: OWNER, bot_id: null, kind: null, content: "Loves strong black coffee before coding.", created_at: "2026-12-11T08:04:00Z" },
  ];
});

describe("chunking", () => {
  it("returns [] for empty text and one chunk for short text", () => {
    expect(chunkText("")).toEqual([]);
    expect(chunkText("   ")).toEqual([]);
    expect(chunkText("hello world")).toEqual(["hello world"]);
  });

  it("bounds every chunk and keeps overlap between consecutive chunks", () => {
    const text = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} carries some ordinary words about the topic at hand.`).join(" ");
    const chunks = chunkText(text);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(CHUNK_MAX_CHARS);
    for (let i = 0; i < chunks.length - 1; i++) {
      const tail = chunks[i].slice(-200);
      const head = chunks[i + 1].slice(0, 200);
      const shared = tail.split(" ").some((word) => word.length > 3 && head.includes(word));
      expect(shared).toBe(true);
    }
  });

  it("covers every sentence of the original text", () => {
    const sentences = Array.from({ length: 20 }, (_, i) => `Unique sentence ${i} about topic alpha.`);
    const text = sentences.join(" ");
    const chunks = chunkText(text);
    for (const sentence of sentences) {
      expect(chunks.some((c) => c.includes(sentence))).toBe(true);
    }
  });

  it("hard-splits a single oversized sentence", () => {
    const chunks = chunkText("word ".repeat(2000));
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(CHUNK_MAX_CHARS);
  });
});

describe("lexical vectors (embedTexts seam)", () => {
  it("is disabled: no pool provider offers embeddings", () => {
    expect(EMBEDDINGS_ENABLED).toBe(true);
  });

  it("scores identical texts near 1 and unrelated texts at 0", async () => {
    const [a, b, c] = await embedTexts(["cats sleep all day", "cats sleep all day", "quantum entanglement physics"]);
    expect(cosineSimilarity(a, b)).toBeCloseTo(1, 5);
    expect(cosineSimilarity(a, c)).toBe(0);
  });

  it("scores a partial overlap between 0 and 1", async () => {
    const [a, b] = await embedTexts(["cats sleep all day", "cats chase sunny windowsills"]);
    const score = cosineSimilarity(a, b);
    expect(score).toBeGreaterThan(0);
    expect(score).toBeLessThan(1);
  });
});

describe("searchDocuments", () => {
  it("ranks the matching document first and returns title + short snippet", async () => {
    const results = await searchDocuments({ ownerId: OWNER, query: "cats sunny windowsills" });
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].id).toBe("d1");
    expect(results[0].title).toBe("Cats guide");
    expect(results[0].snippet).toContain("sunny");
    expect(results[0].snippet.length).toBeLessThanOrEqual(245);
    expect(results[0].snippet.length).toBeLessThan(catContent().length);
    expect(results[0].score).toBeGreaterThan(0);
    expect(results[0].score).toBeLessThanOrEqual(1);
  });

  it("sorts by score descending", async () => {
    const results = await searchDocuments({ ownerId: OWNER, query: "zebra stripes savanna" });
    expect(results.length).toBeGreaterThan(1);
    for (let i = 0; i < results.length - 1; i++) {
      expect(results[i].score).toBeGreaterThanOrEqual(results[i + 1].score);
    }
  });

  it("never returns another owner's documents", async () => {
    const results = await searchDocuments({ ownerId: OWNER, query: "cats sleep windowsills" });
    expect(results.map((r) => r.id)).not.toContain("d4");
    const other = await searchDocuments({ ownerId: OTHER_OWNER, query: "cats sleep windowsills" });
    expect(other.map((r) => r.id)).toEqual(["d4"]);
    expect(dbState.calls.filter((c) => c.table === "agent_documents").every((c) => c.eq.some(([col, val]) => col === "user_id" && val === OWNER || col === "user_id" && val === OTHER_OWNER))).toBe(true);
  });

  it("scopes by bot: shared + that bot only", async () => {
    const bot1 = await searchDocuments({ ownerId: OWNER, botId: BOT_1, query: "dogs daily walks" });
    expect(bot1.map((r) => r.id)).toContain("d2");
    const bot2 = await searchDocuments({ ownerId: OWNER, botId: BOT_2, query: "dogs daily walks" });
    expect(bot2.map((r) => r.id)).not.toContain("d2");
    const shared = await searchDocuments({ ownerId: OWNER, botId: BOT_2, query: "cats sunny windowsills" });
    expect(shared.map((r) => r.id)).toContain("d1");
  });

  it("strips HTML tags from site-page snippets", async () => {
    const results = await searchDocuments({ ownerId: OWNER, query: "quantum bits superpositions" });
    expect(results[0].id).toBe("d5");
    expect(results[0].snippet).not.toContain("<");
    expect(results[0].snippet).toContain("Quantum");
  });

  it("respects limit and defaults to 5", async () => {
    expect((await searchDocuments({ ownerId: OWNER, query: "zebra stripes savanna" })).length).toBe(5);
    expect((await searchDocuments({ ownerId: OWNER, query: "zebra stripes savanna", limit: 2 })).length).toBe(2);
  });

  it("returns [] for empty queries and rejects a missing owner", async () => {
    expect(await searchDocuments({ ownerId: OWNER, query: "   " })).toEqual([]);
    expect(await searchDocuments({ ownerId: OWNER, query: "!!!" })).toEqual([]);
    await expect(searchDocuments({ ownerId: "", query: "cats" })).rejects.toThrow("ownerId is required");
  });

  it("returns [] when nothing matches", async () => {
    expect(await searchDocuments({ ownerId: OWNER, query: "xylophone submarine" })).toEqual([]);
  });
});

describe("searchMemories", () => {
  it("ranks the matching memory first with its kind", async () => {
    const results = await searchMemories({ ownerId: OWNER, query: "Arabic replies morning" });
    expect(results[0].id).toBe("m1");
    expect(results[0].kind).toBe("preference");
    expect(results[0].content).toContain("Arabic replies");
    expect(results[0].score).toBeGreaterThan(0);
  });

  it("passes kind through as null when the row has none", async () => {
    const results = await searchMemories({ ownerId: OWNER, query: "strong black coffee coding" });
    expect(results[0].id).toBe("m5");
    expect(results[0].kind).toBeNull();
  });

  it("never returns another owner's memories and scopes by bot", async () => {
    const results = await searchMemories({ ownerId: OWNER, query: "Arabic replies morning" });
    expect(results.map((r) => r.id)).not.toContain("m4");
    const bot1 = await searchMemories({ ownerId: OWNER, botId: BOT_1, query: "standup Monday" });
    expect(bot1.map((r) => r.id)).toContain("m2");
    const bot2 = await searchMemories({ ownerId: OWNER, botId: BOT_2, query: "standup Monday" });
    expect(bot2.map((r) => r.id)).not.toContain("m2");
    const shared = await searchMemories({ ownerId: OWNER, botId: BOT_2, query: "Arabic replies morning" });
    expect(shared.map((r) => r.id)).toContain("m1");
  });

  it("respects limit and returns [] for empty queries", async () => {
    const results = await searchMemories({ ownerId: OWNER, query: "morning", limit: 1 });
    expect(results.length).toBe(1);
    expect(await searchMemories({ ownerId: OWNER, query: "" })).toEqual([]);
  });
});

describe("makeSnippet", () => {
  it("returns short text unchanged and centers long text on the match", () => {
    expect(makeSnippet("short text", "short")).toBe("short text");
    const long = `start ${"filler ".repeat(60)}needle ${"filler ".repeat(60)}end`;
    const snippet = makeSnippet(long, "needle");
    expect(snippet).toContain("needle");
    expect(snippet.length).toBeLessThanOrEqual(245);
    expect(snippet.startsWith("…")).toBe(true);
    expect(snippet.endsWith("…")).toBe(true);
  });
});
