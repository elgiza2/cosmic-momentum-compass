/**
 * Lexical document + memory search for the agent (RAG step 1).
 *
 * Search surface: the owner's `agent_documents` rows (title = `name`, body =
 * `content`) and `agent_memories` rows. Scoping is enforced in the query
 * itself because the admin client bypasses RLS: every query filters
 * `user_id = ownerId`, and when a `botId` is given it also keeps only shared
 * rows (`bot_id IS NULL`, the legacy rows and the all-bots memory bank) plus
 * that bot's own rows — the same `memScope` rule `workspaceTools` uses.
 * Without a `botId` there is no bot filter: all of the owner's rows are
 * searchable. Another owner's rows can never match.
 *
 * Embeddings status: Voyage AI + MongoDB Atlas Vector Search
 * (semanticSearch.server.ts, MongoDB for Startups credits) run FIRST
 * when VOYAGE_API_KEY + MONGODB_URI exist in the provider_api_keys pool;
 * until those secrets are set — or on any semantic failure — similarity
 * is the lexical TF-IDF cosine below, unchanged. The lexical path also
 * lazily indexes what it fetched into Atlas, so the vector index fills
 * itself from real usage. Never claim semantic search is live before
 * the secrets exist and a live query succeeds.
 *
 * Only short snippets are ever returned — never a full document body.
 */

import { atlasSemanticSearch } from "./semanticSearch.server";
import { queueSemanticIndex } from "@/lib/jobs/hatchet.server";

/** Semantic path is wired; it activates only once its secrets exist. */
export const EMBEDDINGS_ENABLED = true as const;

export const CHUNK_MAX_CHARS = 1200;
export const CHUNK_OVERLAP_CHARS = 200;
export const SNIPPET_MAX_CHARS = 240;

/** How many rows are read from the database before scoring (bounded scan). */
const MAX_DOCUMENTS_TO_SCAN = 100;
const MAX_MEMORIES_TO_SCAN = 200;
const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 20;

export interface SearchDocumentsOptions {
  ownerId: string;
  botId?: string;
  query: string;
  limit?: number;
}

export interface DocumentSearchResult {
  id: string;
  title: string;
  snippet: string;
  score: number;
}

export interface SearchMemoriesOptions {
  ownerId: string;
  botId?: string;
  query: string;
  limit?: number;
}

export interface MemorySearchResult {
  id: string;
  content: string;
  kind: string | null;
  score: number;
}

/** A text vector: sparse term -> weight. Dense embeddings use the same seam later. */
export type TextVector = ReadonlyMap<string, number>;

/** Lowercase word tokens; Unicode-aware so Arabic text tokenizes too. */
export function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function clampLimit(limit: number | undefined): number {
  const n = Math.floor(limit ?? DEFAULT_LIMIT);
  if (!Number.isFinite(n)) return DEFAULT_LIMIT;
  return Math.min(Math.max(n, 1), MAX_LIMIT);
}

function roundScore(score: number): number {
  return Math.round(score * 10000) / 10000;
}

/**
 * Split text into bounded chunks with overlap, on sentence boundaries.
 * Short text returns one chunk; an oversized single sentence is hard-split
 * with overlap. Consecutive chunks share their tail so a match spanning a
 * cut is still found in at least one chunk.
 */
export function chunkText(
  content: string,
  maxChars: number = CHUNK_MAX_CHARS,
  overlapChars: number = CHUNK_OVERLAP_CHARS,
): string[] {
  const text = content.replace(/\s+/g, " ").trim();
  if (!text) return [];
  if (text.length <= maxChars) return [text];
  const sentences = text.split(/(?<=[.!?؟…])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const pieces: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= maxChars) {
      pieces.push(sentence);
      continue;
    }
    const step = Math.max(maxChars - overlapChars, 1);
    for (let i = 0; i < sentence.length; i += step) pieces.push(sentence.slice(i, i + maxChars));
  }
  const chunks: string[] = [];
  let current: string[] = [];
  const flush = () => {
    if (current.length) chunks.push(current.join(" "));
  };
  for (const piece of pieces) {
    if (current.length && `${current.join(" ")} ${piece}`.length > maxChars) {
      flush();
      // Overlap: carry the tail of the flushed chunk into the next one,
      // unless the tail alone would push the next piece over the limit.
      const prev = chunks[chunks.length - 1];
      const tail = prev.slice(-overlapChars).trim();
      const firstSpace = tail.search(/\s/);
      const tailPiece = firstSpace > 0 ? tail.slice(firstSpace + 1) : tail;
      current = tailPiece && tailPiece.length + 1 + piece.length <= maxChars ? [tailPiece] : [];
    }
    current.push(piece);
  }
  flush();
  return chunks;
}

/**
 * The single vector seam. Today this is lexical TF-IDF over the given
 * corpus (query + candidates in one call, so IDF is shared): sublinear TF
 * (1 + ln tf) times smoothed IDF, L2-normalized, so cosine similarity is a
 * plain dot product. Replace this body with a real pool embeddings call
 * when one exists; callers only see `TextVector[]`.
 */
export async function embedTexts(texts: string[]): Promise<TextVector[]> {
  const tokenized = texts.map((t) => tokenize(t));
  const docCount = tokenized.length;
  const docFreq = new Map<string, number>();
  for (const tokens of tokenized) {
    for (const term of new Set(tokens)) docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
  }
  return tokenized.map((tokens) => {
    const counts = new Map<string, number>();
    for (const term of tokens) counts.set(term, (counts.get(term) ?? 0) + 1);
    const weights = new Map<string, number>();
    let norm = 0;
    for (const [term, count] of counts) {
      const tf = 1 + Math.log(count);
      const idf = Math.log((docCount + 1) / ((docFreq.get(term) ?? 0) + 1)) + 1;
      const w = tf * idf;
      weights.set(term, w);
      norm += w * w;
    }
    norm = Math.sqrt(norm) || 1;
    for (const [term, w] of weights) weights.set(term, w / norm);
    return weights;
  });
}

/** Cosine similarity of two L2-normalized sparse vectors (plain dot product). */
export function cosineSimilarity(a: TextVector, b: TextVector): number {
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [term, w] of small) dot += w * (big.get(term) ?? 0);
  return dot;
}

/** Short excerpt around the first query-term match; never the full text. */
export function makeSnippet(text: string, query: string, maxChars: number = SNIPPET_MAX_CHARS): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (clean.length <= maxChars) return clean;
  const terms = tokenize(query);
  let at = -1;
  for (const term of terms) {
    const idx = clean.toLowerCase().indexOf(term);
    if (idx >= 0 && (at < 0 || idx < at)) at = idx;
  }
  const start = at < 0 ? 0 : Math.max(0, at - 60);
  let end = Math.min(clean.length, start + maxChars);
  if (end < clean.length) {
    const cut = clean.lastIndexOf(" ", end);
    if (cut > start + maxChars / 2) end = cut;
  }
  let out = clean.slice(start, end).trim();
  if (start > 0) out = `…${out}`;
  if (end < clean.length) out = `${out}…`;
  return out;
}

/** Plain text for retrieval: strip HTML tags from site pages, keep other content as-is. */
function searchableText(content: string, mime: string): string {
  if (!mime.includes("html")) return content;
  return content.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ");
}

async function adminDb() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

type BotScopedQuery<Q> = Q & { or: (filter: string) => Q };

function scopeByBot<Q extends { or: (filter: string) => Q }>(query: Q, botId: string | undefined): Q {
  if (!botId) return query;
  return (query as BotScopedQuery<Q>).or(`bot_id.is.null,bot_id.eq.${botId}`);
}

interface DocumentRow {
  id: string;
  name: string;
  content: string;
  mime: string;
  bot_id: string | null;
}

interface MemoryRow {
  id: string;
  content: string;
  kind: string | null;
  bot_id: string | null;
}

/**
 * Ranked search over the owner's documents. Each document is chunked and
 * scored by its best chunk; results carry a short snippet around the match.
 */
export async function searchDocuments(opts: SearchDocumentsOptions): Promise<DocumentSearchResult[]> {
  const ownerId = opts.ownerId?.trim();
  if (!ownerId) throw new Error("ownerId is required");
  const query = opts.query?.trim() ?? "";
  if (!query || tokenize(query).length === 0) return [];
  const limit = clampLimit(opts.limit);
  const semantic = await atlasSemanticSearch({
    ownerId, botId: opts.botId, kind: "document", query, limit,
  }).catch(() => null);
  if (semantic?.length) {
    return semantic.map((hit) => ({
      id: hit.sourceId,
      title: hit.title ?? "",
      snippet: makeSnippet(hit.content, query),
      score: roundScore(hit.score),
    }));
  }
  const db = await adminDb();
  const { data, error } = await scopeByBot(
    db.from("agent_documents").select("id,name,content,mime,bot_id").eq("user_id", ownerId),
    opts.botId,
  )
    .order("created_at", { ascending: false })
    .limit(MAX_DOCUMENTS_TO_SCAN);
  if (error) throw new Error(error.message);
  const docs = (data ?? []) as DocumentRow[];
  const scored: Array<{ doc: DocumentRow; chunk: string; score: number }> = [];
  const chunks: string[] = [];
  const chunkOwner: DocumentRow[] = [];
  for (const doc of docs) {
    const text = searchableText(doc.content ?? "", doc.mime ?? "");
    for (const chunk of chunkText(text)) {
      chunks.push(chunk);
      chunkOwner.push(doc);
    }
  }
  if (!chunks.length) return [];
  // Lazy Atlas backfill from real usage; never blocks or breaks search.
  void queueSemanticIndex({
    ownerId,
    kind: "document",
    items: chunks.map((chunk, i) => ({
      sourceId: chunkOwner[i].id,
      title: chunkOwner[i].name,
      content: chunk,
      botId: chunkOwner[i].bot_id,
    })),
  }).catch(() => 0);
  const vectors = await embedTexts([query, ...chunks]);
  const queryVector = vectors[0];
  const bestByDoc = new Map<string, { doc: DocumentRow; chunk: string; score: number }>();
  for (let i = 0; i < chunks.length; i++) {
    const score = cosineSimilarity(queryVector, vectors[i + 1]);
    if (score <= 0) continue;
    const doc = chunkOwner[i];
    const prev = bestByDoc.get(doc.id);
    if (!prev || score > prev.score) bestByDoc.set(doc.id, { doc, chunk: chunks[i], score });
  }
  return [...bestByDoc.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ doc, chunk, score }) => ({
      id: doc.id,
      title: doc.name,
      snippet: makeSnippet(chunk, query),
      score: roundScore(score),
    }));
}

/** Ranked search over the owner's memories (shared bank + this bot's bank). */
export async function searchMemories(opts: SearchMemoriesOptions): Promise<MemorySearchResult[]> {
  const ownerId = opts.ownerId?.trim();
  if (!ownerId) throw new Error("ownerId is required");
  const query = opts.query?.trim() ?? "";
  if (!query || tokenize(query).length === 0) return [];
  const limit = clampLimit(opts.limit);
  const semantic = await atlasSemanticSearch({
    ownerId, botId: opts.botId, kind: "memory", query, limit,
  }).catch(() => null);
  if (semantic?.length) {
    return semantic.map((hit) => ({
      id: hit.sourceId,
      content: hit.content,
      kind: null,
      score: roundScore(hit.score),
    }));
  }
  const db = await adminDb();
  const { data, error } = await scopeByBot(
    db.from("agent_memories").select("id,content,kind,bot_id").eq("user_id", ownerId),
    opts.botId,
  )
    .order("created_at", { ascending: false })
    .limit(MAX_MEMORIES_TO_SCAN);
  if (error) throw new Error(error.message);
  const memories = (data ?? []) as MemoryRow[];
  const contents = memories.map((m) => m.content ?? "");
  if (!contents.some((c) => c.trim())) return [];
  void queueSemanticIndex({
    ownerId,
    kind: "memory",
    items: memories.map((m) => ({ sourceId: m.id, content: m.content ?? "", botId: m.bot_id })),
  }).catch(() => 0);
  const vectors = await embedTexts([query, ...contents]);
  const queryVector = vectors[0];
  return memories
    .map((memory, i) => ({ memory, score: cosineSimilarity(queryVector, vectors[i + 1]) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ memory, score }) => ({
      id: memory.id,
      content: memory.content,
      kind: memory.kind ?? null,
      score: roundScore(score),
    }));
}
