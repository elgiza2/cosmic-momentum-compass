import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";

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