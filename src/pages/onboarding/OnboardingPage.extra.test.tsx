/**
 * Extra coverage for the approved signup slides (welcome → name/shape/
 * colour → apps → real bot chat, with profile completion as one extra
 * slide only when name/age are missing). Preserves the semantics of the
 * old two-step setup tests: a real entered age is required and sent
 * exactly, username is never asked (Settings-only), and already having
 * bots never skips setup for an account that never completed it.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  nav: vi.fn(),
  getUser: vi.fn(),
  profile: vi.fn(),
  rpc: vi.fn(),
  insertMessage: vi.fn(),
  addAgent: vi.fn(),
  updateProfile: vi.fn(),
  toAvatar: vi.fn(),
  savedName: "Hamza",
  existingBots: 0,
}));

vi.mock("react-router-dom", () => ({ useNavigate: () => mocks.nav }));
vi.mock("@/lib/agentsky/store", () => ({
  workspace: { addAgent: mocks.addAgent },
  loadWorkspace: vi.fn(async () => {}),
}));
vi.mock("@/lib/paywallFont", () => ({ loadPaywallFont: () => {} }));
// The real 1,030-app catalogue is covered by OnboardingPage.test.tsx; here
// a tiny catalogue keeps these semantics tests fast and deterministic.
vi.mock("@/lib/integrationsData", () => ({
  integrations: [
    { app: "gmail", name: "Gmail", description: "Email" },
    { app: "slack", name: "Slack", description: "Chat" },
    { app: "notion", name: "Notion", description: "Docs" },
  ],
}));
vi.mock("@/components/chat/integrations/IntegrationRow", () => ({
  IntegrationLogo: ({ item }: { item: { name: string } }) => <span>{item.name[0]}</span>,
}));
vi.mock("@/lib/profile/avatar", () => ({ toAvatar: mocks.toAvatar }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: mocks.getUser },
    rpc: mocks.rpc,
    from: (table: string) => {
      if (table === "messages") return {
        select: () => ({ eq: () => ({ contains: () => ({ limit: async () => ({ data: [], error: null }) }) }) }),
        insert: mocks.insertMessage,
      };
      if (table === "bots") return {
        // Count-shaped reads report the pre-existing bots; the finish path
        // reads the new bot's look row. Either way, existing bots must not
        // short-circuit setup (asserted below).
        select: () => ({
          eq: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: { look: {} }, error: null }) }),
            maybeSingle: async () => ({ data: { look: {} }, error: null }),
            then: (resolve: (v: unknown) => void) => resolve({ count: mocks.existingBots, error: null }),
          }),
        }),
        update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
      };
      return {
        select: () => ({ eq: () => ({ maybeSingle: mocks.profile }) }),
        update: mocks.updateProfile,
      };
    },
  },
}));

import OnboardingPage from "./OnboardingPage";

/** Signed-in account; profile read first, then the post-RPC verify read. */
function setupSignedIn(profileOver: Record<string, unknown> = {}, bots = 0) {
  mocks.existingBots = bots;
  mocks.savedName = typeof profileOver.display_name === "string" && profileOver.display_name
    ? profileOver.display_name
    : "Hamza";
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1", email: "h@example.com" } }, error: null });
  mocks.profile
    .mockResolvedValueOnce({
      data: { display_name: "Hamza", avatar_url: null, onboarding_completed: false, username: null, age: 30, ...profileOver },
      error: null,
    })
    .mockImplementation(async () => ({
      data: { display_name: mocks.savedName, onboarding_completed: true },
      error: null,
    }));
  mocks.updateProfile.mockReturnValue({
    eq: () => ({ select: async () => ({ data: [{ id: "user-1" }], error: null }) }),
  });
  mocks.rpc.mockImplementation(async (name: string) =>
    name === "open_bot_thread" ? { data: { id: "session-1" }, error: null } : { data: "bot-1", error: null });
  mocks.insertMessage.mockResolvedValue({ error: null });
}

/** Welcome → name-the-bot → apps slide. */
async function throughSlides(bot = "Ceyo") {
  fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
  fireEvent.change(await screen.findByLabelText("Bot name"), { target: { value: bot } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await screen.findByPlaceholderText("Search apps");
}

describe("OnboardingPage (signup slides) — extra", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.savedName = "Hamza";
    mocks.existingBots = 0;
  });
  afterEach(() => { cleanup(); localStorage.clear(); });

  it("shows the loading state while the account loads", () => {
    mocks.getUser.mockImplementation(() => new Promise(() => {}));
    render(<OnboardingPage />);
    expect(screen.getByLabelText("Preparing setup")).toBeTruthy();
    expect(screen.getByText("Ceyo")).toBeTruthy();
  });

  it("shows the load error with a retry button when the profile fails", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mocks.profile.mockResolvedValue({ data: null, error: new Error("down") });
    render(<OnboardingPage />);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load your account. Try again."));
    expect(screen.getByText("Retry")).toBeTruthy();
    expect(mocks.nav).not.toHaveBeenCalled();
  });

  it("runs setup with blank fields when the profile row is missing", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mocks.profile
      .mockResolvedValueOnce({ data: null, error: null })
      .mockImplementation(async () => ({ data: { display_name: mocks.savedName, onboarding_completed: true }, error: null }));
    mocks.updateProfile.mockReturnValue({
      eq: () => ({ select: async () => ({ data: [{ id: "u1" }], error: null }) }),
    });
    mocks.rpc.mockImplementation(async (name: string) =>
      name === "open_bot_thread" ? { data: { id: "session-1" }, error: null } : { data: "bot-1", error: null });
    mocks.insertMessage.mockResolvedValue({ error: null });
    render(<OnboardingPage />);
    // Slides still run; the missing name/age land on the profile slide.
    await throughSlides();
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    expect(await screen.findByText("What should we call you?")).toBeTruthy();
    expect((screen.getByLabelText("Your name") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Your age") as HTMLInputElement).value).toBe("");
    expect(screen.queryByLabelText("Username")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(mocks.nav).not.toHaveBeenCalled();
  });

  it("redirects to signup when there is no signed-in user", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    render(<OnboardingPage />);
    await waitFor(() => expect(mocks.nav).toHaveBeenCalledWith("/auth?mode=signup", { replace: true }));
  });

  it("redirects home when onboarding is already completed with a username", async () => {
    setupSignedIn({ onboarding_completed: true, username: "hamza" });
    render(<OnboardingPage />);
    await waitFor(() => expect(mocks.nav).toHaveBeenCalledWith("/", { replace: true }));
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("still runs setup when the user already has bots but never completed it", async () => {
    setupSignedIn({}, 2);
    render(<OnboardingPage />);
    expect(await screen.findByRole("heading", { name: "Welcome to Ceyo" })).toBeTruthy();
    expect(mocks.nav).not.toHaveBeenCalled();
    // And it can finish: existing bots don't block creating the primary.
    await throughSlides();
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    await waitFor(() => expect(mocks.nav).toHaveBeenCalledWith("/?chat=bot:bot-1"));
    expect(mocks.rpc).toHaveBeenCalledWith("complete_onboarding", expect.objectContaining({ p_bot_name: "Ceyo" }));
  });

  it("complete profile: three slides only, no profile/username ask", async () => {
    setupSignedIn();
    render(<OnboardingPage />);
    expect(await screen.findByRole("heading", { name: "Welcome to Ceyo" })).toBeTruthy();
    await throughSlides();
    expect(screen.queryByLabelText("Username")).toBeNull();
    expect(screen.queryByText("What should we call you?")).toBeNull();
  });

  it("keeps bot-name Continue disabled until the bot has a name", async () => {
    setupSignedIn();
    render(<OnboardingPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    const input = await screen.findByLabelText("Bot name");
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    fireEvent.change(input, { target: { value: "Nova" } });
    expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled();
  });

  it("profile slide: name prefilled, group privacy, no username ask, and back", async () => {
    setupSignedIn({ age: null });
    render(<OnboardingPage />);
    await throughSlides();
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    expect(await screen.findByText("What should we call you?")).toBeTruthy();
    expect((screen.getByLabelText("Your name") as HTMLInputElement).value).toBe("Hamza");
    expect(screen.getByText("Who can add you to groups?")).toBeTruthy();
    expect(screen.queryByLabelText("Username")).toBeNull();
    fireEvent.click(screen.getByLabelText("Back"));
    expect(await screen.findByPlaceholderText("Search apps")).toBeTruthy();
  });

  it("keeps Get Started disabled until the name has two characters", async () => {
    setupSignedIn({ display_name: "", age: 30 });
    render(<OnboardingPage />);
    await throughSlides();
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    expect(await screen.findByText("What should we call you?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Get Started" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "H" } });
    expect(screen.getByRole("button", { name: "Get Started" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Ha" } });
    expect(screen.getByRole("button", { name: "Get Started" })).not.toBeDisabled();
  });

  it("switches the group-invite option and saves it on finish", async () => {
    setupSignedIn({ age: null });
    render(<OnboardingPage />);
    await throughSlides();
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    expect(await screen.findByText("Who can add you to groups?")).toBeTruthy();
    const nobody = screen.getByRole("radio", { name: "Nobody" });
    expect(nobody.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(nobody);
    expect(nobody.getAttribute("aria-checked")).toBe("true");
    fireEvent.change(screen.getByLabelText("Your age"), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Get Started" }));
    await waitFor(() => expect(mocks.nav).toHaveBeenCalledWith("/?chat=bot:bot-1"));
    expect(mocks.updateProfile).toHaveBeenCalledWith({ group_invites: "nobody" });
  });

  it("finishes setup, replaces onboarding with home, then enters the bot chat", async () => {
    setupSignedIn();
    render(<OnboardingPage />);
    await throughSlides();
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    await waitFor(() => expect(mocks.nav).toHaveBeenCalledWith("/?chat=bot:bot-1"));
    expect(mocks.nav).toHaveBeenCalledWith("/", { replace: true });
    expect(mocks.rpc).toHaveBeenCalledWith("complete_onboarding", expect.objectContaining({
      p_name: "Hamza", p_bot_name: "Ceyo", p_age: 30, p_type: "other",
    }));
    // Complete profile: no invites overwrite, and username is never written.
    expect(mocks.updateProfile).not.toHaveBeenCalled();
    expect(JSON.stringify(mocks.rpc.mock.calls)).not.toContain("username");
  });

  it("shows an error when finishing fails and stays on the slides", async () => {
    setupSignedIn();
    mocks.rpc.mockImplementation(async (name: string) =>
      name === "open_bot_thread"
        ? { data: { id: "session-1" }, error: null }
        : { data: null, error: new Error("boom") });
    render(<OnboardingPage />);
    await throughSlides();
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Couldn't finish setup. Try again."));
    expect(mocks.nav).not.toHaveBeenCalledWith("/", { replace: true });
    expect(mocks.nav).not.toHaveBeenCalledWith("/?chat=bot:bot-1");
  });

  it("completed without a username goes straight home (username is Settings-only)", async () => {
    setupSignedIn({ onboarding_completed: true, username: null });
    render(<OnboardingPage />);
    await waitFor(() => expect(mocks.nav).toHaveBeenCalledWith("/", { replace: true }));
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.updateProfile).not.toHaveBeenCalled();
  });

  it("requires a real entered age and sends exactly that age", async () => {
    setupSignedIn({ age: null });
    render(<OnboardingPage />);
    await throughSlides();
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    expect(await screen.findByText("What should we call you?")).toBeTruthy();
    // Name is prefilled, age is not: finishing stays blocked, nothing sent.
    expect(screen.getByRole("button", { name: "Get Started" })).toBeDisabled();
    expect(mocks.rpc).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Your age"), { target: { value: "17" } });
    expect(screen.getByRole("button", { name: "Get Started" })).not.toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Get Started" }));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith(
      "complete_onboarding", expect.objectContaining({ p_age: 17 }),
    ));
    await waitFor(() => expect(mocks.nav).toHaveBeenCalledWith("/?chat=bot:bot-1"));
  });

  it("rejects an out-of-range age instead of sending a fabricated one", async () => {
    setupSignedIn({ age: null });
    render(<OnboardingPage />);
    await throughSlides();
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    const age = await screen.findByLabelText("Your age");
    fireEvent.change(age, { target: { value: "0" } });
    expect(screen.getByRole("button", { name: "Get Started" })).toBeDisabled();
    fireEvent.change(age, { target: { value: "121" } });
    expect(screen.getByRole("button", { name: "Get Started" })).toBeDisabled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
