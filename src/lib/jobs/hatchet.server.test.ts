import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/keys/secrets.server", () => ({
  poolSecret: vi.fn(async () => null),
}));

vi.mock("../ceyo/semanticSearch.server", () => ({
  indexSemanticItems: vi.fn(async () => 3),
}));

import { hatchetConfigured, queueSemanticIndex, triggerSemanticIndexViaHatchet } from "./hatchet.server";
import { indexSemanticItems } from "../ceyo/semanticSearch.server";

const job = {
  ownerId: "o1",
  kind: "document" as const,
  items: [{ sourceId: "d1", content: "hello" }],
};

describe("hatchet durable tasks", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reports unconfigured when no token exists in the pool", async () => {
    await expect(hatchetConfigured()).resolves.toBe(false);
  });

  it("is a fail-soft no-op trigger when unconfigured", async () => {
    await expect(triggerSemanticIndexViaHatchet(job)).resolves.toEqual({
      sent: false,
      reason: "not_configured",
    });
  });

  it("rejects empty jobs without touching the client", async () => {
    await expect(triggerSemanticIndexViaHatchet({ ...job, items: [] })).resolves.toEqual({
      sent: false,
      reason: "empty",
    });
  });

  it("falls back to direct indexing when Hatchet is unconfigured", async () => {
    await expect(queueSemanticIndex(job)).resolves.toEqual({ via: "direct" });
    expect(indexSemanticItems).toHaveBeenCalledTimes(1);
    expect(indexSemanticItems).toHaveBeenCalledWith(job);
  });
});
