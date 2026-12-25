import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  getUser: vi.fn(), profile: vi.fn(), rpc: vi.fn(), nav: vi.fn(),
  insertMessage: vi.fn(), addAgent: vi.fn(), updateProfile: vi.fn(),
}));
vi.mock("react-router-dom", () => ({ useNavigate: () => mocks.nav }));
vi.mock("@/lib/agentsky/store", () => ({
  workspace: { addAgent: mocks.addAgent },
  loadWorkspace: vi.fn(async () => {}),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getUser: mocks.getUser },
  rpc: mocks.rpc,
  from: (table: string) => {
    if (table === "messages") return {
      select: () => ({ eq: () => ({ contains: () => ({ limit: async () => ({ data: [], error: null }) }) }) }),
      insert: mocks.insertMessage,
    };
    if (table === "bots") return {
      select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { look: {} }, error: null }) }) }) }),
      update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
    };
    return {
      select: () => ({ eq: () => ({ maybeSingle: mocks.profile }) }),
      update: mocks.updateProfile,
    };
  },
} }));
import OnboardingPage from "./OnboardingPage";
afterEach(() => { cleanup(); vi.clearAllMocks(); localStorage.clear(); });

/** Load profile first, then the post-RPC verification read. */
const signedIn = (profile: Record<string, unknown>) => {
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user" } }, error: null });
  mocks.profile
    .mockResolvedValueOnce({ data: profile, error: null })
    .mockResolvedValue({ data: { display_name: profile.display_name, onboarding_completed: true }, error: null });
  mocks.updateProfile.mockReturnValue({ eq: () => ({ select: async () => ({ data: [{ id: "user" }], error: null }) }) });
  mocks.rpc.mockImplementation(async (name: string) =>
    name === "open_bot_thread" ? { data: { id: "session-1" }, error: null } : { data: "bot-1", error: null });
  mocks.insertMessage.mockResolvedValue({ error: null });
};
const throughSlides = async (bot = "Nova") => {
  fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
  fireEvent.change(await screen.findByLabelText("Bot name"), { target: { value: bot } });
  fireEvent.click(screen.getByRole("button", { name: "Drop shape" }));
  fireEvent.click(screen.getByRole("button", { name: "Pink colour" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await screen.findByPlaceholderText("Search apps");
};

describe("signup slides", () => {
  it("does not redirect to setup or auth on an account network failure", async () => {
    mocks.getUser.mockRejectedValueOnce(new Error("Network failed"));
    render(<OnboardingPage />);
    await screen.findByRole("alert");
    expect(mocks.nav).not.toHaveBeenCalled();
    signedIn({ display_name: "Test", age: 30, onboarding_completed: false });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByRole("heading", { name: "Welcome to Ceyo" });
    expect(mocks.getUser).toHaveBeenCalledTimes(2);
  });

  it("creates the named bot with the picked shape/colour and real age, seeds greeting + connect card for picked apps only, and enters the real chat", async () => {
    signedIn({ display_name: "Test User", age: 30, onboarding_completed: false });
    render(<OnboardingPage />);
    await throughSlides();
    fireEvent.change(screen.getByPlaceholderText("Search apps"), { target: { value: "gmail" } });
    fireEvent.click(await screen.findByRole("button", { name: "Gmail" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue with 1 app" }));
    await waitFor(() => expect(mocks.nav).toHaveBeenCalledWith("/?chat=bot:bot-1"));
    expect(mocks.nav).toHaveBeenCalledWith("/", { replace: true });
    const complete = mocks.rpc.mock.calls.find(([name]) => name === "complete_onboarding");
    expect(complete?.[1]).toMatchObject({
      p_name: "Test User",
      p_age: 30,
      p_bot_name: "Nova",
      p_look: { color: "rose", shape: "landing-ceyo", hex: "#ff309b" },
    });
    // Profile was already complete: no invites overwrite, no username ask.
    expect(mocks.updateProfile).not.toHaveBeenCalled();
    expect(mocks.addAgent).toHaveBeenCalledWith(expect.objectContaining({ id: "bot-1", name: "Nova", isDefault: true }));
    expect(mocks.insertMessage).toHaveBeenCalledTimes(1);
    const row = mocks.insertMessage.mock.calls[0][0];
    expect(row).toMatchObject({ conversation_id: "session-1", user_id: "user", role: "assistant" });
    expect(row.content).toContain("Hey Test. I'm Nova");
    expect(row.content).toContain("connect to Gmail");
    const transcript = JSON.stringify(row.metadata.transcript);
    expect(transcript).toContain("connect_app");
    expect(transcript).toContain("Gmail");
    expect(transcript).not.toContain("Slack");
    // The picked look is stored for the primary bot avatar.
    expect(JSON.parse(localStorage.getItem("ceyo_bot_looks_v1") || "{}")["bot-1"]).toEqual({ shape: "landing-ceyo", hex: "#ff309b" });
  });

  it("skipping apps still greets, with no connect card", async () => {
    signedIn({ display_name: "Test", age: 41, onboarding_completed: false });
    render(<OnboardingPage />);
    await throughSlides("Ceyo");
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    await waitFor(() => expect(mocks.nav).toHaveBeenCalledWith("/?chat=bot:bot-1"));
    expect(mocks.nav).toHaveBeenCalledWith("/", { replace: true });
    const row = mocks.insertMessage.mock.calls[0][0];
    expect(row.content).toContain("main thing you want me on");
    expect(JSON.stringify(row.metadata.transcript)).not.toContain("connect_app");
  });

  it("keeps profile completion (name + real age + group privacy, no username) as one extra slide when missing, and retries after failure", async () => {
    signedIn({ display_name: "Test", age: null, onboarding_completed: false });
    let completes = 0;
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "open_bot_thread") return { data: { id: "session-1" }, error: null };
      completes += 1;
      return completes > 1 ? { data: "bot-1", error: null } : { data: null, error: { message: "Failed" } };
    });
    render(<OnboardingPage />);
    await throughSlides();
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    const ageInput = await screen.findByLabelText("Your age");
    expect(screen.queryByLabelText("Username")).toBeNull();
    expect(screen.getByRole("button", { name: "Get Started" })).toBeDisabled();
    fireEvent.change(ageInput, { target: { value: "17" } });
    expect(screen.getByRole("button", { name: "Get Started" })).not.toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Get Started" }));
    await screen.findByRole("alert");
    expect(mocks.nav).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Get Started" }));
    await waitFor(() => expect(mocks.nav).toHaveBeenCalledWith("/?chat=bot:bot-1"));
    expect(mocks.nav).toHaveBeenCalledWith("/", { replace: true });
    const calls = mocks.rpc.mock.calls.filter(([name]) => name === "complete_onboarding");
    expect(calls).toHaveLength(2);
    expect(calls[1][1]).toMatchObject({ p_name: "Test", p_age: 17, p_bot_name: "Nova" });
    // Group-invite choice (default Contacts) saved after the RPC.
    expect(mocks.updateProfile).toHaveBeenCalledWith({ group_invites: "contacts" });
  });
});
