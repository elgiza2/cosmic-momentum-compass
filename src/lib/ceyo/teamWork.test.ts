import { describe, expect, it, vi } from "vitest";
import {
  TeamBudget, classifyGroupMessage, composeTeamReport, delegationKey,
  effectiveCoordinator, isPass, planGroupTurn, runTeamParallel, stripPass, teamUpdateLine,
} from "./teamWork";
import { planPeopleReplies, asksSensitiveData } from "@/lib/people/mentions";
import { createSpeakerQueue } from "@/lib/livekit/session";
import { botConnectorAllowed } from "./integrationPermissions";

const members = [
  { id: "lead", name: "المنسق", instructions: "تنسيق وتخطيط المشروع" },
  { id: "res", name: "الباحث", instructions: "بحث وجمع مصادر ومعلومات" },
  { id: "wri", name: "الكاتب", instructions: "كتابة وصياغة المحتوى" },
  { id: "rev", name: "المراجع", instructions: "مراجعة وتدقيق الجودة" },
  { id: "des", name: "المصمم", instructions: "تصميم وهوية بصرية" },
  { id: "dev", name: "المطور", instructions: "برمجة وتطوير الكود" },
];

describe("coordinator routing (group of 6)", () => {
  it("a greeting wakes only the coordinator, nobody else", () => {
    const plan = planGroupTurn(members, "lead", "سلام عليكم");
    expect(plan.kind).toBe("greeting");
    expect(plan.speakers.map((m) => m.id)).toEqual(["lead"]);
    expect(plan.skipped).toHaveLength(5);
    expect(plan.skipped.every((s) => s.reason === "greeting")).toBe(true);
  });
  it("chat picks coordinator + relevant members, cap 3, reasons for the rest", () => {
    const plan = planGroupTurn(members, "lead", "محتاج بحث عن مصادر ومعلومات جديدة");
    expect(plan.speakers.length).toBeLessThanOrEqual(3);
    expect(plan.speakers.map((m) => m.id)).toContain("lead");
    expect(plan.speakers.map((m) => m.id)).toContain("res");
    expect(plan.skipped.length + plan.speakers.length).toBe(6);
    expect(plan.skipped.every((s) => s.reason)).toBe(true);
  });
  it("work gives every member a slice — 5-8 members never silently dropped", () => {
    const plan = planGroupTurn(members, "lead", "قسموا المهمة دي بينكم وجهزوا خطة المشروع مع بعض");
    expect(plan.kind).toBe("work");
    expect(plan.parallel).toBe(true);
    expect(plan.assignments).toHaveLength(6);
    expect(plan.skipped).toHaveLength(0);
    expect(plan.speakers[plan.speakers.length - 1].id).toBe("lead"); // coordinator synthesizes last
  });
  it("@mention narrows to exactly that member", () => {
    const plan = planGroupTurn(members, "lead", "يا @الكاتب اكتب مقدمة");
    expect(plan.speakers.map((m) => m.id)).toEqual(["wri"]);
  });
  it("legacy ghost coordinator falls back to the first member", () => {
    const { coordinator, ghost } = effectiveCoordinator(members, "ghost-bot-not-a-member");
    expect(ghost).toBe(true);
    expect(coordinator?.id).toBe("lead");
    const plan = planGroupTurn(members, "ghost-bot-not-a-member", "سلام");
    expect(plan.speakers[0].id).toBe("lead");
  });
  it("classifies greetings, chat and work", () => {
    expect(classifyGroupMessage("هاي")).toBe("greeting");
    expect(classifyGroupMessage("ايه رأيك في الفكرة؟")).toBe("chat");
    expect(classifyGroupMessage("ابدأوا")).toBe("work");
  });
  it("PASS never reaches the user", () => {
    expect(isPass("PASS")).toBe(true);
    expect(stripPass("pass.")).toBe("");
    expect(stripPass("تمام، خلصت")).toBe("تمام، خلصت");
  });
});

describe("parallel team work (simulation)", () => {
  it("two bots cooperate in parallel, no duplication, measured cost", async () => {
    const started: string[] = [];
    let active = 0, peak = 0;
    const worker = vi.fn(async ({ member }: { member: { id: string } }) => {
      started.push(member.id); active++; peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 20));
      active--;
      return { text: `نتيجة ${member.id}`, steps: 3 };
    });
    const budget = new TeamBudget(96);
    const { results, peakConcurrency } = await runTeamParallel(
      members.slice(0, 2).map((member) => ({ member, slice: "جزء", idempotencyKey: delegationKey(["c", member.id]) })),
      worker, { budget, concurrency: 3 },
    );
    expect(peak).toBe(2);
    expect(peakConcurrency).toBe(2);
    expect(results.map((r) => r.status)).toEqual(["done", "done"]);
    expect(budget.spent).toBe(6);
    expect(worker).toHaveBeenCalledTimes(2);
  });
  it("a failing member does not kill the team and is reported honestly", async () => {
    const { results, budget } = await runTeamParallel(
      members.slice(0, 3).map((member) => ({ member, slice: "جزء" })),
      async ({ member }) => {
        if (member.id === "res") throw new Error("provider down");
        return { text: `تمام من ${member.name}`, steps: 2 };
      },
    );
    expect(results.map((r) => r.status)).toEqual(["done", "failed", "done"]);
    const report = composeTeamReport(results, { arabic: true, budget });
    // Silent division: combined result + one plain note only — no per-bot
    // names, no done(x/y) accounting, no raw error, no cost/budget.
    expect(report).toContain("تمام من المنسق");
    expect(report).toContain("تمام من الكاتب");
    expect(report).toContain("في جزء ما كملش");
    expect(report).not.toContain("(2/3)");
    expect(report).not.toContain("لم يتم:");
    expect(report).not.toContain("- الباحث");
    expect(report).not.toContain("provider down");
    expect(report).not.toContain("ميزانية");
    expect(report).not.toContain("PASS");
  });
  it("team updates never announce splitting or names", () => {
    expect(teamUpdateLine("started", ["الباحث", "الكاتب"], true)).toBe("بدأت فيها دلوقتي، هقولك أول ما نخلص.");
    const en = teamUpdateLine("started", ["Researcher", "Writer"], false);
    expect(en).not.toContain("Researcher");
    expect(en.toLowerCase()).not.toContain("split");
    expect(teamUpdateLine("half", [], true)).not.toContain("قسم");
  });
  it("same idempotency key never does the work twice", async () => {
    const worker = vi.fn(async () => ({ text: "مرة واحدة", steps: 1 }));
    const seen = new Map();
    const a = { member: members[1], slice: "بحث", idempotencyKey: delegationKey(["conv", "res", "بحث"]) };
    const first = await runTeamParallel([a], worker, { seen });
    const second = await runTeamParallel([a], worker, { seen });
    expect(worker).toHaveBeenCalledTimes(1);
    expect(first.results[0].text).toBe("مرة واحدة");
    expect(second.results[0].deduped).toBe(true);
  });
  it("one shared budget bounds the whole team", async () => {
    const budget = new TeamBudget(6);
    const { results } = await runTeamParallel(
      members.map((member) => ({ member, slice: "جزء" })),
      async ({ maxSteps }) => ({ text: "x", steps: maxSteps }),
      { budget, concurrency: 1 },
    );
    expect(budget.spent).toBeLessThanOrEqual(6);
    expect(results.some((r) => r.status === "skipped_budget")).toBe(true);
  });
  it("depth beyond the limit is refused", async () => {
    await expect(runTeamParallel([{ member: members[0], slice: "x" }], async () => ({ text: "y" }), { depth: 2 }))
      .rejects.toThrow("depth");
  });
});

describe("people group need-based replies", () => {
  const bots = [{ name: "Helper" }, { name: "Analyst" }, { name: "Writer" }, { name: "Coder" }];
  it("a greeting gets one voice, not chaos", () => {
    expect(planPeopleReplies("سلام يا جماعة", bots).bots).toHaveLength(1);
    expect(planPeopleReplies("hello", bots).bots).toHaveLength(1);
  });
  it("plain chat between people wakes no bot", () => {
    expect(planPeopleReplies("أنا وصلت البيت خلاص", bots).bots).toHaveLength(0);
  });
  it("a question gets at most two, everyone at most three", () => {
    expect(planPeopleReplies("ايه أحسن طريقة أتعلم بيها؟", bots).bots.length).toBeLessThanOrEqual(2);
    expect(planPeopleReplies("يا جماعة حد يعرف الحل؟", bots).bots.length).toBeLessThanOrEqual(3);
  });
  it("sensitive asks are detected for the private redirect", () => {
    expect(asksSensitiveData("ابعتلي كلمة السر بتاعتي")).toBe(true);
    expect(asksSensitiveData("what is my email inbox?")).toBe(true);
    expect(asksSensitiveData("اكتبلي قصيدة")).toBe(false);
  });
});

describe("group call speaker queue (simulation)", () => {
  it("members speak in turn, each in its own voice; interruption stops the rest", async () => {
    const spoken: [string, string][] = [];
    const ctl = new AbortController();
    const queue = createSpeakerQueue(async (text, speaker) => {
      spoken.push([speaker, text]);
      if (spoken.length === 2) ctl.abort(); // user barges in
    }, ctl.signal);
    void queue.push("أهلًا بيكم", "المنسق");
    void queue.push("أنا بحثت ولقيت المصادر", "الباحث");
    void queue.push("وأنا كتبت المسودة", "الكاتب");
    await queue.drain();
    expect(spoken).toEqual([["المنسق", "أهلًا بيكم"], ["الباحث", "أنا بحثت ولقيت المصادر"]]);
  });
});

describe("bot-level connector allowlist", () => {
  it("absent allowlist = no bot restriction; array restricts; empty blocks all", () => {
    expect(botConnectorAllowed(null, "gmail")).toBe(true);
    expect(botConnectorAllowed({}, "gmail")).toBe(true);
    expect(botConnectorAllowed({ connectorAllowlist: ["notion"] }, "gmail")).toBe(false);
    expect(botConnectorAllowed({ connectorAllowlist: ["notion"] }, "notion")).toBe(true);
    expect(botConnectorAllowed({ connectorAllowlist: [] }, "notion")).toBe(false);
    expect(botConnectorAllowed({ connectorAllowlist: "junk" }, "gmail")).toBe(true); // fail-soft
  });
});
