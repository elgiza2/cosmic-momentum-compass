# Hatchet durable tasks

Startup program (accepted Dec 2026): $3,000 credits behind a
pay-as-you-go card checkout, Free plan usable without a card
(2,000 task runs/day, 1 tenant — verified in the dashboard Jan 2, 2027:
Free since Dec 23, zero usage, nothing upgraded). Code:
`src/lib/jobs/hatchet.server.ts`, worker entrypoint
`src/lib/jobs/hatchetWorker.ts` (`bun run worker:hatchet`).

## What runs on Hatchet

- One task, `ceyo-semantic-index`: the semantic-search lazy backfill
  (`indexSemanticItems` from `semanticSearch.server.ts`). Search callers
  use `queueSemanticIndex`, which triggers Hatchet when a token is
  configured and otherwise runs the exact previous inline indexing.
- The home-built `backgroundJobs` agent queue is unchanged. Hatchet is
  the durable retry/audit layer for fire-and-forget indexing work, not
  a replacement for the agent job system.

Everything is fail-soft: no token in the Supabase `provider_api_keys`
pool (provider `hatchet`, secret `HATCHET_CLIENT_TOKEN`) or env means
triggers no-op and indexing stays inline. No card is ever added by code.

## Activation (owner steps, in order)

1. Hatchet dashboard -> Settings -> API Tokens: create a token.
2. Store it by NAME only in Supabase `provider_api_keys`
   (`HATCHET_CLIENT_TOKEN` -> provider `hatchet`, status `active`),
   like every other provider. Never in code or chat.
3. Deploy the worker on an always-on host (the Fly.io $1,000 startup
   credit, org `megsy-team`, is the intended home):
   `bun run worker:hatchet` with `HATCHET_CLIENT_TOKEN` in its env.
4. Verify: run a document/memory search that triggers lazy indexing,
   then confirm a `ceyo-semantic-index` run appears under Runs in the
   Hatchet dashboard.

Applying the $3,000 credit (card checkout) is a separate owner
decision; the Free plan covers this workload. Until step 3, triggered
runs would wait in Hatchet Cloud with no worker — `queueSemanticIndex`
deliberately stays inline until a token exists, and token placement
should land together with the worker deploy.
