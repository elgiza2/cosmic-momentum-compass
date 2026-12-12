import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import {
  backToPrevious,
  canGoBackInApp,
  useTrackInAppNavigation,
  __resetNavStackForTests,
} from "./useSmartBack";

function Harness() {
  useTrackInAppNavigation();
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <div>
      <span data-testid="path">{location.pathname}</span>
      <button onClick={() => navigate("/settings")}>to-settings</button>
      <button onClick={() => navigate("/settings/apps")}>to-apps</button>
      <button onClick={() => navigate("/settings/apps/gmail", { replace: true })}>replace-gmail</button>
      <button onClick={() => navigate(-1)}>hardware-back</button>
      <button onClick={() => backToPrevious(() => navigate("/settings", { replace: true }))}>app-back</button>
    </div>
  );
}

const renderApp = (entry = "/") =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="*" element={<Harness />} />
      </Routes>
    </MemoryRouter>,
  );

const path = () => screen.getByTestId("path").textContent;
const tap = (label: string) => act(() => screen.getByText(label).click());

describe("shared navigation stack", () => {
  beforeEach(() => {
    sessionStorage.clear();
    __resetNavStackForTests();
  });
  afterEach(cleanup);

  it("deep link starts fresh: back falls back to the logical parent", () => {
    renderApp("/settings/apps/gmail");
    expect(canGoBackInApp()).toBe(false);
    tap("app-back");
    expect(path()).toBe("/settings");
  });

  it("in-app back returns to the actual previous screen, not home", () => {
    renderApp("/");
    tap("to-settings");
    tap("to-apps");
    expect(path()).toBe("/settings/apps");
    tap("app-back");
    expect(path()).toBe("/settings");
  });

  it("hardware back moves the pointer back so the next app-back is correct", () => {
    renderApp("/");
    tap("to-settings");
    tap("to-apps");
    tap("hardware-back");
    expect(path()).toBe("/settings");
    expect(canGoBackInApp()).toBe(true);
    tap("app-back");
    expect(path()).toBe("/");
    expect(canGoBackInApp()).toBe(false);
  });

  it("replace does not leave a dead entry to bounce back into", () => {
    renderApp("/");
    tap("to-settings");
    tap("replace-gmail");
    expect(path()).toBe("/settings/apps/gmail");
    tap("app-back");
    expect(path()).toBe("/");
  });

  it("double-tap back navigates only once", () => {
    renderApp("/");
    tap("to-settings");
    tap("to-apps");
    act(() => {
      screen.getByText("app-back").click();
      screen.getByText("app-back").click();
    });
    expect(path()).toBe("/settings");
  });
});
