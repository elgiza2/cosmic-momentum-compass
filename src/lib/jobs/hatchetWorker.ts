/** Hatchet worker entrypoint — NOT imported by the web app; run it as a
 *  long-lived process on an always-on host (Fly.io startup credit,
 *  org megsy-team): `bun run worker:hatchet`. Requires
 *  HATCHET_CLIENT_TOKEN in env (the SDK client reads it directly) and the
 *  same Supabase pool already used by the web app for the Mongo/Voyage
 *  secrets the task itself calls. See docs/hatchet.md. */
import Hatchet from "@hatchet-dev/typescript-sdk";
import { defineSemanticIndexTask, SEMANTIC_INDEX_TASK } from "./hatchet.server";

async function main() {
  const hatchet = Hatchet.init();
  const worker = await hatchet.worker("ceyo-worker", {
    workflows: [defineSemanticIndexTask(hatchet)],
    slots: 10,
  });
  await worker.start();
  console.log(`[hatchet] ceyo worker started (task: ${SEMANTIC_INDEX_TASK})`);
}

main().catch((error) => {
  console.error("[hatchet] worker failed to start:", error);
  process.exit(1);
});
