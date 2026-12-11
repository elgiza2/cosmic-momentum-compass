import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { authenticate } from "./auth.server";

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(),
}));

const mockedCreateClient = vi.mocked(createClient);

const OLD_URL = process.env.SUPABASE_URL;
const OLD_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;

const setEnv = (url: string | undefined, key: string | undefined) => {
  if (url === undefined) delete process.env.SUPABASE_URL;
  else process.env.SUPABASE_URL = url;
  if (key === undefined) delete process.env.SUPABASE_PUBLISHABLE_KEY;
  else process.env.SUPABASE_PUBLISHABLE_KEY = key;
};

const mockUser = (user: { id: string } | null, error: unknown = null) => {
  const getUser = vi.fn(async () => ({ data: { user }, error }));
  mockedCreateClient.mockReturnValue({ auth: { getUser } } as never);
  return { createClient: mockedCreateClient, getUser };
};

afterEach(() => {
  setEnv(OLD_URL, OLD_KEY);
  vi.clearAllMocks();
});

describe("authenticate", () => {
  it("throws when the request has no Bearer token", async () => {
    await expect(authenticate(new Request("https://example.com"))).rejects.toThrow("Please sign in");
    await expect(authenticate(new Request("https://example.com", { headers: { authorization: "Token abc" } }))).rejects.toThrow("Please sign in");
    await expect(authenticate(new Request("https://example.com", { headers: { authorization: "Bearer " } }))).rejects.toThrow("Please sign in");
  });
  it("falls back to the public project config when server env is missing", async () => {
    setEnv(undefined, undefined);
    const { createClient } = mockUser({ id: "user-42" });
    const req = new Request("https://example.com", { headers: { authorization: "Bearer x" } });
    const out = await authenticate(req);
    expect(out.userId).toBe("user-42");
    expect(createClient).toHaveBeenCalledWith(
      "https://kcrssdgsefhpzoidlhhm.supabase.co",
      expect.stringMatching(/^sb_publishable_/),
      expect.anything(),
    );
  });
  it("returns the db client and user id for a valid token", async () => {
    setEnv("https://x.supabase.co", "pub-key");
    const { createClient, getUser } = mockUser({ id: "user-42" });
    const req = new Request("https://example.com", { headers: { authorization: "Bearer tok-123" } });
    const out = await authenticate(req);
    expect(out.userId).toBe("user-42");
    expect(out.db).toBeDefined();
    expect(createClient).toHaveBeenCalledWith(
      "https://x.supabase.co",
      "pub-key",
      expect.objectContaining({ auth: { persistSession: false, autoRefreshToken: false } }),
    );
    expect(getUser).toHaveBeenCalledWith("tok-123");
  });
  it("throws when getUser reports an error", async () => {
    setEnv("https://x.supabase.co", "pub-key");
    mockUser(null, new Error("invalid token"));
    const req = new Request("https://example.com", { headers: { authorization: "Bearer bad" } });
    await expect(authenticate(req)).rejects.toThrow("Please sign in");
  });
  it("throws when getUser returns no user", async () => {
    setEnv("https://x.supabase.co", "pub-key");
    mockUser(null);
    const req = new Request("https://example.com", { headers: { authorization: "Bearer bad" } });
    await expect(authenticate(req)).rejects.toThrow("Please sign in");
  });
  it("passes the token through to the client headers", async () => {
    setEnv("https://x.supabase.co", "pub-key");
    const { createClient } = mockUser({ id: "u1" });
    await authenticate(new Request("https://example.com", { headers: { authorization: "Bearer tok-9" } }));
    const options = createClient.mock.calls[0][2] as { global: { headers: Record<string, string> } };
    expect(options.global.headers.Authorization).toBe("Bearer tok-9");
  });
});
