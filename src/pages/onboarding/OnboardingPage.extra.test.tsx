import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

const { mocks } = vi.hoisted(() => ({
  mocks: {
    nav: vi.fn(),
    getUser: vi.fn(),
    from: vi.fn(),
    rpc: vi.fn(),
    search: vi.fn(),
    setUsername: vi.fn(),
    toAvatar: vi.fn(),
  },
}));
vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();
  return { ...actual, useNavigate: () => mocks.nav };
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getUser: mocks.getUser }, from: mocks.from, rpc: mocks.rpc },
}));
vi.mock("@/lib/theme", () => ({ forceDarkTheme: () => () => {} }));
vi.mock("@/lib/paywallFont", () => ({ loadPaywallFont: () => {} }));
vi.mock("@/lib/profile/avatar", () => ({ toAvatar: mocks.toAvatar }));
vi.mock("@/lib/people/peopleApi", () => ({
  peopleApi: { search: mocks.search, setUsername: mocks.setUsername },
  normalizeUsername: (v: string) => v.toLowerCase().replace(/[^a-z0-9_]/g, ""),
  USERNAME_RE: /^[a-z0-9_]{3,20}$/,
}));

import OnboardingPage from "./OnboardingPage";

function setupSignedIn(profileOver: Record<string, unknown> = {}, bots = 0) {
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1", email: "h@example.com" } }, error: null });
  const profileChain = {
    maybeSingle: vi.fn().mockResolvedValue({
      data: { display_name: "Hamza", avatar_url: null, onboarding_completed: false, username: null, ...profileOver },
      error: null,
    }),
  };
  const selectChain = { eq: vi.fn().mockReturnValue(profileChain) };
  const updateChain = { eq: vi.fn().mockResolvedValue({ error: null }) };
  const botsChain = { eq: vi.fn().mockResolvedValue({ count: bots, error: null }) };
  mocks.from.mockImplementation((table: string) => {
    if (table === "profiles") {
      return { select: vi.fn().mockReturnValue(selectChain), update: vi.fn().mockReturnValue(updateChain) };
    }
    return { select: vi.fn().mockReturnValue(botsChain) };
  });
  mocks.search.mockResolvedValue([]);
  mocks.setUsername.mockResolvedValue(undefined);
  mocks.rpc.mockResolvedValue({ data: true, error: null });
}

describe("OnboardingPage — extra", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(cleanup);

  it("shows the loading state while the account loads", () => {
    mocks.getUser.mockImplementation(() => new Promise(() => {}));
    render(<MemoryRouter><OnboardingPage /></MemoryRouter>);
    expect(screen.getByLabelText("Preparing setup")).toBeTruthy();
    expect(screen.getByText("Ceyo")).toBeTruthy();
  });

  it("shows the load error with a retry button when the profile fails", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mocks.from.mockReturnValue({
      select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ maybeSingle: vi.fn().mockResolvedValue({ data: null, error: new Error("down") }) }) }),
    });
    render(<MemoryRouter><OnboardingPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load your account. Try again."));
    expect(screen.getByText("Retry")).toBeTruthy();
  });

  it("runs setup with blank fields when the profile row is missing", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mocks.from.mockImplementation((table: string) => table === "profiles"
      ? { select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) }) }), update: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) }) }
      : { select: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ count: 0, error: null }) }) });
    render(<MemoryRouter><OnboardingPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("What should we call you?")).toBeTruthy());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("redirects to signup when there is no signed-in user", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    render(<MemoryRouter><OnboardingPage /></MemoryRouter>);
    await waitFor(() => expect(mocks.nav).toHaveBeenCalledWith("/auth?mode=signup", { replace: true }));
  });

  it("redirects home when onboarding is already completed", async () => {
    setupSignedIn({ onboarding_completed: true });
    render(<MemoryRouter><OnboardingPage /></MemoryRouter>);
    await waitFor(() => expect(mocks.nav).toHaveBeenCalledWith("/", { replace: true }));
  });

  it("redirects home when the user already has bots", async () => {
    setupSignedIn({}, 2);
    render(<MemoryRouter><OnboardingPage /></MemoryRouter>);
    await waitFor(() => expect(mocks.nav).toHaveBeenCalledWith("/", { replace: true }));
  });

  it("shows step 1 with the profile name prefilled", async () => {
    setupSignedIn();
    render(<MemoryRouter><OnboardingPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("What should we call you?")).toBeTruthy());
    expect((screen.getByPlaceholderText("Your name") as HTMLInputElement).value).toBe("Hamza");
    expect(screen.getByText("1/2")).toBeTruthy();
  });

  it("keeps Continue disabled until the name has two characters", async () => {
    setupSignedIn({ display_name: "" });
    render(<MemoryRouter><OnboardingPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("What should we call you?")).toBeTruthy());
    expect((screen.getByText("Continue") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText("Your name"), { target: { value: "Ha" } });
    expect((screen.getByText("Continue") as HTMLButtonElement).disabled).toBe(false);
  });

  it("advances to the username step and back", async () => {
    setupSignedIn();
    render(<MemoryRouter><OnboardingPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("Continue")).toBeTruthy());
    fireEvent.click(screen.getByText("Continue"));
    await waitFor(() => expect(screen.getByText("Pick your handle")).toBeTruthy());
    expect(screen.getByText("2/2")).toBeTruthy();
    expect(screen.getByText("3–20 lowercase letters, numbers or _")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Back"));
    expect(screen.getByText("What should we call you?")).toBeTruthy();
  });

  it("checks username availability after typing", async () => {
    setupSignedIn();
    render(<MemoryRouter><OnboardingPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("Continue")).toBeTruthy());
    fireEvent.click(screen.getByText("Continue"));
    await waitFor(() => expect(screen.getByLabelText("Username")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "hamza" } });
    await waitFor(() => expect(screen.getByText("@hamza is available")).toBeTruthy(), { timeout: 3000 });
    expect(mocks.search).toHaveBeenCalledWith("hamza");
  });

  it("reports a taken username and blocks finishing", async () => {
    setupSignedIn();
    mocks.search.mockResolvedValue([{ id: "other-user", username: "hamza" }]);
    render(<MemoryRouter><OnboardingPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("Continue")).toBeTruthy());
    fireEvent.click(screen.getByText("Continue"));
    await waitFor(() => expect(screen.getByLabelText("Username")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "hamza" } });
    await waitFor(() => expect(screen.getByText("@hamza is already taken")).toBeTruthy(), { timeout: 3000 });
    expect((screen.getByText("Get Started") as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows the preset username as already set", async () => {
    setupSignedIn({ username: "hamza" });
    render(<MemoryRouter><OnboardingPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("Continue")).toBeTruthy());
    fireEvent.click(screen.getByText("Continue"));
    await waitFor(() => expect(screen.getByText("Your username is set")).toBeTruthy());
    expect((screen.getByLabelText("Username") as HTMLInputElement).disabled).toBe(true);
  });

  it("switches the group-invite option", async () => {
    setupSignedIn();
    render(<MemoryRouter><OnboardingPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("Continue")).toBeTruthy());
    fireEvent.click(screen.getByText("Continue"));
    await waitFor(() => expect(screen.getByText("Who can add you to groups?")).toBeTruthy());
    const nobody = screen.getByRole("radio", { name: "Nobody" });
    expect(nobody.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(nobody);
    expect(nobody.getAttribute("aria-checked")).toBe("true");
  });

  it("finishes setup and navigates home", async () => {
    setupSignedIn();
    render(<MemoryRouter><OnboardingPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("Continue")).toBeTruthy());
    fireEvent.click(screen.getByText("Continue"));
    await waitFor(() => expect(screen.getByLabelText("Username")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "hamza" } });
    await waitFor(() => expect(screen.getByText("@hamza is available")).toBeTruthy(), { timeout: 3000 });
    fireEvent.click(screen.getByText("Get Started"));
    await waitFor(() => expect(mocks.setUsername).toHaveBeenCalledWith("hamza"));
    expect(mocks.rpc).toHaveBeenCalledWith("complete_onboarding", expect.objectContaining({
      p_name: "Hamza", p_bot_name: "Ceyo", p_age: 22, p_type: "other",
    }));
    expect(mocks.nav).toHaveBeenCalledWith("/", { replace: true });
  });

  it("shows an error when finishing fails", async () => {
    setupSignedIn();
    mocks.rpc.mockResolvedValue({ data: null, error: new Error("boom") });
    render(<MemoryRouter><OnboardingPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("Continue")).toBeTruthy());
    fireEvent.click(screen.getByText("Continue"));
    await waitFor(() => expect(screen.getByLabelText("Username")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "hamza" } });
    await waitFor(() => expect(screen.getByText("@hamza is available")).toBeTruthy(), { timeout: 3000 });
    fireEvent.click(screen.getByText("Get Started"));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Couldn't finish setup. Try again."));
    expect(mocks.nav).not.toHaveBeenCalledWith("/", { replace: true });
  });

  it("reports a taken username from the finish call", async () => {
    setupSignedIn();
    // setUsername is the step that throws a taken error; the RPC failure
    // path is generic ("Setup failed") and shows the generic message.
    mocks.setUsername.mockRejectedValue(new Error("username already taken"));
    render(<MemoryRouter><OnboardingPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("Continue")).toBeTruthy());
    fireEvent.click(screen.getByText("Continue"));
    await waitFor(() => expect(screen.getByLabelText("Username")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "hamza" } });
    await waitFor(() => expect(screen.getByText("@hamza is available")).toBeTruthy(), { timeout: 3000 });
    fireEvent.click(screen.getByText("Get Started"));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("That username is taken. Try another."));
  });
});
