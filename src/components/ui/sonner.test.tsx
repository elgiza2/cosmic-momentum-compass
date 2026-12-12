import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { Toaster } from "./sonner";

describe("Toaster", () => {
  it("renders without crashing", () => {
    const { container } = render(<Toaster />);
    expect(container).toBeInTheDocument();
  });
  it("shows a toast when toast() is called", async () => {
    render(<Toaster />);
    toast("Hello toast");
    expect(await screen.findByText("Hello toast")).toBeInTheDocument();
  });
  it("shows a toast with a description", async () => {
    render(<Toaster />);
    toast("Title here", { description: "Description here" });
    expect(await screen.findByText("Title here")).toBeInTheDocument();
    expect(screen.getByText("Description here")).toBeInTheDocument();
  });
  it("shows an error toast", async () => {
    render(<Toaster />);
    toast.error("Something failed");
    expect(await screen.findByText("Something failed")).toBeInTheDocument();
  });
  it("is a top-center pill with no close button", async () => {
    const { container } = render(<Toaster />);
    toast.success("Saved");
    await screen.findByText("Saved");
    const toaster = container.querySelector("[data-sonner-toaster]");
    expect(toaster?.getAttribute("data-y-position")).toBe("top");
    expect(toaster?.getAttribute("data-x-position")).toBe("center");
    expect(container.querySelector("[data-close-button]")).toBeNull();
    expect(container.querySelector("[data-icon]")).not.toBeNull();
  });
  it("dedupes by stable id instead of stacking", async () => {
    render(<Toaster />);
    toast("No reply received", { id: "turn-1-error" });
    toast("No reply received", { id: "turn-1-error" });
    await screen.findByText("No reply received");
    expect(screen.getAllByText("No reply received")).toHaveLength(1);
  });
});
