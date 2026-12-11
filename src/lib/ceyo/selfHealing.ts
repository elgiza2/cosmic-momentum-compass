/** @doc Long-task support for the agent loop: tool-failure reflection and context compaction. */
type Msg = { role: string; content?: string | null; tool_calls?: any[]; tool_call_id?: string; name?: string };

export const MAX_SAME_FAILURES = 3;

/** Tracks repeated failures of the same tool+input so the agent changes approach instead of looping. */
export function createFailureTracker() {
  const counts = new Map<string, number>();
  return {
    record(name: string, args: unknown, ok: boolean): { attempt: number; note: string | null; giveUp: boolean } {
      const key = `${name}:${JSON.stringify(args ?? {}).slice(0, 500)}`;
      if (ok) { counts.delete(key); return { attempt: 0, note: null, giveUp: false }; }
      const attempt = (counts.get(key) ?? 0) + 1;
      counts.set(key, attempt);
      if (attempt >= MAX_SAME_FAILURES) return { attempt, giveUp: true, note: `This exact action failed ${attempt} times. Do not repeat it. Use a different method, or tell the user honestly what blocked you.` };
      return { attempt, giveUp: false, note: `Self-check (attempt ${attempt}/${MAX_SAME_FAILURES}): read the error, find the cause, then change the code, selector or approach before retrying. If on a website, use look to see the page first.` };
    },
  };
}

/** Shrinks old tool outputs when the transcript grows, keeping the latest ones intact. */
export function compactMessages(messages: Msg[], budget = 40_000, keepRecent = 5): Msg[] {
  const size = () => messages.reduce((n, m) => n + (typeof m.content === "string" ? m.content.length : 2000), 0);
  if (size() <= budget) return messages;
  const shorten = (i: number, head: number, tail: number) => {
    const c = typeof messages[i].content === "string" ? (messages[i].content as string) : "";
    if (c.length > head + tail + 60) messages[i] = { ...messages[i], content: `${c.slice(0, head)}\n…[output shortened to fit context; rerun if needed]…\n${c.slice(-tail)}` };
  };
  const toolIdx = messages.map((m, i) => (m.role === "tool" ? i : -1)).filter((i) => i >= 0);
  for (const i of toolIdx.slice(0, Math.max(0, toolIdx.length - keepRecent))) {
    shorten(i, 400, 150);
    if (size() <= budget) return messages;
  }
  // Browser tasks: the RECENT tool results are the huge ones (full DOM dumps).
  // Keeping the last few intact blew past provider context limits and the
  // request 400'd, killing the reply mid-task. Truncate recent results too,
  // oldest first, keeping the very latest as intact as the budget allows.
  for (const i of toolIdx.slice(-keepRecent)) {
    if (size() <= budget) break;
    shorten(i, 3000, 1000);
  }
  for (const i of toolIdx.slice(-keepRecent)) {
    if (size() <= budget) break;
    shorten(i, 800, 300);
  }
  // Still over: long assistant/user turns (never system, never the last user message).
  const lastUser = messages.map((m, i) => (m.role === "user" ? i : -1)).filter((i) => i >= 0).pop() ?? -1;
  for (let i = 2; i < messages.length && size() > budget; i++) {
    if (messages[i].role === "system" || i === lastUser) continue;
    shorten(i, 600, 200);
  }
  return messages;
}

/** Cap one tool result before it enters the model transcript (browser DOM dumps). */
export function capToolResultForModel(result: string, max = 12_000): string {
  if (result.length <= max) return result;
  const head = Math.floor(max * 0.75);
  return `${result.slice(0, head)}\n…[tool output truncated: ${result.length} chars total; narrow the query or read a specific part if you need more]…\n${result.slice(-(max - head))}`;
}

export const PLANNING_RULES = `Think, act, observe and verify internally until the goal is delivered. Speak naturally like a friend: one short sentence before substantial external work, then separate updates only for real discoveries or a change of approach. Never narrate tools, execution steps/counts or internal provider/fetching costs unless explicitly asked. Ordinary conversation, lookups and short requests need no plan or task card. Only genuinely large multi-part projects or requested checklists use update_plan, with real deliverable names and completion checks. After finishing a plan step, call update_plan again with that step marked [x]. Use the most suitable available tool; do not force simple work into start_long_task. When an action fails, inspect the cause and change approach; never replay a write with an unknown outcome. Verify before claiming completion. Ask only for the user's actual choice, sign-in or required approval. Explain real user purchases and necessary payments honestly. Final answer: the result itself, short and friendly, with descriptively named links/files and unfinished parts stated plainly.`;

/** The model printed a tool call as text (JSON, XML or harmony syntax) instead of calling it. */
export function looksLikeFakeToolCall(text: string, toolNames: readonly string[] = []): boolean {
  if (/```(json)?\s*\{[\s\S]*"(action|tool|tool_name|function|name)"\s*:/.test(text)) return true;
  // A choice written as raw JSON ({"kind":"choice",...}) instead of the ask_user
  // tool call: the loop nudges the model to call the tool; if it still writes
  // JSON, the transcript renders it as a tappable card instead.
  if (/"kind"\s*:\s*"(choice|question)"/.test(text)) return true;
  if (/<\/?(tool_call|function_call|invoke)\b/i.test(text) || /\bto=functions\.\w+/.test(text)) return true;
  return toolNames.some((n) => n.length > 3 && new RegExp(`\\{\\s*"(name|tool)"\\s*:\\s*"${n}"`).test(text));
}

/** First-answer refusal or "do it yourself" instructions where tools could act instead. */
export function looksLikeRefusal(text: string): boolean {
  const t = text.toLowerCase();
  return /\b(i can(?:'|no)t|i(?:'m| am) (?:unable|not able)|i don'?t have (?:access|the ability)|as an ai|you (?:can|will need to|need to|should) (?:run|install|deploy|open|go to))\b/.test(t)
    || /(لا أستطيع|لا استطيع|لا يمكنني|ما اقدرش|مقدرش|مش هقدر|معنديش صلاحية|ليس لدي (?:القدرة|صلاحية)|لا أملك (?:القدرة|صلاحية)|يمكنك (?:تشغيل|تثبيت|رفع)|عليك (?:تشغيل|تثبيت|رفع))/.test(text);
}

/** The user asked for something to be done (search, open, make, send, book…), not just a chat answer. */
export function looksLikeActionRequest(text: string): boolean {
  const t = text.trim();
  if (t.length < 4) return false;
  const en = /\b(search|look up|find|open|visit|browse|check|scrape|download|create|make|build|write (?:a|an|the|me)|generate|draft|send|post|publish|book|order|schedule|remind|set up|install|deploy|run|execute|calculate|convert|translate (?:this|the)|summari[sz]e (?:this|the)|analy[sz]e|compare|research|monitor|track|edit|fix|export|upload|record|call me|wake me)\b/i;
  const ar = /(ابحث|دور|دوّر|شوف|افتح|ادخل|اعمل|اعملي|اعملّي|اكتب|اكتبلي|ابعت|ارسل|أرسل|انشر|احجز|اطلب|جدول|فكرني|فكّرني|ذكرني|نزل|نزّل|حمل|حمّل|صمم|صمّم|ابني|أنشئ|انشئ|جهز|جهّز|حلل|حلّل|قارن|ترجم|لخص|لخّص|احسب|ظبط|ظبّط|صلح|صلّح|عدل|عدّل|سجل|سجّل|تابع|راقب|هات|جيب|جبلي|نفذ|نفّذ|شغل|شغّل|كلمني|صحيني|صحّيني|ارفع|حوّل)/;
  return en.test(t) || ar.test(t);
}

/** Asking an everyday user for technical identifiers, code or API steps the agent could find out itself. */
export function looksLikeTechnicalAsk(text: string): boolean {
  const jargon = /(`?\b(?:chat_id|user_id|channel_id|group_id|message_id|getupdates|webhook|endpoint|api key|json|curl|polling|bot api)\b`?)/i;
  const ask = /\b(please (?:provide|share|send)|provide (?:me|the)|share (?:the|your)|send me (?:the|your)|i need (?:you to|the|your|either)|could you (?:give|share|send|provide)|let me know (?:the|your))\b|(أحتاج|احتاج|محتاج|برجاء|يرجى|من فضلك (?:ابعت|شارك|زود)|ابعتلي|ابعت لي|زودني|شاركني|شارك(?:ني)? ال|لو تقدر تزودني|توفّرت|توفرت)/i;
  return jargon.test(text) && ask.test(text);
}

/** Anti-bot or error pages returned as "successful" reads; tell the agent to switch source instead of retrying. */
export function blockedPageNote(result: string): string | null {
  const head = result.slice(0, 1500);
  if (!/(just a moment\.\.\.|attention required|access denied|you don'?t have permission to access|verify you are (?:a )?human|are you a robot|enable javascript and cookies|captcha|request blocked|403 forbidden|status 403)/i.test(head)) return null;
  return "Note: this site blocked automated access (anti-bot page), so the content is NOT real. Don't retry the same site. Use another source: the search-result snippets you already have, a different shop/site, a price-comparison site, or the site's public API. Good-enough data with named sources beats no answer.";
}
