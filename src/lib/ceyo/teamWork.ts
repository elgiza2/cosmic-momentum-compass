/** @doc Phase 5 team core: coordinator routing, one shared budget, parallel
 * delegation with failure isolation, and an honest done/not-done report.
 * Pure (no DB, no model) so acceptance simulations run without a network:
 * the server layers (chatTurn.server, workspaceTools.server) inject the
 * real member runner; tests inject fakes. Cost is measured in model steps
 * (one provider call each, counted by the caller) plus output characters —
 * the same unit the usage gate charges per step. */

export type TeamMember = { id: string; name: string; instructions: string | null };

export const MAX_TEAM_MEMBERS = 8;
/** Members working at the same moment (provider + cost bound). */
export const TEAM_CONCURRENCY = 3;
/** One team task's shared model-step budget, whoever spends it. */
export const TEAM_STEP_BUDGET = 96;
/** Per-member ceiling inside the shared budget. */
export const TEAM_MEMBER_MAX_STEPS = 24;
/** Delegation depth: coordinator -> member is the last hop. */
export const MAX_DELEGATION_DEPTH = 1;
/** Ordinary group chat: at most this many voices answer one message. */
export const MAX_CHAT_SPEAKERS = 3;

const norm = (v: string) =>
  v.toLowerCase().replace(/[ً-ٰٟ]/g, "").replace(/[إأآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").trim();

export type GroupMessageKind = "greeting" | "chat" | "work";

const GREETING_WORDS = new Set(["hi","hello","hey","yo","hola","bonjour","سلام","السلام","عليكم","اهلا","هاي","صباح","مساء","الخير","ازيك","ازيكم","عامل","عاملين","ايه","شكرا","تمام","اوك","يا","جماعه","all","thanks","thank","you","ok","okay","👍","❤️","😂"]);
const isGreeting = (t: string) => { const words = t.replace(/[!؟?.,،]/g, " ").split(" ").filter(Boolean); return words.length > 0 && words.length <= 5 && words.every((w) => GREETING_WORDS.has(w)); };
const WORK_HINTS = [
  "قسموا", "قسم", "اشتغلوا", "اعملوا", "جهزوا", "اكتبوا", "ابحثوا", "راجعوا", "حللوا", "خططوا", "نفذوا", "ابدأوا", "ابداوا",
  "مع بعض", "كفريق", "كل واحد",
  "team", "together", "split", "divide", "plan", "research", "report", "project", "build", "create", "write", "analyze", "analyse", "review", "prepare", "each of you",
];

/** Greeting/smalltalk vs ordinary chat vs real team work. Deterministic and
 * cheap: no model call is spent deciding who speaks. */
export function classifyGroupMessage(text: string): GroupMessageKind {
  const t = norm(text);
  if (!t || isGreeting(t)) return "greeting";
  const words = t.split(" ").length;
  const hint = WORK_HINTS.some((h) => {
    const n = norm(h);
    // Latin hints match whole words ("write" must not fire on "Writer").
    return /^[a-z ]+$/.test(n) ? new RegExp(`\\b${n.replace(/ /g, "\\s+")}\\b`).test(t) : t.includes(n);
  });
  if (hint && (words >= 3 || /قسم|ابدأوا|ابداوا|اشتغلوا|team|together|مع بعض|كفريق/.test(t))) return "work";
  if (words >= 40) return "work"; // a long brief is work, whoever it names
  return "chat";
}

/** The coordinator is a real member with a clear role. Legacy groups were
 * created with a hidden "ghost" coordinator bot that is not a member (it
 * never speaks and eats a bot slot); those fall back to the first member
 * until the group is re-saved / the SQL check in phase 5 is applied. */
export function effectiveCoordinator<T extends TeamMember>(
  members: T[],
  coordinatorId: string | null | undefined,
): { coordinator: T | null; ghost: boolean } {
  const found = members.find((m) => m.id === coordinatorId) ?? null;
  if (found) return { coordinator: found, ghost: false };
  return { coordinator: members[0] ?? null, ghost: Boolean(coordinatorId) && members.length > 0 };
}

const tokens = (v: string) => new Set(norm(v).split(/[^a-z0-9؀-ۿ]+/i).filter((w) => w.length > 2));

/** Role relevance of a member to this message (name + instructions overlap). */
export function memberRelevance(member: TeamMember, text: string): number {
  const q = tokens(text);
  if (!q.size) return 0;
  const mine = tokens(`${member.name} ${member.instructions ?? ""}`);
  let hits = 0;
  for (const w of q) if (mine.has(w)) hits++;
  return hits;
}

export type GroupPlan<T extends TeamMember = TeamMember> = {
  kind: GroupMessageKind;
  coordinator: T | null;
  ghostCoordinator: boolean;
  /** Members who answer/work this turn, in speaking order. */
  speakers: T[];
  /** Members not speaking, each with the reason (never silent by accident). */
  skipped: { member: T; reason: "greeting" | "not_relevant" | "chat_cap" | "mentioned_others" }[];
  /** Work only: one slice per worker. */
  assignments: { member: T; slice: string }[];
  /** True when members run in parallel and the coordinator synthesizes. */
  parallel: boolean;
};

/**
 * Coordinator routing for one group message:
 * - @mentions: exactly those members (cap MAX_CHAT_SPEAKERS for chat,
 *   all mentioned for work).
 * - greeting: the coordinator alone answers; nobody else is woken.
 * - chat: coordinator + the most role-relevant members, cap 3. Rotation by
 *   `turnSeed` breaks relevance ties so a 5-8 member group does not always
 *   hear the same voices; everyone skipped carries a reason.
 * - work: every member (up to 8) gets a slice and works in parallel; the
 *   coordinator also works its slice, then synthesizes. Nobody in a work
 *   turn is silently dropped.
 */
export function planGroupTurn<T extends TeamMember>(
  members: T[],
  coordinatorId: string | null | undefined,
  userText: string,
  opts: { turnSeed?: number } = {},
): GroupPlan<T> {
  const roster = members.slice(0, MAX_TEAM_MEMBERS);
  const { coordinator, ghost } = effectiveCoordinator(roster, coordinatorId);
  const kind = classifyGroupMessage(userText);
  const text = norm(userText);
  const mentioned = roster.filter((m) => text.includes(`@${norm(m.name)}`));
  const skippedOf = (speakers: T[], reason: GroupPlan<T>["skipped"][number]["reason"]) =>
    roster.filter((m) => !speakers.includes(m)).map((member) => ({ member, reason }));

  if (mentioned.length) {
    const speakers = kind === "work" ? mentioned : mentioned.slice(0, MAX_CHAT_SPEAKERS);
    return {
      kind, coordinator, ghostCoordinator: ghost, speakers,
      skipped: skippedOf(speakers, "mentioned_others"),
      assignments: kind === "work" ? speakers.map((member) => ({ member, slice: sliceFor(member, userText) })) : [],
      parallel: kind === "work" && speakers.length > 1,
    };
  }
  if (!roster.length || !coordinator) {
    return { kind, coordinator, ghostCoordinator: ghost, speakers: [], skipped: [], assignments: [], parallel: false };
  }
  if (kind === "greeting") {
    return { kind, coordinator, ghostCoordinator: ghost, speakers: [coordinator], skipped: skippedOf([coordinator], "greeting"), assignments: [], parallel: false };
  }
  if (kind === "work") {
    // Coordinator last in speaking order: it synthesizes after the slices.
    const speakers = [...roster.filter((m) => m.id !== coordinator.id), coordinator];
    return {
      kind, coordinator, ghostCoordinator: ghost, speakers, skipped: [],
      assignments: speakers.map((member) => ({ member, slice: sliceFor(member, userText) })),
      parallel: speakers.length > 1,
    };
  }
  const seed = Math.abs(opts.turnSeed ?? 0);
  const others = roster.filter((m) => m.id !== coordinator.id)
    .map((member, i) => ({ member, score: memberRelevance(member, userText), tie: (i + seed) % Math.max(1, roster.length) }))
    .sort((a, b) => b.score - a.score || a.tie - b.tie);
  const relevant = others.filter((o) => o.score > 0).map((o) => o.member);
  // No clear specialist: one rotating member joins the coordinator so the
  // group still feels alive without waking everyone.
  const joiners = (relevant.length ? relevant : others.slice(0, 1).map((o) => o.member)).slice(0, MAX_CHAT_SPEAKERS - 1);
  const speakers = [...joiners, coordinator];
  return {
    kind, coordinator, ghostCoordinator: ghost, speakers,
    skipped: roster.filter((m) => !speakers.includes(m)).map((member) => ({
      member,
      reason: (memberRelevance(member, userText) > 0 ? "chat_cap" : "not_relevant") as "chat_cap" | "not_relevant",
    })),
    assignments: [], parallel: false,
  };
}

/** One member's slice of a team goal: its own role's part, nothing else. */
export function sliceFor(member: TeamMember, goal: string): string {
  const role = (member.instructions ?? "").trim().slice(0, 300);
  return `Your slice of this team goal — only the part that fits your role${role ? ` (${role})` : ""}: ${goal.trim().slice(0, 2000)}`;
}

/** PASS/SKIP is an internal signal; it must never reach the user. */
export function isPass(answer: string): boolean {
  return /^\s*(PASS|SKIP)\s*[.!]?\s*$/i.test(answer ?? "");
}
export function stripPass(answer: string): string {
  return isPass(answer) ? "" : (answer ?? "").trim();
}

/** One shared step budget for a whole team task. Members reserve their
 * ceiling up front; what they actually spend is recorded, and no member
 * can starve the synthesis reserve. */
export class TeamBudget {
  readonly total: number;
  spent = 0;
  private reserved = 0;
  constructor(total = TEAM_STEP_BUDGET) { this.total = Math.max(1, total); }
  /** Steps a worker may use now (0 = budget exhausted, do not start). */
  allowance(workersLeft: number, synthesisReserve = 4): number {
    const free = this.total - this.spent - this.reserved - synthesisReserve;
    if (free <= 0) return 0;
    return Math.max(1, Math.min(TEAM_MEMBER_MAX_STEPS, Math.floor(free / Math.max(1, workersLeft))));
  }
  reserve(steps: number) { this.reserved += Math.max(0, steps); }
  settle(reservedSteps: number, actualSteps: number) {
    this.reserved = Math.max(0, this.reserved - Math.max(0, reservedSteps));
    this.spent += Math.max(0, actualSteps);
  }
  get remaining() { return Math.max(0, this.total - this.spent - this.reserved); }
  snapshot() { return { budgetSteps: this.total, spentSteps: this.spent, remainingSteps: this.remaining }; }
}

export type TeamItemResult<T extends TeamMember = TeamMember> = {
  member: T;
  slice: string;
  status: "done" | "failed" | "skipped_budget" | "pass";
  text: string;
  error?: string;
  steps: number;
  chars: number;
  idempotencyKey: string;
  deduped?: boolean;
};

/** Deterministic idempotency key for one delegation/effect. */
export function delegationKey(parts: (string | number)[]): string {
  const raw = parts.join(":");
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < raw.length; i++) {
    h1 = Math.imul(h1 ^ raw.charCodeAt(i), 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ raw.charCodeAt(raw.length - 1 - i), 0x811c9dc5) >>> 0;
  }
  return `team-${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

/**
 * Run team slices in parallel with a concurrency cap and one shared budget.
 * A member's failure is recorded, never thrown into the team and never
 * hidden. Re-running the same idempotency key returns the first result
 * instead of doing the work (and its side effects) twice.
 */
export async function runTeamParallel<T extends TeamMember>(
  assignments: { member: T; slice: string; idempotencyKey?: string }[],
  worker: (a: { member: T; slice: string; maxSteps: number; idempotencyKey: string }) =>
    Promise<{ text: string; steps?: number }>,
  opts: {
    concurrency?: number;
    budget?: TeamBudget;
    depth?: number;
    seen?: Map<string, Promise<TeamItemResult<T>>>;
    onSettled?: (done: number, total: number, r: TeamItemResult<T>) => void;
  } = {},
): Promise<{ results: TeamItemResult<T>[]; budget: TeamBudget; peakConcurrency: number }> {
  if ((opts.depth ?? 0) > MAX_DELEGATION_DEPTH) throw new Error("Delegation depth limit reached");
  const budget = opts.budget ?? new TeamBudget();
  const seen = opts.seen ?? new Map<string, Promise<TeamItemResult<T>>>();
  const concurrency = Math.max(1, Math.min(opts.concurrency ?? TEAM_CONCURRENCY, assignments.length || 1));
  const results: TeamItemResult<T>[] = new Array(assignments.length);
  let next = 0, active = 0, peak = 0, settled = 0;

  const runOne = async (index: number): Promise<void> => {
    const a = assignments[index];
    const key = a.idempotencyKey ?? delegationKey([a.member.id, a.slice]);
    const prior = seen.get(key);
    if (prior) {
      results[index] = { ...(await prior), deduped: true };
      settled++; opts.onSettled?.(settled, assignments.length, results[index]);
      return;
    }
    const work = (async (): Promise<TeamItemResult<T>> => {
      const maxSteps = budget.allowance(assignments.length - settled);
      if (maxSteps <= 0) {
        return { member: a.member, slice: a.slice, status: "skipped_budget", text: "", steps: 0, chars: 0, idempotencyKey: key, error: "team budget exhausted" };
      }
      budget.reserve(maxSteps);
      try {
        const out = await worker({ member: a.member, slice: a.slice, maxSteps, idempotencyKey: key });
        const text = stripPass(out.text ?? "");
        const steps = Math.max(0, Math.min(out.steps ?? 1, maxSteps));
        budget.settle(maxSteps, steps);
        return {
          member: a.member, slice: a.slice, status: text ? "done" : "pass", text,
          steps, chars: text.length, idempotencyKey: key,
        };
      } catch (error) {
        budget.settle(maxSteps, 1);
        return {
          member: a.member, slice: a.slice, status: "failed", text: "", steps: 1, chars: 0,
          idempotencyKey: key, error: error instanceof Error ? error.message.slice(0, 300) : "failed",
        };
      }
    })();
    seen.set(key, work);
    results[index] = await work;
    settled++; opts.onSettled?.(settled, assignments.length, results[index]);
  };

  const lanes = Array.from({ length: concurrency }, async () => {
    for (;;) {
      const index = next++;
      if (index >= assignments.length) return;
      active++; peak = Math.max(peak, active);
      try { await runOne(index); } finally { active--; }
    }
  });
  await Promise.all(lanes);
  return { results, budget, peakConcurrency: peak };
}

/** Honest final report: what got done, what did not, measured cost. Plain
 * friend text, in the user's language, no PASS, no invented success. */
export function composeTeamReport<T extends TeamMember>(
  results: TeamItemResult<T>[],
  opts: { arabic?: boolean; budget?: TeamBudget } = {},
): string {
  const ar = opts.arabic ?? false;
  const done = results.filter((r) => r.status === "done");
  const notDone = results.filter((r) => r.status !== "done");
  const steps = results.reduce((n, r) => n + r.steps, 0);
  const lines: string[] = [];
  lines.push(ar ? `تم (${done.length}/${results.length}):` : `Done (${done.length}/${results.length}):`);
  for (const r of done) lines.push(`- ${r.member.name}: ${r.text.slice(0, 400)}`);
  if (!done.length) lines.push(ar ? "- لسه مفيش حاجة خلصت." : "- Nothing finished yet.");
  if (notDone.length) {
    lines.push(ar ? "لم يتم:" : "Not done:");
    for (const r of notDone) {
      const why = r.status === "pass" ? (ar ? "معندوش إضافة مفيدة هنا" : "had nothing useful to add")
        : r.status === "skipped_budget" ? (ar ? "ميزانية الفريق خلصت قبل دوره" : "the team budget ran out first")
        : (ar ? "حصلت مشكلة عنده" : "hit a problem");
      lines.push(`- ${r.member.name}: ${why}${r.error && r.status === "failed" ? ` (${r.error.slice(0, 120)})` : ""}`);
    }
  }
  if (opts.budget) {
    lines.push(ar
      ? `التكلفة المقاسة: ${steps} خطوة من ميزانية الفريق (${opts.budget.total}).`
      : `Measured cost: ${steps} steps of the team budget (${opts.budget.total}).`);
  }
  return lines.join("\n");
}

/** Short coordinator update, only at real milestones (start / half / end). */
export function teamUpdateLine(kind: "started" | "half" | "finished", names: string[], arabic: boolean): string {
  if (arabic) {
    if (kind === "started") return `تمام، قسمت الشغل على ${names.join(" و")} وبدأنا. هقولك أول ما نخلص.`;
    if (kind === "half") return "وصلنا لنص الشغل تقريبًا، مكملين.";
    return "خلصنا، دي النتيجة تحت.";
  }
  if (kind === "started") return `On it — I split the work between ${names.join(" and ")} and we started. I'll report back when we're done.`;
  if (kind === "half") return "About halfway there, still working.";
  return "Done — the result is below.";
}
