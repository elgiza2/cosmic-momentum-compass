/** Server-only Hatchet durable tasks (startup program: $3,000 credits on
 *  a card-gated checkout, Free plan usable without a card: 2,000 runs/day,
 *  1 tenant). Fail-soft like the Svix publisher: with no token in the
 *  Supabase provider_api_keys pool (provider "hatchet", secret name
 *  HATCHET_CLIENT_TOKEN) or env, every trigger is a no-op and callers run
 *  the exact same work inline, so production never depends on Hatchet
 *  being set up. The worker side lives in hatchetWorker.ts and must run
 *  on an always-on host (Fly.io $1,000 startup credit, org megsy-team)
 *  before any triggered run can execute; until then queueSemanticIndex
 *  falls back to direct indexing whenever no client is configured.
 *
 *  Scope is deliberately narrow: the home-built backgroundJobs agent
 *  queue (slices/leases/checkpoints over agent_jobs) stays as-is. Hatchet
 *  takes the one job class that is pure fire-and-forget today, the
 *  semantic-search lazy backfill, giving it durable retries and a Runs
 *  audit trail in the Hatchet dashboard. */
import { poolSecret } from "@/lib/keys/secrets.server";
import { indexSemanticItems, type SemanticItem, type SemanticKind } from "../ceyo/semanticSearch.server";

export interface SemanticIndexJobInput {
  ownerId: string;
  kind: SemanticKind;
  items: SemanticItem[];
}

export const SEMANTIC_INDEX_TASK = "ceyo-semantic-index";

// One cached client per process; the SDK is imported lazily so the
// unconfigured deployment never pays for (or breaks on) it — same
// runtime-only pattern as the mongodb driver in semanticSearch.server.
let clientPromise: Promise<any> | null = null;

async function hatchetClient(): Promise<any | null> {
  try {
    if (!clientPromise) {
      clientPromise = (async () => {
        const token = await poolSecret("HATCHET_CLIENT_TOKEN").catch(() => null);
        if (!token) return null;
        const specifier = "@hatchet-dev/typescript-sdk";
        const mod = await import(/* @vite-ignore */ specifier);
        const Hatchet = mod.default ?? mod.Hatchet;
        return new Hatchet({ token });
      })();
    }
    const client = await clientPromise;
    // Never pin an unconfigured process to "no token" forever: adding the
    // pool key later must take effect without a redeploy.
    if (!client) clientPromise = null;
    return client;
  } catch (error) {
    clientPromise = null;
    console.warn("[hatchet] client init failed; inline fallback:", error);
    return null;
  }
}

/** True only when a Hatchet token exists in the pool/env. */
export async function hatchetConfigured(): Promise<boolean> {
  return (await hatchetClient()) !== null;
}

/** The one durable task Hatchet runs for Ceyo. Shared by the trigger
 *  below and the worker entrypoint (hatchetWorker.ts). */
export function defineSemanticIndexTask(client: any) {
  return client.task({
    name: SEMANTIC_INDEX_TASK,
    fn: async (input: SemanticIndexJobInput) => ({
      indexed: await indexSemanticItems({
        ownerId: input.ownerId,
        kind: input.kind,
        items: input.items,
      }),
    }),
  });
}

/** Queue one semantic-index backfill on Hatchet. Fail-soft: never throws,
 *  never blocks the caller on Hatchet being reachable. */
export async function triggerSemanticIndexViaHatchet(
  input: SemanticIndexJobInput,
): Promise<{ sent: boolean; reason?: string }> {
  try {
    if (!input.items?.length) return { sent: false, reason: "empty" };
    const client = await hatchetClient();
    if (!client) return { sent: false, reason: "not_configured" };
    const task = defineSemanticIndexTask(client);
    await task.runNoWait(input);
    return { sent: true };
  } catch (error) {
    console.warn("[hatchet] trigger failed; inline fallback:", error);
    return { sent: false, reason: "hatchet_error" };
  }
}

/** Fire-and-forget entry for search callers: Hatchet when configured,
 *  otherwise the exact previous inline behavior (indexSemanticItems is
 *  itself fail-soft and a no-op without the Mongo/Voyage secrets). */
export async function queueSemanticIndex(
  input: SemanticIndexJobInput,
): Promise<{ via: "hatchet" | "direct" }> {
  const queued = await triggerSemanticIndexViaHatchet(input);
  if (queued.sent) return { via: "hatchet" };
  await indexSemanticItems(input).catch(() => 0);
  return { via: "direct" };
}
