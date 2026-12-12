/** @doc Long-task support for the agent loop: tool-failure reflection and context compaction. */
type Msg = { role: string; content?: string | null; tool_calls?: any[]; tool_call_id?: string; name?: string };

export const MAX_SAME_FAILURES = 3;

/** Tracks repeated failures of the same tool+input so the agent changes approach instead of looping. */
export function createFailureTracker() {
  const counts = new Map<string, number>();
  const keyOf = (name: string, args: unknown) => `${name}:${JSON.stringify(args ?? {}).slice(0, 500)}`;
  return {
    /** Non-mutating look-ahead: has this exact call already failed enough
     *  times that repeating it verbatim must be refused before it runs? */
    peek(name: string, args: unknown): { attempt: number; giveUp: boolean } {
      const attempt = counts.get(keyOf(name, args)) ?? 0;
      return { attempt, giveUp: attempt >= MAX_SAME_FAILURES };
    },
    record(name: string, args: unknown, ok: boolean): { attempt: number; note: string | null; giveUp: boolean } {
      const key = keyOf(name, args);
      if (ok) { counts.delete(key); return { attempt: 0, note: null, giveUp: false }; }
      const attempt = (counts.get(key) ?? 0) + 1;
      counts.set(key, attempt);
      if (attempt >= MAX_SAME_FAILURES) return { attempt, giveUp: true, note: `This exact action failed ${attempt} times. Do not repeat it. Use a different method, or tell the user honestly what blocked you.` };
      return { attempt, giveUp: false, note: `Self-check (attempt ${attempt}/${MAX_SAME_FAILURES}): read the error, find the cause, then change the code, selector or approach before retrying. If on a website, use look to see the page first.` };
    },
  };
}

/** Real serialized size: tool_call arguments and array parts (data-URL photos)
 *  count too. Counting them as ~0 let a 641k-char request pass a 40k budget
 *  and every provider rejected the same conversation forever (Dec 12). */
export function messageSize(m: Msg): number {
  try { return JSON.stringify(m).length; } catch { return typeof m.content === "string" ? m.content.length : 2000; }
}
export const messagesSize = (messages: Msg[]) => messages.reduce((n, m) => n + messageSize(m), 0);

/** Drop tool messages whose call is gone and assistant tool_calls with no
 *  result after them — providers 400 on orphan tool shapes. */
export function dropOrphanTools(messages: Msg[]): Msg[] {
  const callIds = new Set<string>();
  for (const m of messages) if (m.role === "assistant") for (const c of m.tool_calls ?? []) if (c?.id) callIds.add(c.id);
  const answered = new Set(messages.filter((m) => m.role === "tool" && m.tool_call_id).map((m) => m.tool_call_id as string));
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "tool" && (!m.tool_call_id || !callIds.has(m.tool_call_id))) messages.splice(i, 1);
    else if (m.role === "assistant" && m.tool_calls?.length && !m.tool_calls.some((c) => answered.has(c?.id))) {
      const { tool_calls: _drop, ...rest } = m;
      messages[i] = { ...rest, content: typeof m.content === "string" && m.content ? m.content : "[earlier tool step omitted]" };
    }
  }
  return messages;
}

const DATA_URL = /data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]{200,}/gi;
export const stripDataBlobs = (text: string) => text.replace(DATA_URL, "[embedded file omitted]");

/** Shrinks the HISTORY to a HARD budget, keeping the latest turns intact.
 *  System messages are EXCLUDED from the budget and never shortened or
 *  dropped (Phase 1): the pinned prompt alone is ~27k chars, so counting
 *  it against a 40k budget crushed real history to almost nothing. The
 *  last 6 user turns are protected from dropping/shortening (huge tool
 *  results inside them may still shrink). */
export const HISTORY_BUDGET_CHARS = 60_000;
export const PROTECTED_TURNS = 6;
/** Separate safety ceiling for system text alone (prompt + memories +
 * skills). Not part of the history budget; only a bloated system (e.g.
 * 30 custom skills) is ever trimmed, from the tail. */
export const SYSTEM_MAX_CHARS = 48_000;
export function compactMessages(messages: Msg[], budget = HISTORY_BUDGET_CHARS, keepRecent = 5): Msg[] {
  if (messages.some((m) => m.tool_calls?.length)) dropOrphanTools(messages);
  // Cached per-message sizes: re-stringifying the whole transcript on every
  // shorten/drop iteration made compaction quadratic — a ~120-turn history
  // with browser DOM dumps took >8s of blocked event loop per agent step.
  let sizes = messages.map(messageSize);
  const historyTotal = () => messages.reduce((n, m, i) => n + (m.role === "system" ? 0 : sizes[i] ?? 0), 0);
  let total = historyTotal();
  const size = () => total;
  const resync = () => { sizes = messages.map(messageSize); total = historyTotal(); };
  // Protected window: from the PROTECTED_TURNS-th last user message onward.
  const protectedFrom = () => {
    let seen = 0, lastUser = messages.length;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role !== "user") continue;
      if (seen === 0) lastUser = i;
      if (++seen === PROTECTED_TURNS) return i;
    }
    // Fewer turns than the protected window: only the last user message
    // itself is protected, older tool/assistant bulk can still drop.
    return lastUser;
  };
  // Embedded data URLs (photos/files) are never useful as base64 text and
  // can be 500k chars in one message: strip them everywhere, including
  // the last user message (its words stay verbatim).
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (typeof m.content === "string" && m.content.includes("base64,")) messages[i] = { ...m, content: stripDataBlobs(m.content) };
    else if (Array.isArray(m.content)) {
      messages[i] = { ...m, content: (m.content as any[]).map((part) => {
        const url = part?.image_url?.url;
        return typeof url === "string" && url.startsWith("data:") && url.length > 4000
          ? { type: "text", text: "[photo omitted to fit context]" } : part;
      }) as never };
    }
  }
  resync();
  // System safety ceiling (separate from the history budget).
  let systemTotal = messages.reduce((n, m, i) => n + (m.role === "system" ? sizes[i] ?? 0 : 0), 0);
  if (systemTotal > SYSTEM_MAX_CHARS) {
    for (let i = messages.length - 1; i >= 0 && systemTotal > SYSTEM_MAX_CHARS; i--) {
      const m = messages[i];
      if (m.role !== "system" || typeof m.content !== "string") continue;
      const excess = systemTotal - SYSTEM_MAX_CHARS;
      const keep = Math.max(2_000, m.content.length - excess);
      if (m.content.length <= keep) continue;
      messages[i] = { ...m, content: `${m.content.slice(0, keep - 500)}\n…[saved context shortened to fit]…\n${m.content.slice(-400)}` };
      const next = messageSize(messages[i]);
      systemTotal += next - (sizes[i] ?? 0);
      sizes[i] = next;
    }
  }
  if (size() <= budget) return messages;
  const shortenText = (c: string, head: number, tail: number) =>
    c.length > head + tail + 60 ? `${c.slice(0, head)}\n…[output shortened to fit context; rerun if needed]…\n${c.slice(-tail)}` : c;
  const shorten = (i: number, head: number, tail: number) => {
    const m = messages[i];
    if (m.role === "system") return;
    if (typeof m.content === "string") messages[i] = { ...m, content: shortenText(stripDataBlobs(m.content), head, tail) };
    else if (Array.isArray(m.content)) {
      // Photo parts: keep small https images, drop huge data URLs to a note.
      const parts = (m.content as any[]).map((p) => {
        const url = p?.image_url?.url;
        if (typeof url === "string" && url.length > 4000) return { type: "text", text: "[photo omitted to fit context]" };
        if (typeof p?.text === "string") return { ...p, text: shortenText(p.text, head, tail) };
        return p;
      });
      messages[i] = { ...m, content: parts as never };
    }
    const cur = messages[i];
    if (cur.tool_calls?.length) messages[i] = { ...cur, tool_calls: cur.tool_calls.map((c: any) => c?.function?.arguments?.length > head + tail + 60 ? { ...c, function: { ...c.function, arguments: shortenText(c.function.arguments, head, tail) } } : c) };
    const next = messageSize(messages[i]);
    total += next - (sizes[i] ?? 0);
    sizes[i] = next;
  };
  const toolIdx = () => messages.map((m, i) => (m.role === "tool" ? i : -1)).filter((i) => i >= 0);
  for (const i of toolIdx().slice(0, Math.max(0, toolIdx().length - keepRecent))) {
    shorten(i, 400, 150);
    // Embedded data URLs (photos/files) are never useful as base64 text and
  // can be 500k chars in one message: strip them everywhere, including
  // the last user message (its words stay verbatim).
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (typeof m.content === "string" && m.content.includes("base64,")) messages[i] = { ...m, content: stripDataBlobs(m.content) };
    else if (Array.isArray(m.content)) {
      messages[i] = { ...m, content: (m.content as any[]).map((part) => {
        const url = part?.image_url?.url;
        return typeof url === "string" && url.startsWith("data:") && url.length > 4000
          ? { type: "text", text: "[photo omitted to fit context]" } : part;
      }) as never };
    }
  }
  resync();
  // System safety ceiling (separate from the history budget).
  let systemTotal = messages.reduce((n, m, i) => n + (m.role === "system" ? sizes[i] ?? 0 : 0), 0);
  if (systemTotal > SYSTEM_MAX_CHARS) {
    for (let i = messages.length - 1; i >= 0 && systemTotal > SYSTEM_MAX_CHARS; i--) {
      const m = messages[i];
      if (m.role !== "system" || typeof m.content !== "string") continue;
      const excess = systemTotal - SYSTEM_MAX_CHARS;
      const keep = Math.max(2_000, m.content.length - excess);
      if (m.content.length <= keep) continue;
      messages[i] = { ...m, content: `${m.content.slice(0, keep - 500)}\n…[saved context shortened to fit]…\n${m.content.slice(-400)}` };
      const next = messageSize(messages[i]);
      systemTotal += next - (sizes[i] ?? 0);
      sizes[i] = next;
    }
  }
  if (size() <= budget) return messages;
  }
  // Browser tasks: the RECENT tool results are the huge ones (full DOM dumps).
  for (const [head, tail] of [[3000, 1000], [800, 300], [200, 80]] as const)
    for (const i of toolIdx().slice(-keepRecent)) { if (size() <= budget) break; shorten(i, head, tail); }
  const lastUserIdx = () => messages.map((m, i) => (m.role === "user" ? i : -1)).filter((i) => i >= 0).pop() ?? -1;
  // Long assistant/user turns, then system (memories/skills can bloat it).
  for (const [head, tail] of [[600, 200], [200, 60]] as const)
    for (let i = 0; i < messages.length && size() > budget; i++) {
      if (messages[i].role === "system" || i === lastUserIdx()) continue;
      if (i >= protectedFrom() && messages[i].role === "user") continue; // recent user words stay verbatim
      shorten(i, head, tail);
    }
  // Still over: drop oldest history (pair-safe), keep system + last user.
  // Batch the drop (enough oldest messages to cover the excess, then one
  // orphan cleanup) instead of splice+rescan per message.
  while (size() > budget) {
    const keepUser = lastUserIdx();
    let excess = size() - budget;
    const dropIdx = new Set<number>();
    const protect = protectedFrom();
    for (let i = 0; i < messages.length && excess > 0; i++) {
      if (messages[i].role === "system" || i === keepUser || i >= protect) continue;
      dropIdx.add(i);
      excess -= sizes[i] ?? 0;
    }
    if (!dropIdx.size) break;
    for (let i = messages.length - 1; i >= 0; i--) if (dropIdx.has(i)) messages.splice(i, 1);
    dropOrphanTools(messages);
    resync();
  }
  // Last resort: shrink protected tool/assistant text; system and the last
  // user message are never truncated here (fresh-context retry covers a
  // truly poisoned transcript).
  for (let i = 0; i < messages.length && size() > budget; i++) {
    if (messages[i].role === "system" || i === lastUserIdx() || messages[i].role === "user") continue;
    shorten(i, 1000, 200);
  }
  // Still over (poisoned transcript): drop oldest assistant/tool messages
  // even inside the protected window — user words and system stay.
  while (size() > budget) {
    const idx = messages.findIndex((m) => m.role === "assistant" || m.role === "tool");
    if (idx < 0) break;
    messages.splice(idx, 1);
    dropOrphanTools(messages);
    resync();
  }
  // Poisoned-history emergency only: older user turns shrink, then drop,
  // keeping at least the last two user messages and the last one verbatim.
  // Normal histories never reach here (checkpoint summary handles them).
  for (let i = 0; i < messages.length && size() > budget; i++) {
    if (messages[i].role === "user" && i !== lastUserIdx()) shorten(i, 1000, 200);
  }
  while (size() > budget && messages.filter((m) => m.role === "user").length > 2) {
    const idx = messages.findIndex((m) => m.role === "user");
    if (idx < 0 || idx === lastUserIdx()) break;
    messages.splice(idx, 1);
    dropOrphanTools(messages);
    resync();
  }
  return messages;
}

/** Cap one tool result before it enters the model transcript (browser DOM dumps). */
export function capToolResultForModel(result: string, max = 12_000): string {
  if (result.length <= max) return result;
  const head = Math.floor(max * 0.75);
  return `${result.slice(0, head)}\n…[tool output truncated: ${result.length} chars total; narrow the query or read a specific part if you need more]…\n${result.slice(-(max - head))}`;
}

export const PLANNING_RULES = `Think, act, observe and verify internally until the goal is delivered. Speak naturally like a friend: one short sentence before substantial external work, then separate updates only for real discoveries or a change of approach. Never narrate tools, execution steps/counts or internal provider/fetching costs unless explicitly asked. Ordinary conversation, lookups and short requests need no plan or task card. For genuinely large multi-part work, call update_plan FIRST with 3-5 short deliverables (real deliverable names, not tools), then work through it, marking finished steps [x] by calling update_plan again. Use the most suitable available tool; do not force simple work into start_long_task. When an action fails, inspect the cause and switch to a genuinely different route (browser fails -> read_url/web_search/http_request; read_url fails -> browser or another source; a connected app fails -> the service's own site in the browser or connect_app; code fails -> a different approach, not the same code again; an Apify Actor fails -> another Actor or find_tools) — try at least 2 distinct routes before reporting any blocker, and never replay a write with an unknown outcome or repeat an exact call that already failed repeatedly. Verify before claiming completion. Ask the user ONLY when the answer would change the outcome: a different recipient, amount, date, a public or irreversible result, a cost, or a needed sign-in/approval. Everything else: pick a sensible default, mention it in one short line, and keep going. When you truly must ask, batch every open question into ONE ask_user call. Explain real user purchases and necessary payments honestly. Final answer: the result itself, short and friendly, with descriptively named links/files and unfinished parts stated plainly.`;

/** Big multi-part work starts with a short plan, before any other tool. */
export const BIG_TASK_PLAN_DIRECTIVE = "This is big multi-part work: before any other tool (asking the user or an approval card excepted), call update_plan with 3-5 short deliverables — the real things you will hand over, not tool names or execution steps. Then start on the first one and mark each [x] as it finishes.";

/** Injected with mid-run steering so the plan tracks the user's new words. */
export const STEER_PLAN_NOTE = "[The user just sent new instructions while you were working — they steer this same task, they are not a new task. Fold them into what you are doing now, drop anything they replaced, and if there is a current plan or this is big multi-part work, call update_plan now with the revised 3-5 deliverables before continuing.]";

/**
 * Ask-gate: a question is worth interrupting the user for only when the
 * answer changes the outcome. Technical asks (IDs/code/API details the
 * agent can find itself) and a second ask in the same run are rejected
 * once, so the model checks its context / picks a default first; if it
 * still asks after that, the card goes through (see agentLoop).
 */
export function askGateRejection(question: string, asksAlreadyShown: number, gateAlreadyUsed: boolean): string | null {
  if (gateAlreadyUsed) return null;
  if (looksLikeTechnicalAsk(question)) {
    return "Not asked: that is a technical detail you can find yourself. Check what you already have first (earlier messages, saved memories, read_telegram_messages, list_connected_accounts, list_my_bots, read_vault) and use your tools. Only ask again if it truly needs the user's own sign-in, approval, or a choice that changes the recipient, amount, date, public/irreversible outcome or cost — and batch every open question into that one ask_user.";
  }
  if (asksAlreadyShown >= 1) {
    return "Not asked yet: you already asked once in this run. First check the conversation, saved context and tool results, and pick a sensible default for anything that does not change the recipient, amount, date, public/irreversible outcome or cost (mention the default in one line and continue). Only ask again if the answer truly changes the outcome or needs sign-in/approval — and batch every remaining question into that one ask_user.";
  }
  return null;
}

/** Coarse route a tool belongs to, for the distinct-routes ledger: two
 *  browser failures are one route tried, browser + read_url is two. */
export function toolRoute(name: string): string {
  if (name === "browser") return "browser";
  if (name === "read_url") return "read";
  if (name === "web_search" || name === "news_search" || name === "search_documents") return "search";
  if (name === "http_request" || name === "dispatch_webhook") return "http";
  if (/^apify_/.test(name)) return "apify";
  if (/integration|connected_accounts|connect_app/.test(name)) return "integration";
  if (/^(run_code|file_editor|git|grep_code|code_outline|computer)/.test(name)) return "code";
  return name;
}

/** Tools that are not a route to the goal (asking, planning, discovery). */
const NON_ROUTE_TOOLS = new Set(["ask_user", "update_plan", "find_tools", "find_skills", "load_skill"]);
export const isRouteTool = (name: string) => !NON_ROUTE_TOOLS.has(name);

/**
 * On a tool failure, the mapped alternative route — injected into the
 * tool result so the next step switches method instead of retrying the
 * same way or giving up. Never overrides unknown-effect write safety:
 * a write whose outcome is unknown still must not repeat.
 */
export function alternativeRouteDirective(name: string): string {
  const route = toolRoute(name);
  const map: Record<string, string> = {
    browser: "Alternative route: do not just reopen the same page. Read it without the browser (read_url), search for the same information (web_search/news_search), call the site's public API (http_request), or use an Apify Actor for that platform (apify_search).",
    read: "Alternative route: open the page in the browser tool instead, or web_search for the same information from a different source and read that. Do not retry the same URL the same way.",
    search: "Alternative route: reword the search once, then read_url a known page directly, use the browser tool, http_request a public API, or apify_search for a platform Actor. Do not repeat the same query.",
    http: "Alternative route: read_url or open the page in the browser tool, or find the same data via web_search / a connected app. Do not repeat the identical request.",
    integration: "Alternative route: do it on the service's own website with the browser tool, or connect_app if the account is not connected yet, or find_tools for another capability. Keep doing every part that does not need that app.",
    code: "Alternative route: read the actual error, then take a different approach — smaller step, different library/language/tool (file_editor, grep_code, code_outline to inspect first). Do not rerun the same code unchanged.",
    apify: "Alternative route: apify_search for a different Actor for the same platform/data, or find_tools, or get it via browser/read_url/web_search. Do not rerun the same Actor with the same input.",
  };
  return map[route] ?? "Alternative route: switch method — find_tools for a matching capability, or use a different tool/source for the same goal. Do not repeat the identical call, and do not hand the work back to the user.";
}

/** Final text that gives up / hands the work back after tool failures. */
export function looksLikeGiveUp(text: string): boolean {
  if (looksLikeRefusal(text)) return true;
  const t = text.toLowerCase();
  return /\b(i (?:couldn'?t|could not|wasn'?t able|was not able|failed to|am unable|can'?t|cannot) (?:complete|finish|do|access|open|reach|get|find|retrieve|send|create|make)|unable to (?:complete|finish|proceed)|please (?:try again later|do it (?:yourself|manually)|open (?:it|the site) yourself)|you(?:'ll| will) need to do (?:it|this) (?:yourself|manually)|i(?:'ll| will) have to (?:stop|give up) here|there(?:'s| is) nothing (?:more|else) i can do)\b/.test(t)
    || /(مقدرتش (?:أكمل|اكمل|أخلص|اخلص|أعمل|اعمل|أوصل|اوصل)|مش قادر (?:أكمل|اكمل|أخلص|اخلص)|جرّب بنفسك|جرب بنفسك|اعملها بنفسك|للأسف مش هقدر|مش هعرف أكمل|مش هعرف اكمل)/.test(text);
}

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
