import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AttachMenu } from "./AttachMenu";

vi.mock("@/lib/chat/recentPhotos", () => ({
  recentPhotosForSheet: vi.fn(async () => []),
  rememberPhotos: vi.fn(async () => []),
  recentPhotoToFile: vi.fn(),
}));

beforeEach(() => { vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("shows Camera, Photos, Videos, Files menu and closes after choosing", async () => {
  render(<AttachMenu ar={false} onFiles={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  expect(await screen.findByRole("menuitem", { name: "Camera" })).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "Photos" })).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "Videos" })).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "Files" })).toBeInTheDocument();
  expect(screen.queryByText("Share location")).not.toBeInTheDocument();
  expect(screen.queryByText("Share contact")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("menuitem", { name: "Files" }));
  await waitFor(() => expect(screen.queryByRole("menuitem", { name: "Camera" })).not.toBeInTheDocument());
});
