import { describe, expect, it, vi, beforeEach } from "vitest";

const holder = vi.hoisted(() => ({
  auth: { getUser: vi.fn(), getSession: vi.fn() } as {
    getUser: ReturnType<typeof vi.fn>;
    getSession: ReturnType<typeof vi.fn>;
  },
}));
vi.mock("./client", () => ({ supabase: { get auth() { return holder.auth; } } }));

// patchSupabaseAuth keeps a module-level `patched` flag and replaces
// auth.getUser/getSession with plain wrapper functions, so every test
// re-imports the module fresh, configures the ORIGINAL mocks before
// patching, and asserts call counts on those originals.
async function freshPatch() {
  vi.resetModules();
  holder.auth = { getUser: vi.fn(), getSession: vi.fn() };
  const origGetUser = holder.auth.getUser;
  const origGetSession = holder.auth.getSession;
  origGetUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
  origGetSession.mockResolvedValue({ data: { session: { access_token: "tok" } }, error: null });
  const mod = await import("./patchAuth");
  return { patch: mod.patchSupabaseAuth, auth: holder.auth, origGetUser, origGetSession };
}

describe("patchSupabaseAuth", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("passes through a successful getUser", async () => {
    const { patch, auth, origGetUser } = await freshPatch();
    patch();
    const res = await auth.getUser();
    expect(res).toEqual({ data: { user: { id: "u1" } }, error: null });
    expect(origGetUser).toHaveBeenCalledTimes(1);
  });

  it("passes through a successful getSession", async () => {
    const { patch, auth } = await freshPatch();
    patch();
    const res = await auth.getSession();
    expect(res).toEqual({ data: { session: { access_token: "tok" } }, error: null });
  });

  it("retries a transient failure and then succeeds", async () => {
    const { patch, auth, origGetUser } = await freshPatch();
    origGetUser
      .mockRejectedValueOnce(new Error("Failed to fetch"))
      .mockResolvedValueOnce({ data: { user: { id: "u2" } }, error: null });
    patch();
    const res = await auth.getUser();
    expect(res).toEqual({ data: { user: { id: "u2" } }, error: null });
    expect(origGetUser).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["Failed to fetch"],
    ["NetworkError when attempting to fetch resource."],
    ["Load failed"],
    ["fetch failed"],
    ["Network request failed"],
    ["FAILED TO FETCH"],
  ])("treats %s as transient", async (message) => {
    const { patch, auth, origGetUser } = await freshPatch();
    origGetUser
      .mockRejectedValueOnce(new Error(message))
      .mockResolvedValueOnce({ data: { user: { id: "u3" } }, error: null });
    patch();
    const res = await auth.getUser();
    expect((res as { data: { user: { id: string } } }).data.user.id).toBe("u3");
  });

  it("does not retry a non-transient error and surfaces it (not signed-out)", async () => {
    const { patch, auth, origGetUser } = await freshPatch();
    origGetUser.mockRejectedValue(new Error("Invalid API key"));
    patch();
    const res = await auth.getUser();
    expect(res.data).toEqual({ user: null });
    expect((res as { error: Error }).error.message).toBe("Invalid API key");
    expect(origGetUser).toHaveBeenCalledTimes(1);
  });

  it("falls back to no session after three transient failures", async () => {
    const { patch, auth, origGetSession } = await freshPatch();
    origGetSession.mockRejectedValue(new Error("Failed to fetch"));
    patch();
    const res = await auth.getSession();
    expect(res.data).toEqual({ session: null });
    expect((res as { error: Error }).error.message).toBe("Failed to fetch");
    expect(origGetSession).toHaveBeenCalledTimes(3);
  });

  it("is idempotent: a second patch does not double-wrap", async () => {
    const { patch, auth, origGetUser } = await freshPatch();
    patch();
    patch();
    await auth.getUser();
    expect(origGetUser).toHaveBeenCalledTimes(1);
  });
});
