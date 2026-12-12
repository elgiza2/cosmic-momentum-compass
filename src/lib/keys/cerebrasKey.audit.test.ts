import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Regression tests: env-key splitting/order and failure bookkeeping. */

const fixture = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
  writes: [] as unknown[],
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: () => {
      const filters: Array<[string, unknown]> = [];
      const chain: any = {
        select: () => chain,
        eq: (col: string, val: unknown) => { filters.push([col, val]); return chain; },
        in: (col: string, vals: unknown[]) => { filters.push([col, vals]); return chain; },
        order: () => chain,
        update: (value: unknown) => { fixture.writes.push(value); return chain; },
        then: (resolve: (v: { data: unknown[] }) => void) => {
          let rows = fixture.rows;
          for (const [col, val] of filters) {
            rows = rows.filter((r) => (Array.isArray(val) ? val.includes(r[col]) : r[col] === val));
          }
          resolve({ data: rows });
        },
      };
      return chain;
    },
  }),
}));

import { getCerebrasKeys, getFreeProviderKeys, markCerebrasFailure } from "./cerebrasKey";

beforeEach(() => {
  fixture.rows = [];
  fixture.writes = [];
  for (const name of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "CEREBRAS_API_KEY", "COARENA_API_KEY", "GEMINI_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY", "MISTRAL_API_KEY", "GITHUB_MODELS_TOKEN"]) vi.stubEnv(name, "");
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("env key pool", () => {
  it("splits a comma-separated CEREBRAS_API_KEY into separate keys", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "k1, k2 ,k1");
    const keys = await getCerebrasKeys();
    expect(keys.map((k) => k.api_key)).toEqual(["k1", "k2"]);
    expect(keys.map((k) => k.id)).toEqual(["env", "env-2"]);
  });

  it("uses the env key when every pool key for a free provider is cooling down", async () => {
    vi.stubEnv("SUPABASE_URL", "https://db.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    fixture.rows = [
      { id: "g1", api_key: "cooling", provider: "gemini", status: "active", cooldown_until: new Date(Date.now() + 60_000).toISOString(), failure_count: 0 },
    ];
    vi.stubEnv("GEMINI_API_KEY", "env-gemini");
    const keys = await getFreeProviderKeys();
    expect(keys.map((k) => k.id)).toEqual(["env-gemini"]);
  });

  it("dedupes identical pool keys", async () => {
    vi.stubEnv("SUPABASE_URL", "https://db.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    fixture.rows = [
      { id: "c1", api_key: "same", provider: "cerebras", status: "active", cooldown_until: null, failure_count: 0 },
      { id: "c2", api_key: "same", provider: "cerebras", status: "active", cooldown_until: null, failure_count: 0 },
    ];
    const keys = await getCerebrasKeys();
    expect(keys.map((k) => k.id)).toEqual(["c1"]);
  });
});

describe("markCerebrasFailure bookkeeping", () => {
  const dbKey = (failure_count: number) => ({ id: "c1", table: "provider_api_keys" as const, api_key: "k", failure_count });
  beforeEach(() => {
    vi.stubEnv("SUPABASE_URL", "https://db.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-11T10:00:00Z"));
    vi.spyOn(Math, "random").mockReturnValue(0.5); // jitter centre
  });

  it("never disables or cools a key for request-shaped errors", async () => {
    for (const status of [400, 404, 409, 413, 422]) {
      await markCerebrasFailure(dbKey(0), status, "bad request");
    }
    expect(fixture.writes).toHaveLength(0);
  });

  it("cools an auth-failed key down instead of disabling it on the first strike", async () => {
    await markCerebrasFailure(dbKey(0), 403, "forbidden");
    const write = fixture.writes[0] as Record<string, unknown>;
    expect(write.status).toBe("active");
    expect(write.cooldown_until).toBe("2026-12-11T10:30:00.000Z");
  });

  it("caps a huge Retry-After at one hour", async () => {
    await markCerebrasFailure(dbKey(0), 429, "quota", 86_400);
    const write = fixture.writes[0] as Record<string, unknown>;
    expect(write.cooldown_until).toBe("2026-12-11T11:00:00.000Z");
  });
});
