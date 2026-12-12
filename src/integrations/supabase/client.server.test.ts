/** @vitest-environment node */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockCreateClient } = vi.hoisted(() => ({ mockCreateClient: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mockCreateClient }));

const OLD_URL = process.env.SUPABASE_URL;
const OLD_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

async function freshAdminModule() {
  vi.resetModules();
  // Return the module, not the Proxy: returning a Proxy from an async
  // function reads `.then` on it (promise resolution) and trips the
  // lazy client creation. Destructure supabaseAdmin at the call site.
  return import("./client.server");
}

describe("supabaseAdmin (server)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateClient.mockReturnValue({ auth: { admin: {} } });
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.CEYO_SUPABASE_URL;
    delete process.env.CEYO_SERVICE_ROLE_KEY;
  });
  afterEach(() => {
    process.env.SUPABASE_URL = OLD_URL;
    process.env.SUPABASE_SERVICE_ROLE_KEY = OLD_KEY;
    delete process.env.CEYO_SUPABASE_URL;
    delete process.env.CEYO_SERVICE_ROLE_KEY;
  });

  it("throws when both env vars are missing", async () => {
    const { supabaseAdmin: admin } = await freshAdminModule();
    expect(() => (admin as { auth: unknown }).auth).toThrow(
      "Missing Supabase environment variable(s): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY. Connect Supabase in Lovable Cloud.",
    );
  });

  it("throws naming only the missing var", async () => {
    process.env.SUPABASE_URL = "https://test.supabase.co";
    const { supabaseAdmin: admin } = await freshAdminModule();
    expect(() => (admin as { auth: unknown }).auth).toThrow(
      "Missing Supabase environment variable(s): SUPABASE_SERVICE_ROLE_KEY. Connect Supabase in Lovable Cloud.",
    );
  });

  it("creates the client once with the service role key and no session persistence", async () => {
    process.env.SUPABASE_URL = "https://test.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_testkey";
    const { supabaseAdmin: admin } = await freshAdminModule();
    void (admin as { auth: unknown }).auth;
    void (admin as { from: unknown }).from;
    expect(mockCreateClient).toHaveBeenCalledTimes(1);
    const [url, key, opts] = mockCreateClient.mock.calls[0];
    expect(url).toBe("https://test.supabase.co");
    expect(key).toBe("sb_secret_testkey");
    expect(opts.auth).toEqual({ storage: undefined, persistSession: false, autoRefreshToken: false });
    expect(typeof opts.global.fetch).toBe("function");
  });

  it("falls back to CEYO_* aliases when SUPABASE_* names are reserved", async () => {
    process.env.CEYO_SUPABASE_URL = "https://ceyo.supabase.co";
    process.env.CEYO_SERVICE_ROLE_KEY = "sb_secret_ceyo";
    const { supabaseAdmin: admin } = await freshAdminModule();
    void (admin as { auth: unknown }).auth;
    expect(mockCreateClient).toHaveBeenCalledTimes(1);
    expect(mockCreateClient.mock.calls[0][0]).toBe("https://ceyo.supabase.co");
    expect(mockCreateClient.mock.calls[0][1]).toBe("sb_secret_ceyo");
  });

  it("the fetch wrapper sets apikey and drops a Bearer new-style key", async () => {
    process.env.SUPABASE_URL = "https://test.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_testkey";
    const { supabaseAdmin: admin } = await freshAdminModule();
    void (admin as { auth: unknown }).auth;
    const wrapped = mockCreateClient.mock.calls[0][2].global.fetch as typeof fetch;
    const seen: { url: string; headers: Record<string, string> }[] = [];
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async (input: unknown, init?: RequestInit) => {
      seen.push({ url: String(input), headers: Object.fromEntries(new Headers(init?.headers as HeadersInit)) });
      return new Response("{}");
    }));
    try {
      await wrapped("https://test.supabase.co/rest/v1/x", {
        headers: { Authorization: "Bearer sb_secret_testkey" },
      });
      expect(seen[0].headers.apikey).toBe("sb_secret_testkey");
      expect(seen[0].headers.authorization).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("the fetch wrapper keeps a legacy JWT bearer", async () => {
    process.env.SUPABASE_URL = "https://test.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "eyJhbGciOiJIUzI1NiJ9.legacy";
    const { supabaseAdmin: admin } = await freshAdminModule();
    void (admin as { auth: unknown }).auth;
    const wrapped = mockCreateClient.mock.calls[0][2].global.fetch as typeof fetch;
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async (_input: unknown, init?: RequestInit) => {
      const headers = new Headers(init?.headers as HeadersInit);
      expect(headers.get("authorization")).toBe("Bearer eyJhbGciOiJIUzI1NiJ9.legacy");
      expect(headers.get("apikey")).toBe("eyJhbGciOiJIUzI1NiJ9.legacy");
      return new Response("{}");
    }));
    try {
      await wrapped("https://test.supabase.co/rest/v1/x", {
        headers: { Authorization: "Bearer eyJhbGciOiJIUzI1NiJ9.legacy" },
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
