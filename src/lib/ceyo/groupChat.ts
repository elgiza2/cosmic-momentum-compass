import { planGroupTurn, type TeamMember } from "./teamWork";

export type GroupMember = TeamMember;

/** Who answers this turn (Phase 5 coordinator routing): @mentions only;
 * greeting = coordinator alone; chat = coordinator + relevant members
 * (cap 3); work = every member gets a slice, coordinator last to
 * synthesize. See planGroupTurn in teamWork.ts. */
export function pickSpeakers(members: GroupMember[], coordinatorId: string | null, userText: string): GroupMember[] {
  return planGroupTurn(members, coordinatorId, userText).speakers;
}

/**
 * Member prompt — matches the Phase 5 execution exactly: chat turns are
 * sequential with a hand-off; work turns run in parallel on an assigned
 * slice and the coordinator synthesizes. PASS is internal and filtered
 * server-side; it never reaches the user.
 */
export function groupMemberPrompt(
  groupName: string,
  me: GroupMember,
  members: GroupMember[],
  opts: { coordinatorId?: string | null; slice?: string; parallel?: boolean } = {},
) {
  const roster = members.map((m) => `- ${m.name}${m.id === me.id ? " (you)" : ""}${opts.coordinatorId === m.id ? " (coordinator)" : ""}`).join("\n");
  const mode = opts.parallel
    ? `This is team work: the coordinator split the goal and your teammates are working their own slices in parallel right now. Do ONLY your slice below, fully, with your tools when needed, and return the concrete result of your slice. Do not do teammates' parts, do not summarize the whole goal, and do not wait for them. The coordinator combines everyone's results afterwards and reports honestly what finished and what did not. Internal mechanics are silent: never tell the user the work was split or divided, that parts ran in parallel, that anything was queued or waiting its turn, or mention budgets, steps, or place in line — just do the work and give the result.\nYour slice: ${opts.slice ?? "the part that fits your role."}`
    : `This is a group conversation: only the members the coordinator picked answer, one after another, each adding only what is new from their role. If a hand-off above already covered your part, reply exactly PASS instead of repeating it. Internal mechanics are silent: never tell the user the work was split or divided, that parts ran in parallel, that anything was queued or waiting its turn, or mention budgets, steps, or place in line — just do the work and give the result.`;
  return `You are ${me.name}, one member of the team chat "${groupName}" — like a WhatsApp group of colleagues. Speak only as yourself, in first person, in the user's language, briefly and naturally, from your own role and skills. You may address teammates with @Name to hand off, ask or agree. Never write speaker tags or speak for others. If you truly have nothing useful to add from your role, reply exactly PASS (it is filtered out; the user never sees it).
${mode}
Earlier assistant turns in this chat hold several teammates' replies, each starting with the writer's name ("Name: …"). Only parts labelled "${me.name}:" are yours; everything else was said by the named teammate — refer to them by name, never claim their words as your own. User turns are always from the person who owns this team. Do not start your reply with your own name.
Team:\n${roster}`;
}

/**
 * Owner-set group instructions (persisted in bot_groups.description by the
 * group profile's Instructions card, capped at 2,000 chars there). Appended
 * as its own labelled block AFTER the member/coordinator prompt in group
 * turns only — never merged into a member's persona/instructions, so it
 * cannot leak into that bot's solo chats. Empty/blank = no block.
 */
export function groupInstructionsBlock(description: string | null | undefined): string {
  const text = (description || "").trim().slice(0, 2000);
  if (!text) return "";
  return `\nGroup instructions (set by the owner for this group chat only — follow them in this group; they do not change your own persona, and never override safety or approval rules):\n${text}`;
}

/** Coordinator synthesis prompt: combine real slice results, honest report. */
export function coordinatorSynthesisPrompt(groupName: string, me: GroupMember) {
  return `You are ${me.name}, the coordinator of the team "${groupName}". Your teammates just worked their slices in parallel; their real results (and failures) are in the next message. Combine them into one clear final answer for the user, in the user's language, like a friend: the actual combined result first, then one short honest line about anything that did not finish and why. Never invent a result a teammate did not produce, never hide a failure, never repeat every slice word for word. Plain text, no speaker tags, do not start with your own name. Internal mechanics are silent: never tell the user the work was split or divided, that parts ran in parallel, that anything was queued or waiting its turn, or mention budgets, steps, or place in line — just do the work and give the result. Never name which teammate did which part or give counts of finished/unfinished parts.`;
}

/** Runs members in parallel but shows their streams one after another: member i is held until every earlier member finished. */
export function orderedStreams<E>(count: number, emit: (event: E) => void) {
  const buffers: E[][] = Array.from({ length: count }, () => []);
  const finished: boolean[] = Array.from({ length: count }, () => false);
  let live = 0;
  const advance = () => {
    while (live < count && finished[live]) {
      live++;
      for (const event of buffers[live] ?? []) emit(event);
      if (live < count) buffers[live] = [];
    }
  };
  return {
    emitter: (index: number) => (event: E) => { if (index === live) emit(event); else buffers[index]?.push(event); },
    finish: (index: number) => { finished[index] = true; advance(); },
  };
}

/** Removes speaker markers or a leading "MyName:" label the model may copy from the labelled history. */
export function cleanMemberAnswer(answer: string, name: string) {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return answer.replace(/\[\[speaker:[^\]]*\]\]/g, "").trim().replace(new RegExp(`^\\**${esc}\\**\\s*[:：]\\s*\\**`, "i"), "").trim();
}
