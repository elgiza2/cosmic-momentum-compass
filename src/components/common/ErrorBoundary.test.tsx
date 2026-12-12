import { describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import ErrorBoundary, { RouteErrorBoundary } from "./ErrorBoundary";

vi.mock("@/lib/errors", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/sentry", () => ({ captureAppError: vi.fn() }));
vi.mock("@/lib/chunkRecovery", () => ({
  isChunkLoadError: () => false,
  recoverFromChunkLoadError: () => false,
}));

const Boom = () => {
  throw new Error("kaboom");
};

describe("ErrorBoundary", () => {
  it("renders children when nothing throws", () => {
    render(<ErrorBoundary><p>All good</p></ErrorBoundary>);
    expect(screen.getByText("All good")).toBeInTheDocument();
  });
  it("calls onError and shows the fallback after the silent retry", async () => {
    const onError = vi.fn();
    render(<ErrorBoundary onError={onError}><Boom /></ErrorBoundary>);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0].message).toBe("kaboom");
    expect(onError.mock.calls[0][1]).toEqual({ reloaded: false });
    expect(await screen.findByText("حصلت مشكلة", {}, { timeout: 3000 })).toBeInTheDocument();
    // Raw technical errors never reach the UI.
    expect(screen.queryByText("kaboom")).toBeNull();
    expect(screen.getByRole("button", { name: "جرّب تاني" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "الرئيسية" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "تحديث" })).toBeInTheDocument();
  });
  it("try-again recovers without a reload once the cause is gone", async () => {
    let broken = true;
    const Flaky = () => { if (broken) throw new Error("flaky"); return <p>Recovered</p>; };
    render(<ErrorBoundary><Flaky /></ErrorBoundary>);
    const retry = await screen.findByRole("button", { name: "جرّب تاني" }, { timeout: 3000 });
    broken = false;
    fireEvent.click(retry);
    expect(await screen.findByText("Recovered")).toBeInTheDocument();
  });
  it("renders nothing while silent", async () => {
    render(<ErrorBoundary silent><Boom /></ErrorBoundary>);
    expect(screen.queryByText("حصلت مشكلة")).toBeNull();
    await waitFor(() => expect(screen.queryByText("حصلت مشكلة")).toBeNull(), { timeout: 1000 });
  });
  it("RouteErrorBoundary renders children under a router", () => {
    render(
      <MemoryRouter initialEntries={["/chat"]}>
        <RouteErrorBoundary><p>Route content</p></RouteErrorBoundary>
      </MemoryRouter>,
    );
    expect(screen.getByText("Route content")).toBeInTheDocument();
  });
});
