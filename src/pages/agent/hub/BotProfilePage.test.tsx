import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BotProfilePage } from "./BotProfilePage";
import { EMPTY_PROFILE_DATA, type BotProfileData } from "./botProfileData";

const agent: any = {
  id: "bot-a", name: "Layla", description: "Fitness coach", color: "rose",
  prompt: "SECRET PERSONA: be a strict coach", isDefault: false, createdAt: "2026-12-01T00:00:00Z",
};
const now = new Date().toISOString();
const full: BotProfileData = {
  activity: [
    { id: "job:1", title: "Build my workout plan", detail: "", at: now, status: "running", kind: "job" },
    { id: "job:2", title: "Old report", detail: "", at: now, status: "completed", kind: "job" },
  ],
  approvals: [{ id: "a1", title: "Browser action on example.com", detail: "Browser · example.com", at: now, status: "pending" }],
  browser: [{ id: "browser:1", title: "example.com", host: "example.com", status: "completed", at: now }],
  scheduled: [{
    id: "r1", title: "Morning brief", detail: "", goal: "Summarize my day",
    nextRunAt: now, recurrence: "Daily at 9:00 AM", state: "scheduled",
    active: true, lastError: "", lastResult: "",
  }],
  soulUpdatedAt: "2026-12-10T00:00:00Z",
  memoryUpdatedAt: "2026-12-11T00:00:00Z",
  memoryCount: 2,
  autoExtract: true,
  morning: {
    settings: null, lastDelivery: null,
    availability: { calendar: true, email: false },
  },
  sourcesFailed: [],
};
const brainPreview = {
  memories: [
    { id: "m1", content: "بيحب الجري الصبح", bot_id: "bot-a", kind: "preference" },
    { id: "m2", content: "Shared fact", bot_id: null, kind: "fact" },
  ],
  skills: [{ id: "s1", name: "Weekly report", description: "When I ask", instructions: "steps", enabled: true }],
};

function renderPage(over: Record<string, unknown> = {}) {
  return render(
    <BotProfilePage agent={agent} onBack={vi.fn()} onEdit={vi.fn()} onOpenChat={vi.fn()}
      data={full} brainPreview={brainPreview} langOverride="en" {...over} />,
  );
}

describe("BotProfilePage phase 6", () => {
  it("header: close left, share right, name once, derived working status", () => {
    const { container } = renderPage();
    const head = container.querySelector(".bp-head")!;
    expect(head.getAttribute("dir")).toBe("ltr");
    expect(within(head as HTMLElement).getByRole("button", { name: "Close" })).toBeTruthy();
    expect(within(head as HTMLElement).getByRole("button", { name: "Share identity card" })).toBeTruthy();
    expect(screen.getAllByRole("heading", { name: "Layla" })).toHaveLength(1);
    expect(screen.getByRole("status").textContent).toContain("Working");
    expect(screen.getByText("Today")).toBeTruthy();
    expect(screen.getByText("Build my workout plan")).toBeTruthy();
  });

  it("five capsule tabs switch panels with accessible labels", () => {
    renderPage();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.getAttribute("aria-label")))
      .toEqual(["Activity", "Approvals", "Browser tasks", "Scheduled", "Identity"]);
    fireEvent.click(screen.getByRole("tab", { name: "Approvals" }));
    expect(screen.getByText("Browser action on example.com")).toBeTruthy();
    expect(screen.getByText("Waiting for approval")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Browser tasks" }));
    expect(screen.getByText("example.com")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New browser task" })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Scheduled" }));
    expect(screen.getByText("Morning brief")).toBeTruthy();
    // Morning record is a real opt-in card now, not a "soon" placeholder.
    expect(screen.getByRole("switch", { name: "Morning record" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByText("Soon")).toBeNull();
  });

  it("empty data shows honest empty states on every tab", () => {
    renderPage({ data: EMPTY_PROFILE_DATA });
    expect(screen.getByText("No activity yet")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Available");
    fireEvent.click(screen.getByRole("tab", { name: "Approvals" }));
    expect(screen.getByText("No approvals yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Browser tasks" }));
    expect(screen.getByText("No browser tasks yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Scheduled" }));
    expect(screen.getByText("Nothing scheduled")).toBeTruthy();
  });

  it("identity: Edit wide, SOUL/MEMORY cards with real dates, soul shows own persona only there", () => {
    renderPage({ initialTab: "identity" });
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
    expect(screen.getByText("SOUL")).toBeTruthy();
    expect(screen.getByText("MEMORY")).toBeTruthy();
    expect(screen.getAllByText("ACCESS WITH CARE")).toHaveLength(2);
    expect(screen.getByText(/Updated Dec 10, 2026/)).toBeTruthy();
    expect(screen.getByText(/Updated Dec 11, 2026/)).toBeTruthy();
    // Persona is not on the identity tab itself…
    expect(screen.queryByText(/SECRET PERSONA/)).toBeNull();
    // …only inside SOUL, for the owner.
    fireEvent.click(screen.getByRole("button", { name: /Soul/ }));
    expect(screen.getByText(/SECRET PERSONA/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: /Memory/ }));
    expect(screen.getByText("بيحب الجري الصبح")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Automatic memory" }).getAttribute("aria-checked")).toBe("true");
  });

  it("share card carries name + public description, never persona or memory", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Share identity card" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Fitness coach")).toBeTruthy();
    expect(dialog.textContent).not.toContain("SECRET PERSONA");
    expect(dialog.textContent).not.toContain("بيحب الجري");
    expect(dialog.textContent).not.toContain("bot-a");
  });

  it("Arabic renders RTL with Arabic tab labels and status", () => {
    const { container } = renderPage({ langOverride: "ar" });
    expect(container.querySelector(".bp-page")?.getAttribute("dir")).toBe("rtl");
    expect(screen.getAllByRole("tab").map((t) => t.getAttribute("aria-label")))
      .toEqual(["النشاط", "الموافقات", "مهام المتصفح", "المجدول", "الهوية"]);
    expect(screen.getByRole("status").textContent).toContain("شغال");
    expect(screen.getByText("النهارده")).toBeTruthy();
  });

  it("morning record: opt-in form, disconnected email disabled, save carries settings", async () => {
    const onSaveMorning = vi.fn(async () => true);
    renderPage({ initialTab: "scheduled", onSaveMorning, onTestMorning: vi.fn(async () => "sent") });
    expect(screen.getByText(/Off until you turn it on and save/)).toBeTruthy();
    const email = screen.getByRole("button", { name: /Important email/ }) as HTMLButtonElement;
    expect(email.disabled).toBe(true); // not connected: cannot be selected
    fireEvent.click(screen.getByRole("switch", { name: "Morning record" }));
    fireEvent.click(screen.getByRole("button", { name: /Save/ }));
    expect(onSaveMorning).toHaveBeenCalledTimes(1);
    const saved = (onSaveMorning.mock.calls[0] as any[])[0];
    expect(saved.enabled).toBe(true);
    expect(saved.localTime).toBe("08:00");
    expect(saved.sources.tasks).toBe(true);
  });

  it("scheduled row expands and pause calls the toggle", async () => {
    const onToggleRoutine = vi.fn(async () => true);
    renderPage({ initialTab: "scheduled", onToggleRoutine });
    fireEvent.click(screen.getByText("Morning brief"));
    expect(screen.getByText("Summarize my day")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Pause/ }));
    expect(onToggleRoutine).toHaveBeenCalledTimes(1);
  });
});
