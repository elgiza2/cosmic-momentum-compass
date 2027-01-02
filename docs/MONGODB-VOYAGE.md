# MongoDB Atlas + Voyage AI semantic search

MongoDB for Startups (accepted Dec 15, 2026): $500 Atlas credits,
200M Voyage AI tokens, Developer Support. Code:
`src/lib/ceyo/semanticSearch.server.ts`, wired into
`src/lib/ceyo/documentSearch.server.ts` (documents + memories search).
Memory recall injection (`memoryRecall.ts`) stays lexical on purpose —
it is on the pre-first-token hot path; semantic search serves the
agent's document/memory search tools.

## What it does once live

- `searchDocuments` / `searchMemories` embed the query with Voyage
  (`voyage-3-large`, multilingual incl. Arabic, 1024 dims) and run
  Atlas `$vectorSearch`, filtered inside the search by `user_id`,
  `kind`, and shared-or-this-bot `bot_id` — same scoping as lexical.
- On any semantic miss/failure the existing lexical TF-IDF path runs
  unchanged, and lazily upserts the chunks it fetched into Atlas, so
  the index backfills itself from real usage. No migration job.
- Without the two secrets below, everything behaves exactly as before.
  Never claim semantic search is live before a live query succeeds.

## Status verified Jan 2, 2027 (Atlas dashboard)

Database `ceyo`, collection `semantic_chunks`, and the vector search
index `ceyo_semantic_index` already exist and are READY/queryable
(fields: `embedding`, `user_id`, `bot_id`, `kind`; $500 promotional
credits fully available, $0 used, expires Dec 14, 2027, no payment
method added). Remaining before semantic search is live: create the
Atlas database user, allow server network access, and store
`MONGODB_URI` + `VOYAGE_API_KEY` in the Supabase pool (owner secret
placement), then publish and run the live meaning-search check below.

## One-time setup (after credits are activated)

1. Atlas: create/use a cluster, database `ceyo`, collection
   `semantic_chunks`. Create a Vector Search index named
   `ceyo_semantic_index`:

   ```json
   {
     "fields": [
       { "type": "vector", "path": "embedding", "numDimensions": 1024, "similarity": "cosine" },
       { "type": "filter", "path": "user_id" },
       { "type": "filter", "path": "bot_id" },
       { "type": "filter", "path": "kind" }
     ]
   }
   ```

2. Atlas database user + network access for the server, then copy the
   connection string. Voyage: create an API key in the Voyage/MongoDB
   dashboard tied to the startup credits.
3. Store both secrets by NAME only in Supabase `provider_api_keys`
   (status `active`), like every other provider — never in code/chat:
   - provider `voyage` → the Voyage API key (`VOYAGE_API_KEY`)
   - provider `mongodb_uri` → the Atlas connection string (`MONGODB_URI`)
   Env vars of the same names work as fallback. Optional overrides:
   `VOYAGE_EMBED_MODEL`, `MONGODB_DB`, `MONGODB_COLLECTION`,
   `MONGODB_VECTOR_INDEX`.
4. Publish (GitHub upload + Lovable publish), then verify live: search
   a document/memory by meaning with different words than the text
   (Arabic and English) and confirm a semantic hit; check Atlas shows
   `semantic_chunks` documents growing. Until that passes, status is
   "wired, not live".
