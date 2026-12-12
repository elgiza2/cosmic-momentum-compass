import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

const { mocks } = vi.hoisted(() => ({
  mocks: {
    nav: vi.fn(),
    deleteAccount: vi.fn(),
    signOut: vi.fn(),
    toastError: vi.fn(),
    toastSuccess: vi.fn(),
    isMobile: false,
  },
}));
vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();
  return { ...actual, useNavigate: () => mocks.nav };
});
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/account.functions", () => ({ deleteOwnAccount: mocks.deleteAccount }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { signOut: mocks.signOut } },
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
  GlassRow: ({ label, hint }: { label: string; hint: string }) => <div>{label}: {hint}</div>,
  GlassField: ({ label, ...props }: { label: string; [k: string]: unknown }) => <label>{label}<input aria-label={label} {...(props as object)} /></label>,
  GlassPrimaryButton: ({ children, ...props }: { children: React.ReactNode; [k: string]: unknown }) => <button {...(props as object)}>{children}</button>,
  GlassSecondaryButton: ({ children, ...props }: { children: React.ReactNode; [k: string]: unknown }) => <button {...(props as object)}>{children}</button>,
}));

import DeleteAccountPage from "./DeleteAccountPage";

describe("DeleteAccountPage (desktop)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isMobile = false;
    mocks.deleteAccount.mockResolvedValue({});
    mocks.signOut.mockResolvedValue({ error: null });
  });
  afterEach(cleanup);

  const renderPage = () => render(<MemoryRouter><DeleteAccountPage /></MemoryRouter>);

  it("lists everything that gets deleted", () => {
    renderPage();
    for (const item of ["Profile Information", "All Conversations", "Generated Images & Videos", "Subscription"]) {
      expect(screen.getByText(item)).toBeTruthy();
    }
    expect(screen.getByText(/This action is permanent/)).toBeTruthy();
  });

  it("keeps the delete button disabled until DELETE is typed", () => {
    renderPage();
    const btn = screen.getByText("Delete my account");
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText("DELETE"), { target: { value: "delete" } });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText("DELETE"), { target: { value: "DELETE" } });
    expect((btn as HTMLButtonElement).disabled).toBe(false);
  });

  it("refuses without the exact DELETE confirmation (the button stays disabled)", () => {
    renderPage();
    fireEvent.change(screen.getByPlaceholderText("Your password"), { target: { value: "pw123456" } });
    fireEvent.change(screen.getByPlaceholderText("DELETE"), { target: { value: "delete" } });
    expect((screen.getByText("Delete my account") as HTMLButtonElement).disabled).toBe(true);
    expect(mocks.deleteAccount).not.toHaveBeenCalled();
  });

  it("refuses without a password", () => {
    renderPage();
    fireEvent.change(screen.getByPlaceholderText("DELETE"), { target: { value: "DELETE" } });
    fireEvent.click(screen.getByText("Delete my account"));
    expect(mocks.deleteAccount).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalled();
  });

  it("deletes the account, signs out and navigates on success", async () => {
    renderPage();
    fireEvent.change(screen.getByPlaceholderText("Your password"), { target: { value: "pw123456" } });
    fireEvent.change(screen.getByPlaceholderText("DELETE"), { target: { value: "DELETE" } });
    fireEvent.click(screen.getByText("Delete my account"));
    await waitFor(() => expect(mocks.deleteAccount).toHaveBeenCalledWith({ data: { confirmation: "DELETE", password: "pw123456" } }));
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Your account has been deleted.");
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(mocks.nav).toHaveBeenCalledWith("/auth");
  });

  it("toasts when deletion fails", async () => {
    mocks.deleteAccount.mockRejectedValue(new Error("Server busy"));
    renderPage();
    fireEvent.change(screen.getByPlaceholderText("Your password"), { target: { value: "pw123456" } });
    fireEvent.change(screen.getByPlaceholderText("DELETE"), { target: { value: "DELETE" } });
    fireEvent.click(screen.getByText("Delete my account"));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("Server busy"));
    expect(mocks.nav).not.toHaveBeenCalledWith("/auth");
  });

  it("cancels back to security", () => {
    renderPage();
    fireEvent.click(screen.getByText("Cancel"));
    expect(mocks.nav).toHaveBeenCalledWith("/settings/security", { replace: true });
  });
});

describe("DeleteAccountPage (mobile)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isMobile = true;
    mocks.deleteAccount.mockResolvedValue({});
    mocks.signOut.mockResolvedValue({ error: null });
  });
  afterEach(cleanup);

  it("renders the mobile shell and deletes", async () => {
    render(<MemoryRouter><DeleteAccountPage /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Delete account" })).toBeTruthy();
    expect(screen.getByText(/Permanent action/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "pw123456" } });
    fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), { target: { value: "DELETE" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    await waitFor(() => expect(mocks.deleteAccount).toHaveBeenCalled());
  });
});
