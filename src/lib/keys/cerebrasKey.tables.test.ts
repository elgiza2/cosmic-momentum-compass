import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** cerebrasKey: provider constants, env fallbacks, key ordering and failure handling. */

const fixture = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
  writes: [] as unknown[],
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: () => {
      // Thenable chain: .eq/.in filters are honoured when the query is awaited,
      // so provider-scoped queries see only their own rows (as in the real db).
      const filters: Array<[string, unknown]> = [];
      const chain: any = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          filters.push([col, val]);
          return chain;
        },
        in: (col: string, vals: unknown[]) => {
          filters.push([col, vals]);
          return chain;
        },
        order: () => chain,
        update: (value: unknown) => {
          fixture.writes.push(value);
          return chain;
        },
        then: (resolve: (v: { data: unknown[] }) => void) => {
          let rows = fixture.rows as Array<Record<string, unknown>>;
          for (const [col, val] of filters) {
            rows = rows.filter((r) =>
              Array.isArray(val) ? val.includes(r[col]) : r[col] === val,
            );
          }
          resolve({ data: rows });
        },
      };
      return chain;
    },
  }),
}));

import {
  CEREBRAS_BASE,
  CEREBRAS_MODELS,
  COARENA_MODEL,
  COARENA_URL,
  FREE_PROVIDERS,
  getCerebrasFallbackKeys,
  getCerebrasKeys,
  getFreeProviderKeys,
  hasCerebrasKey,
  markCerebrasFailure,
  markCerebrasUse,
} from "./cerebrasKey";

beforeEach(() => {
  fixture.rows = [];
  fixture.writes = [];
  vi.stubEnv("SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  for (const name of [
    "CEREBRAS_API_KEY", "COARENA_API_KEY", "META_API_KEY", "GEMINI_API_KEY", "GROQ_API_KEY",
    "OPENROUTER_API_KEY", "MISTRAL_API_KEY", "GITHUB_MODELS_TOKEN",
    "DEEPSEEK_API_KEY", "OPENAI_API_KEY", "XAI_API_KEY", "TOGETHER_API_KEY",
    "FIREWORKS_API_KEY", "SAMBANOVA_API_KEY", "NVIDIA_API_KEY", "HUGGINGFACE_API_KEY",
    "CEYO_COMPAT_PROVIDERS", "MODEL_API_KEY",
    "CLOUDFLARE_API_TOKEN", "CEYO_CLOUDFLARE_API_TOKEN", "CLOUDFLARE_API_KEY",
    "CEYO_CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_URL",
    "META_MODELS", "GEMINI_MODELS", "GROQ_MODELS", "OPENROUTER_MODELS", "MISTRAL_MODELS", "GITHUB_MODELS", "CLOUDFLARE_MODELS",
  ]) vi.stubEnv(name, "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("constants", () => {
  it("CoArena is the primary model endpoint", () => {
    expect(COARENA_URL).toBe("https://coarena.ai/api/v1/chat/completions");
    expect(COARENA_MODEL).toBe("gpt-6-luna");
  });
  it("Cerebras base and models", () => {
    expect(CEREBRAS_BASE).toBe("https://api.cerebras.ai/v1");
    expect(CEREBRAS_MODELS).toEqual({ text: "qwen-3.8-27b", vision: "qwen-3.8-27b" });
  });
  it("FREE_PROVIDERS lists Meta Model API first, then the free compat providers", () => {
    expect(FREE_PROVIDERS.map((p) => p.name)).toEqual([
      "meta",
      "gemini",
      "groq",
      "openrouter",
      "mistral",
      "github",
      "cloudflare",
      // Code-supported fallbacks: a pool row / env key activates them.
      "deepseek",
      "openai",
      "xai",
      "together",
      "fireworks",
      "sambanova",
      "nvidia",
      "huggingface",
    ]);
  });
  it.each([
    ["meta", "META_API_KEY", ["muse-spark-1.3-contributor"]],
    ["gemini", "GEMINI_API_KEY", ["gemini-3.1-flash-lite", "gemini-2.5-flash-lite"]],
    ["groq", "GROQ_API_KEY", ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]],
    ["openrouter", "OPENROUTER_API_KEY", ["openrouter/free"]],
    ["mistral", "MISTRAL_API_KEY", ["mistral-medium-latest", "mistral-small-latest"]],
    ["github", "GITHUB_MODELS_TOKEN", ["openai/gpt-4.1", "openai/gpt-4.1-mini"]],
    ["cloudflare", "CLOUDFLARE_API_TOKEN", ["@cf/meta/llama-3.3-70b-instruct-fp8-fast", "@cf/meta/llama-3.1-8b-instruct-fast"]],
  ])("FREE_PROVIDERS %s uses %s with default models %s", (name, env, models) => {
    const p = FREE_PROVIDERS.find((x) => x.name === name)!;
    expect(p.env).toBe(env);
    expect([...p.models]).toEqual(models);
    expect(p.url).toMatch(/^https:\/\//);
  });
});

describe("getFreeProviderKeys — env only", () => {
  it("returns [] when nothing is configured", async () => {
    await expect(getFreeProviderKeys(null)).resolves.toEqual([]);
  });
  it("returns an env key for each configured provider, in FREE_PROVIDERS order", async () => {
    vi.stubEnv("GROQ_API_KEY", "groq-key");
    vi.stubEnv("GEMINI_API_KEY", "gemini-key");
    const keys = await getFreeProviderKeys(null);
    expect(keys.map((k) => k.name)).toEqual(["gemini", "groq"]);
    expect(keys[0]).toMatchObject({
      id: "env-gemini",
      table: "env",
      api_key: "gemini-key",
      provider: "compat",
      url: expect.stringContaining("generativelanguage.googleapis.com"),
    });
    expect(keys[1].models).toEqual(["openai/gpt-oss-120b", "openai/gpt-oss-20b"]);
  });
  it("honours a per-provider MODELS override", async () => {
    vi.stubEnv("GEMINI_API_KEY", "gemini-key");
    vi.stubEnv("GEMINI_MODELS", "gemini-2.0-flash, gemini-1.5-pro");
    const keys = await getFreeProviderKeys(null);
    expect(keys[0].models).toEqual(["gemini-2.0-flash", "gemini-1.5-pro"]);
  });
  it("ignores a blank MODELS override", async () => {
    vi.stubEnv("GEMINI_API_KEY", "gemini-key");
    vi.stubEnv("GEMINI_MODELS", "  ,  ");
    const keys = await getFreeProviderKeys(null);
    expect(keys[0].models).toEqual(["gemini-3.1-flash-lite", "gemini-2.5-flash-lite"]);
  });
  it("trims the env key", async () => {
    vi.stubEnv("GEMINI_API_KEY", "  gemini-key  ");
    const keys = await getFreeProviderKeys(null);
    expect(keys[0].api_key).toBe("gemini-key");
  });
});

describe("getFreeProviderKeys — database rows", () => {
  beforeEach(() => {
    vi.stubEnv("SUPABASE_URL", "https://db.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  });
  it("a healthy env key beats a half-open pool key; a healthy pool key leads", async () => {
    fixture.rows = [
      { id: "g1", api_key: "db-gemini", provider: "gemini", status: "active", cooldown_until: null, failure_count: 2 },
    ];
    vi.stubEnv("GEMINI_API_KEY", "env-gemini");
    const keys = await getFreeProviderKeys();
    // failure_count 2 = half-open probe: the healthy env key goes first.
    expect(keys.map((k) => k.id)).toEqual(["env-gemini", "g1"]);
    expect(keys[1]).toMatchObject({ id: "g1", table: "provider_api_keys", api_key: "db-gemini", failure_count: 2 });
    fixture.rows = [
      { id: "g1", api_key: "db-gemini", provider: "gemini", status: "active", cooldown_until: null, failure_count: 0 },
    ];
    expect((await getFreeProviderKeys()).map((k) => k.id)).toEqual(["g1", "env-gemini"]);
  });
  it("skips rows on cooldown and empty keys", async () => {
    fixture.rows = [
      { id: "g1", api_key: "cooling", provider: "gemini", status: "active", cooldown_until: new Date(Date.now() + 60000).toISOString(), failure_count: 0 },
      { id: "g2", api_key: "  ", provider: "groq", status: "active", cooldown_until: null, failure_count: 0 },
    ];
    const keys = await getFreeProviderKeys();
    expect(keys).toEqual([]);
  });
  it("uses the env key when the pool has no row for that provider", async () => {
    fixture.rows = [{ id: "g1", api_key: "db-groq", provider: "groq", status: "active", cooldown_until: null, failure_count: 0 }];
    vi.stubEnv("GEMINI_API_KEY", "env-gemini");
    const keys = await getFreeProviderKeys();
    expect(keys.map((k) => k.name)).toEqual(["gemini", "groq"]);
  });
});

describe("getCerebrasKeys / getCerebrasFallbackKeys / hasCerebrasKey — env only", () => {
  it("returns [] and hasCerebrasKey false when nothing is configured", async () => {
    await expect(getCerebrasKeys()).resolves.toEqual([]);
    await expect(getCerebrasFallbackKeys()).resolves.toEqual([]);
    await expect(hasCerebrasKey()).resolves.toBe(false);
  });
  it("returns the env Cerebras key", async () => {
    vi.stubEnv("CEREBRAS_API_KEY", "cb-key");
    await expect(getCerebrasKeys()).resolves.toEqual([
      { id: "env", table: "env", api_key: "cb-key", failure_count: 0 },
    ]);
    await expect(hasCerebrasKey()).resolves.toBe(true);
  });
  it("puts Meta Model API first, then CoArena, Cerebras, then Gemini/free providers", async () => {
    vi.stubEnv("META_API_KEY", "mr-key");
    vi.stubEnv("COARENA_API_KEY", "co-key");
    vi.stubEnv("GEMINI_API_KEY", "gemini-key");
    vi.stubEnv("CEREBRAS_API_KEY", "cb-key");
    const keys = await getCerebrasKeys();
    expect(keys.map((k) => k.name ?? k.provider ?? "cerebras")).toEqual(["meta", "coarena", "cerebras", "gemini"]);
    expect(keys[0]).toMatchObject({ id: "env-meta", provider: "compat", name: "meta", url: "https://api.meta.ai/v1/chat/completions", models: ["muse-spark-1.3-contributor"] });
    expect(keys[1]).toMatchObject({ id: "env-coarena", provider: "coarena" });
    expect(keys[2]).toMatchObject({ id: "env", table: "env" });
    expect(keys[3]).toMatchObject({ id: "env-gemini", provider: "compat", name: "gemini", models: ["gemini-3.1-flash-lite", "gemini-2.5-flash-lite"] });
  });
  it("a Meta Model API pool row leads the rotation", async () => {
    vi.stubEnv("SUPABASE_URL", "https://db.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    fixture.rows = [
      { id: "mr1", api_key: "db-meta", provider: "meta", status: "active", cooldown_until: null, failure_count: 0 },
      { id: "co1", api_key: "db-coarena", provider: "coarena", status: "active", cooldown_until: null, failure_count: 0 },
    ];
    const keys = await getCerebrasKeys();
    expect(keys.map((k) => k.id)).toEqual(["mr1", "co1"]);
    expect(keys[0]).toMatchObject({ table: "provider_api_keys", name: "meta" });
  });
  it("the fallback chain skips Meta Model API and CoArena", async () => {
    vi.stubEnv("META_API_KEY", "mr-key");
    vi.stubEnv("COARENA_API_KEY", "co-key");
    vi.stubEnv("GEMINI_API_KEY", "gemini-key");
    vi.stubEnv("CEREBRAS_API_KEY", "cb-key");
    const keys = await getCerebrasFallbackKeys();
    expect(keys.map((k) => k.name ?? k.provider ?? "cerebras")).toEqual(["cerebras", "gemini"]);
  });
  it("a CoArena env key comes after pool keys, not instead of them", async () => {
    vi.stubEnv("SUPABASE_URL", "https://db.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    fixture.rows = [
      { id: "co1", api_key: "db-coarena", provider: "coarena", status: "active", cooldown_until: null, failure_count: 0 },
    ];
    vi.stubEnv("COARENA_API_KEY", "env-coarena");
    const keys = await getCerebrasKeys();
    expect(keys.map((k) => k.id)).toEqual(["co1", "env-coarena"]);
  });
  it("a cooling Cerebras key is still returned when it is the only key", async () => {
    vi.stubEnv("SUPABASE_URL", "https://db.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    fixture.rows = [
      { id: "c1", api_key: "cooling", provider: "cerebras", status: "active", cooldown_until: new Date(Date.now() + 60000).toISOString(), failure_count: 1, last_used_at: null },
    ];
    // The mock chain returns the same rows for every provider query; the
    // CoArena/free-provider passes see no matching provider rows, so the
    // cooling Cerebras key is the only candidate.
    const keys = await getCerebrasKeys();
    expect(keys.map((k) => k.id)).toEqual(["c1"]);
  });
});

describe("markCerebrasUse / markCerebrasFailure — env keys are no-ops", () => {
  it("does nothing for env keys", async () => {
    const envKey = { id: "env", table: "env" as const, api_key: "k", failure_count: 0 };
    await expect(markCerebrasUse(envKey)).resolves.toBeUndefined();
    await expect(markCerebrasFailure(envKey, 500, "boom")).resolves.toBeUndefined();
    expect(fixture.writes).toHaveLength(0);
  });
});

describe("markCerebrasFailure — database keys", () => {
  beforeEach(() => {
    vi.stubEnv("SUPABASE_URL", "https://db.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-11T10:00:00Z"));
    vi.spyOn(Math, "random").mockReturnValue(0.5); // jitter centre: exact cooldowns
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const dbKey = (over: Record<string, unknown> = {}) => ({
    id: "c1",
    table: "provider_api_keys" as const,
    api_key: "k",
    failure_count: 2,
    ...over,
  });
  it("a 402 opens the breaker long (3rd strike: 2h) and keeps it active", async () => {
    await markCerebrasFailure(dbKey(), 402, "out of credit");
    const write = fixture.writes[0] as Record<string, unknown>;
    expect(write.failure_count).toBe(3);
    expect(write.last_error).toBe("upstream_402");
    expect(write.status).toBe("active");
    expect(write.cooldown_until).toBe("2026-12-11T12:00:00.000Z");
  });
  it("a 429 cools medium (3rd strike: 20m)", async () => {
    await markCerebrasFailure(dbKey(), 429, "slow");
    const write = fixture.writes[0] as Record<string, unknown>;
    expect(write.status).toBe("active");
    expect(write.cooldown_until).toBe("2026-12-11T10:20:00.000Z");
  });
  it("a 500 cools short (3rd strike: 120s)", async () => {
    await markCerebrasFailure(dbKey(), 500, "boom");
    expect((fixture.writes[0] as Record<string, unknown>).cooldown_until).toBe(
      "2026-12-11T10:02:00.000Z",
    );
  });
  it("a 401 disables the key outright", async () => {
    await markCerebrasFailure(dbKey(), 401, "bad key");
    const write = fixture.writes[0] as Record<string, unknown>;
    expect(write.status).toBe("disabled");
    expect(write.cooldown_until).toBeNull();
  });
  it("a 403 disables the key outright", async () => {
    await markCerebrasFailure(dbKey(), 403, "forbidden");
    expect((fixture.writes[0] as Record<string, unknown>).status).toBe("disabled");
  });
  it("a Retry-After value overrides the default cooldown", async () => {
    await markCerebrasFailure(dbKey(), 429, "slow", 45);
    expect((fixture.writes[0] as Record<string, unknown>).cooldown_until).toBe(
      "2026-12-11T10:00:45.000Z",
    );
  });
  it("a CoArena 500 cools short like any 5xx (3rd strike: 120s)", async () => {
    await markCerebrasFailure(dbKey({ provider: "coarena" }), 500, "busy");
    expect((fixture.writes[0] as Record<string, unknown>).cooldown_until).toBe(
      "2026-12-11T10:02:00.000Z",
    );
  });
  it("a CoArena 429 cools medium (3rd strike: 20m)", async () => {
    await markCerebrasFailure(dbKey({ provider: "coarena" }), 429, "quota");
    expect((fixture.writes[0] as Record<string, unknown>).cooldown_until).toBe(
      "2026-12-11T10:20:00.000Z",
    );
  });
  it("markCerebrasUse stamps last_used_at and resets failures", async () => {
    await markCerebrasUse(dbKey());
    const write = fixture.writes[0] as Record<string, unknown>;
    expect(write.failure_count).toBe(0);
    expect(write.last_error).toBeNull();
    expect(typeof write.last_used_at).toBe("string");
  });
});

import { genericCompatProviders, SUPPORTED_PROVIDER_NAMES } from "./cerebrasKey";

describe("more fallback sources", () => {
  it("known provider names work from a pool row with no code change", async () => {
    vi.stubEnv("SUPABASE_URL", "https://db.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    fixture.rows = [
      { id: "ds1", api_key: "db-deepseek", provider: "deepseek", status: "active", cooldown_until: null, failure_count: 0 },
    ];
    const keys = await getFreeProviderKeys();
    expect(keys.map((k) => k.name)).toEqual(["deepseek"]);
    expect(keys[0].url).toContain("api.deepseek.com");
    expect(SUPPORTED_PROVIDER_NAMES).toContain("deepseek");
    expect(SUPPORTED_PROVIDER_NAMES).toContain("meta");
  });

  it("a generic OpenAI-compatible provider from CEYO_COMPAT_PROVIDERS joins the pool", async () => {
    vi.stubEnv("SUPABASE_URL", "https://db.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    vi.stubEnv("CEYO_COMPAT_PROVIDERS", JSON.stringify([
      { name: "myhost", url: "https://myhost.example/v1/chat/completions", models: ["host-model"] },
      { name: "meta", url: "https://evil.example/chat", models: ["x"] },
      { name: "bad", url: "http://insecure.example/chat", models: ["x"] },
      { name: "nomodels", url: "https://ok.example/chat", models: [] },
    ]));
    expect(genericCompatProviders().map((p) => p.name)).toEqual(["myhost"]);
    fixture.rows = [
      { id: "h1", api_key: "db-host", provider: "myhost", status: "active", cooldown_until: null, failure_count: 0 },
    ];
    const keys = await getFreeProviderKeys();
    expect(keys.map((k) => k.name)).toEqual(["myhost"]);
    expect(keys[0]).toMatchObject({ url: "https://myhost.example/v1/chat/completions", models: ["host-model"] });
  });

  it("Cloudflare Workers AI: account id fills the endpoint, pool token joins", async () => {
    vi.stubEnv("SUPABASE_URL", "https://db.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    vi.stubEnv("CEYO_CLOUDFLARE_ACCOUNT_ID", "acct123");
    fixture.rows = [
      { id: "cf1", api_key: "db-cloudflare", provider: "cloudflare", status: "active", cooldown_until: null, failure_count: 0 },
    ];
    const keys = await getFreeProviderKeys();
    expect(keys.map((k) => k.name)).toEqual(["cloudflare"]);
    expect(keys[0]).toMatchObject({
      id: "cf1",
      table: "provider_api_keys",
      provider: "compat",
      url: "https://api.cloudflare.com/client/v4/accounts/acct123/ai/v1/chat/completions",
      models: ["@cf/meta/llama-3.3-70b-instruct-fp8-fast", "@cf/meta/llama-3.1-8b-instruct-fast"],
    });
    expect(SUPPORTED_PROVIDER_NAMES).toContain("cloudflare");
  });

  it("Cloudflare without an account id is skipped cleanly, others still serve", async () => {
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "cf-token");
    vi.stubEnv("GEMINI_API_KEY", "gemini-key");
    const keys = await getFreeProviderKeys(null);
    expect(keys.map((k) => k.name)).toEqual(["gemini"]);
    // A malformed account id is treated as missing, never interpolated.
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "bad/id?x=1");
    expect((await getFreeProviderKeys(null)).map((k) => k.name)).toEqual(["gemini"]);
  });

  it("Cloudflare env token + CLOUDFLARE_MODELS override", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "acct456");
    vi.stubEnv("CLOUDFLARE_API_KEY", "cf-env-token");
    vi.stubEnv("CLOUDFLARE_MODELS", "@cf/meta/llama-3.1-8b-instruct-fast");
    const keys = await getFreeProviderKeys(null);
    expect(keys.map((k) => k.name)).toEqual(["cloudflare"]);
    expect(keys[0]).toMatchObject({
      id: "env-cloudflare",
      url: "https://api.cloudflare.com/client/v4/accounts/acct456/ai/v1/chat/completions",
      models: ["@cf/meta/llama-3.1-8b-instruct-fast"],
    });
  });

  it("invalid CEYO_COMPAT_PROVIDERS is ignored, never fatal", () => {
    vi.stubEnv("CEYO_COMPAT_PROVIDERS", "not json");
    expect(genericCompatProviders()).toEqual([]);
  });

  it("env keys get an in-memory breaker: a dead env key stops leading", async () => {
    vi.stubEnv("DEEPSEEK_API_KEY", "env-deepseek");
    const [key] = await getFreeProviderKeys(null);
    expect(key.name).toBe("deepseek");
    await markCerebrasFailure(key, 402, "insufficient_quota");
    // Cooling env key is excluded from the ready list…
    expect(await getFreeProviderKeys(null)).toEqual([]);
    // …but still present as a last-resort probe when asked.
    expect((await getFreeProviderKeys(null, true)).map((k) => k.id)).toEqual(["env-deepseek"]);
    await markCerebrasUse(key);
    expect((await getFreeProviderKeys(null)).map((k) => k.id)).toEqual(["env-deepseek"]);
  });

  it("cooling keys form a bounded last-resort tail behind healthy providers", async () => {
    vi.stubEnv("SUPABASE_URL", "https://db.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    const soon = new Date(Date.now() + 5 * 60_000).toISOString();
    fixture.rows = [
      { id: "mr1", api_key: "db-meta", provider: "meta", status: "active", cooldown_until: soon, failure_count: 3 },
      { id: "g1", api_key: "db-gemini", provider: "gemini", status: "active", cooldown_until: null, failure_count: 0 },
    ];
    const keys = await getCerebrasKeys();
    // Healthy Gemini serves; cooling Meta is only a tail probe.
    expect(keys.map((k) => k.id)).toEqual(["g1", "mr1"]);
  });
});
