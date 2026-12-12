import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ load: vi.fn(), disconnect: vi.fn() }));
vi.mock("@/lib/integrationBackend", () => ({
  integrationSlug: (value: string) => value,
  loadIntegrationConnections: api.load,
  loadToolkitCatalog: vi.fn(async () => { throw new Error("offline"); }),
  disconnectIntegration: api.disconnect,
  startIntegrationConnection: vi.fn(),
  startOAuthAppConnection: vi.fn(),
  loadIntegrationPermissions: vi.fn(async () => ({ permissions: {}, autoApproveApps: [] })),
  setIntegrationPermission: vi.fn(async () => {}),
  resolvePermissions: (all: any, slug: string, auto: any) => ({ read: all?.[slug]?.read || 'allow', write: all?.[slug]?.write || (auto?.includes(slug) ? 'allow' : 'ask'), background: all?.[slug]?.background || 'allow' }),
  waitForConnectionRefresh: vi.fn(),
}));
vi.mock("@/lib/authStore", () => ({ getAuthState: () => ({ userId: "owner" }), subscribeAuthState: () => () => {} }));
vi.mock("@/components/chat/integrations/IntegrationRow", () => ({ IntegrationLogo: () => null }));
vi.mock("@/hooks/useSmartBack", () => ({ backToPrevious: (fallback: () => void) => fallback() }));
import CeyoAppsSettings from "./CeyoAppsSettings";

it("disconnects only the selected account and refreshes the remaining accounts", async () => {
  let accounts = [{ id: "work", app: "gmail", label: "work@example.com", status: "ACTIVE" }, { id: "personal", app: "gmail", label: "personal@example.com", status: "ACTIVE" }];
  api.load.mockImplementation(async () => ({ connectedApps: { gmail: true }, accounts: [...accounts] }));
  api.disconnect.mockImplementation(async (_item: unknown, id: string) => { accounts = accounts.filter((account) => account.id !== id); });
  render(<MemoryRouter initialEntries={["/settings/apps/gmail"]}><CeyoAppsSettings /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "Account options work@example.com" }));
  fireEvent.click(await screen.findByRole("button", { name: "Disconnect work@example.com" }));
  await waitFor(() => expect(api.disconnect).toHaveBeenCalledWith(expect.objectContaining({ app: "gmail" }), "work"));
  await waitFor(() => expect(screen.queryByText("work@example.com")).not.toBeInTheDocument());
  expect(screen.getByText("personal@example.com")).toBeInTheDocument();
  expect(accounts.map((account) => account.id)).toEqual(["personal"]);
});
describe("connectors home", () => {
  it("featured apps have no Connect button; whole row opens detail", async () => {
    api.load.mockImplementation(async () => ({ connectedApps: {}, accounts: [] }));
    render(<MemoryRouter initialEntries={["/settings/apps"]}><CeyoAppsSettings /></MemoryRouter>);
    const featured = await screen.findByText("Featured");
    const card = featured.closest(".cn-scroll")?.querySelector(".cn-featured");
    expect(card).toBeTruthy();
    expect(card?.textContent).not.toContain("Connect");
    expect(card?.textContent).not.toContain("View");
    const rows = card?.querySelectorAll("button.cn-row") || [];
    expect(rows.length).toBeGreaterThan(0);
    fireEvent.click(rows[0]);
    expect(await screen.findByRole("button", { name: /Connect / })).toBeInTheDocument();
  });
  it("detail starts at top even when the home list was scrolled", async () => {
    api.load.mockImplementation(async () => ({ connectedApps: {}, accounts: [] }));
    const { container } = render(<MemoryRouter initialEntries={["/settings/apps"]}><CeyoAppsSettings /></MemoryRouter>);
    const featured = await screen.findByText("Featured");
    const scroller = featured.closest(".cn-scroll") as HTMLElement;
    scroller.scrollTop = 900;
    fireEvent.scroll(scroller);
    const row = scroller.querySelector(".cn-featured button.cn-row") as HTMLElement;
    fireEvent.click(row);
    expect(await screen.findByRole("button", { name: /Connect / })).toBeInTheDocument();
    expect((container.querySelector(".cn-scroll") as HTMLElement).scrollTop).toBe(0);
    expect(container.querySelector(".cn-detail-hero")).toBeInTheDocument();
  });
});
describe("connected state honesty", () => {
  beforeEach(() => { api.load.mockReset(); api.disconnect.mockReset(); });
  it("never-connected app shows Connect only, no Accounts card or fake row", async () => {
    api.load.mockImplementation(async () => ({ connectedApps: {}, accounts: [] }));
    render(<MemoryRouter initialEntries={["/settings/apps/gmail"]}><CeyoAppsSettings /></MemoryRouter>);
    expect(await screen.findByRole("button", { name: "Connect Gmail" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Accounts")).not.toBeInTheDocument();
    expect(screen.queryByText("Add new account")).not.toBeInTheDocument();
    expect(screen.queryByText("Connected")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Disconnect" })).not.toBeInTheDocument();
  });
  it("abandoned INITIATED account is not shown as connected", async () => {
    api.load.mockImplementation(async () => ({
      connectedApps: {},
      accounts: [{ id: "stale", app: "gmail", label: "gmail-ab12cd34", status: "INITIATED" }],
    }));
    render(<MemoryRouter initialEntries={["/settings/apps/gmail"]}><CeyoAppsSettings /></MemoryRouter>);
    expect(await screen.findByRole("button", { name: "Connect Gmail" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Accounts")).not.toBeInTheDocument();
    expect(screen.queryByText(/gmail-ab12cd34/)).not.toBeInTheDocument();
  });
  it("detail is one page: permissions + bottom Disconnect; selector offers Deny", async () => {
    api.load.mockImplementation(async () => ({
      connectedApps: { gmail: true },
      accounts: [{ id: "work", app: "gmail", label: "work@example.com", status: "ACTIVE" }],
    }));
    render(<MemoryRouter initialEntries={["/settings/apps/gmail"]}><CeyoAppsSettings /></MemoryRouter>);
    expect(await screen.findByText("work@example.com")).toBeInTheDocument();
    expect(screen.getByLabelText("Read permissions")).toBeInTheDocument();
    expect(screen.getByLabelText("Write and delete permissions")).toBeInTheDocument();
    expect(screen.getByLabelText("Background actions")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Disconnect" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Access data" }));
    expect(screen.getByRole("menuitemradio", { name: /Allow/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitemradio", { name: /Ask/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitemradio", { name: /Deny/ })).toBeInTheDocument();
  });
});
