import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

const { mocks } = vi.hoisted(() => ({
  mocks: {
    nav: vi.fn(),
    listFactors: vi.fn(),
    enroll: vi.fn(),
    unenroll: vi.fn(),
    challenge: vi.fn(),
    verify: vi.fn(),
    getUser: vi.fn(),
    rpc: vi.fn(),
    toastError: vi.fn(),
    toastSuccess: vi.fn(),
    isMobile: false,
    clipboard: vi.fn(),
  },
}));
vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();
  return { ...actual, useNavigate: () => mocks.nav };
});
vi.mock("@/integrations/supabase/legacyClient", () => ({
  supabase: {
    auth: {
      mfa: {
        listFactors: mocks.listFactors, enroll: mocks.enroll, unenroll: mocks.unenroll,
        challenge: mocks.challenge, verify: mocks.verify,
      },
      getUser: mocks.getUser,
    },
    rpc: mocks.rpc,
  },
}));
vi.mock("sonner", () => ({ toast: { error: mocks.toastError, success: mocks.toastSuccess } }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => mocks.isMobile }));
vi.mock("@/components/settings/SubShell", () => ({
  SubShell: ({ title, children }: { title: string; children: React.ReactNode }) => <div><h1>{title}</h1>{children}</div>,
  SubSection: ({ title, children }: { title: string; children: React.ReactNode }) => <section><h2>{title}</h2>{children}</section>,
  SubCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/profile/ProfileGlassShell", () => ({
  default: ({ title, children }: { title: string; children: React.ReactNode }) => <div><h1>{title}</h1>{children}</div>,
  GlassSection: ({ title, children }: { title: string; children: React.ReactNode }) => <section><h2>{title}</h2>{children}</section>,
  GlassCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  GlassPrimaryButton: ({ children, ...props }: { children: React.ReactNode; [k: string]: unknown }) => <button {...(props as object)}>{children}</button>,
  GlassSecondaryButton: ({ children, ...props }: { children: React.ReactNode; [k: string]: unknown }) => <button {...(props as object)}>{children}</button>,
}));

import TwoFactorPage from "./TwoFactorPage";

function setupNoFactors() {
  mocks.listFactors.mockResolvedValue({ data: { totp: [] }, error: null });
  mocks.enroll.mockResolvedValue({
    data: { id: "factor-new", totp: { qr_code: "data:image/png;base64,QR", secret: "JBSWY3DPEHPK3PXP" } },
    error: null,
  });
  mocks.challenge.mockResolvedValue({ data: { id: "challenge-1" }, error: null });
  mocks.verify.mockResolvedValue({ error: null });
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
  mocks.rpc.mockResolvedValue({ data: true, error: null });
}

describe("TwoFactorPage (desktop)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isMobile = false;
    setupNoFactors();
    Object.defineProperty(window.navigator, "clipboard", {
      value: { writeText: mocks.clipboard },
      configurable: true,
    });
    mocks.clipboard.mockResolvedValue(undefined);
  });
  afterEach(cleanup);

  const renderPage = () => render(<MemoryRouter><TwoFactorPage /></MemoryRouter>);

  it("shows Disabled when no verified factor exists", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Disabled")).toBeTruthy());
    expect(screen.getByText("Enable 2FA")).toBeTruthy();
    expect(screen.getByText("Two-Factor Authentication")).toBeTruthy();
  });

  it("shows Enabled when a verified factor exists", async () => {
    mocks.listFactors.mockResolvedValue({
      data: { totp: [{ id: "f1", status: "verified" }, { id: "f2", status: "unverified" }] },
      error: null,
    });
    renderPage();
    await waitFor(() => expect(screen.getByText("Enabled")).toBeTruthy());
    expect(screen.getByText("Disable 2FA")).toBeTruthy();
  });

  it("toasts when loading factors fails but still shows the status", async () => {
    mocks.listFactors.mockResolvedValue({ data: null, error: new Error("mfa down") });
    renderPage();
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("mfa down"));
    expect(screen.getByText("Disabled")).toBeTruthy();
  });

  it("starts enrollment, unenrolling stale factors first", async () => {
    mocks.listFactors.mockResolvedValueOnce({ data: { totp: [] }, error: null });
    mocks.listFactors.mockResolvedValueOnce({
      data: { totp: [{ id: "stale-1", status: "unverified" }, { id: "stale-2", status: "unverified" }] },
      error: null,
    });
    renderPage();
    await waitFor(() => expect(screen.getByText("Enable 2FA")).toBeTruthy());
    fireEvent.click(screen.getByText("Enable 2FA"));
    await waitFor(() => expect(mocks.unenroll).toHaveBeenCalledWith({ factorId: "stale-1" }));
    expect(mocks.unenroll).toHaveBeenCalledWith({ factorId: "stale-2" });
    expect(mocks.enroll).toHaveBeenCalledWith(expect.objectContaining({ factorType: "totp" }));
    expect(screen.getByAltText("2FA QR")).toBeTruthy();
    expect(screen.getByText("JBSWY3DPEHPK3PXP")).toBeTruthy();
  });

  it("toasts when enrollment fails", async () => {
    mocks.enroll.mockResolvedValue({ data: null, error: new Error("enroll down") });
    renderPage();
    await waitFor(() => expect(screen.getByText("Enable 2FA")).toBeTruthy());
    fireEvent.click(screen.getByText("Enable 2FA"));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("enroll down"));
  });

  it("verifies the code and enables 2FA", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Enable 2FA")).toBeTruthy());
    fireEvent.click(screen.getByText("Enable 2FA"));
    await waitFor(() => expect(screen.getByAltText("2FA QR")).toBeTruthy());
    fireEvent.change(screen.getByPlaceholderText("000000"), { target: { value: "123456" } });
    fireEvent.click(screen.getByText("Verify & enable"));
    await waitFor(() => expect(mocks.challenge).toHaveBeenCalledWith({ factorId: "factor-new" }));
    expect(mocks.verify).toHaveBeenCalledWith({ factorId: "factor-new", challengeId: "challenge-1", code: "123456" });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Two-factor authentication enabled");
    await waitFor(() => expect(screen.getByText("Disabled")).toBeTruthy());
  });

  it("keeps Verify disabled until 6 digits are entered", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Enable 2FA")).toBeTruthy());
    fireEvent.click(screen.getByText("Enable 2FA"));
    await waitFor(() => expect(screen.getByAltText("2FA QR")).toBeTruthy());
    expect((screen.getByText("Verify & enable") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText("000000"), { target: { value: "123" } });
    expect((screen.getByText("Verify & enable") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText("000000"), { target: { value: "123456" } });
    expect((screen.getByText("Verify & enable") as HTMLButtonElement).disabled).toBe(false);
  });

  it("strips non-digits from the code", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Enable 2FA")).toBeTruthy());
    fireEvent.click(screen.getByText("Enable 2FA"));
    await waitFor(() => expect(screen.getByAltText("2FA QR")).toBeTruthy());
    fireEvent.change(screen.getByPlaceholderText("000000"), { target: { value: "12a34b56" } });
    expect((screen.getByPlaceholderText("000000") as HTMLInputElement).value).toBe("123456");
  });

  it("toasts an invalid code when verification fails", async () => {
    mocks.verify.mockResolvedValue({ error: new Error("Wrong code") });
    renderPage();
    await waitFor(() => expect(screen.getByText("Enable 2FA")).toBeTruthy());
    fireEvent.click(screen.getByText("Enable 2FA"));
    await waitFor(() => expect(screen.getByAltText("2FA QR")).toBeTruthy());
    fireEvent.change(screen.getByPlaceholderText("000000"), { target: { value: "000000" } });
    fireEvent.click(screen.getByText("Verify & enable"));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("Wrong code"));
  });

  it("cancels enrollment and unenrolls the new factor", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Enable 2FA")).toBeTruthy());
    fireEvent.click(screen.getByText("Enable 2FA"));
    await waitFor(() => expect(screen.getByAltText("2FA QR")).toBeTruthy());
    fireEvent.click(screen.getByText("Cancel"));
    await waitFor(() => expect(mocks.unenroll).toHaveBeenCalledWith({ factorId: "factor-new" }));
    expect(screen.getByText("Disabled")).toBeTruthy();
  });

  it("copies the secret to the clipboard", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Enable 2FA")).toBeTruthy());
    fireEvent.click(screen.getByText("Enable 2FA"));
    await waitFor(() => expect(screen.getByAltText("2FA QR")).toBeTruthy());
    fireEvent.click(screen.getByText("JBSWY3DPEHPK3PXP"));
    await waitFor(() => expect(mocks.clipboard).toHaveBeenCalledWith("JBSWY3DPEHPK3PXP"));
  });

  it("disables 2FA after confirmation", async () => {
    mocks.listFactors.mockResolvedValue({
      data: { totp: [{ id: "f1", status: "verified" }], phone: [{ id: "p1", status: "verified" }] },
      error: null,
    });
    vi.stubGlobal("confirm", () => true);
    renderPage();
    await waitFor(() => expect(screen.getByText("Disable 2FA")).toBeTruthy());
    fireEvent.click(screen.getByText("Disable 2FA"));
    await waitFor(() => expect(mocks.unenroll).toHaveBeenCalledWith({ factorId: "f1" }));
    expect(mocks.unenroll).toHaveBeenCalledWith({ factorId: "p1" });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Two-factor authentication disabled");
    vi.unstubAllGlobals();
  });

  it("does nothing when the disable confirmation is dismissed", async () => {
    mocks.listFactors.mockResolvedValue({ data: { totp: [{ id: "f1", status: "verified" }] }, error: null });
    vi.stubGlobal("confirm", () => false);
    renderPage();
    await waitFor(() => expect(screen.getByText("Disable 2FA")).toBeTruthy());
    fireEvent.click(screen.getByText("Disable 2FA"));
    expect(mocks.unenroll).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("TwoFactorPage (mobile)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isMobile = true;
    setupNoFactors();
  });
  afterEach(cleanup);

  it("renders the mobile shell", async () => {
    render(<MemoryRouter><TwoFactorPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("Disabled")).toBeTruthy());
    expect(screen.getByText("Enable 2FA")).toBeTruthy();
  });
});
