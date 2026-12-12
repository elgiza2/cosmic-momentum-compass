/** @doc One server-side cleaner for model reply text (Phase 1, Dec 12 2026).
 * Removes theatrical stage directions, raw internal markup and printed
 * ask_user calls before text is streamed, saved or delivered — without
 * touching legitimate content: fenced code, inline code and math survive
 * verbatim. Printed ask_user forms are extracted so the loop can turn them
 * into the real tappable question card instead of showing raw markup. */

export interface ExtractedAsk {
  question: string;
  options: string[];
  allowFreeText: boolean;
}

const MAX_QUESTION = 300;
const MAX_OPTION = 160;

function cleanOptions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((o) => (typeof o === "string" ? o : String((o as { label?: unknown; name?: unknown })?.label ?? (o as { name?: unknown })?.name ?? "")))
    .map((o) => o.trim().slice(0, MAX_OPTION))
    .filter(Boolean)
    .slice(0, 8);
}

function toAsk(question: unknown, options: unknown, allowFreeText: unknown): ExtractedAsk | null {
  const q = typeof question === "string" ? question.trim().slice(0, MAX_QUESTION) : "";
  const opts = cleanOptions(options);
  if (!q && !opts.length) return null;
  return { question: q, options: opts, allowFreeText: allowFreeText !== false };
}

/** Parse the inside of an ask_user(...) call: JSON, kwargs, positional or pipe form. */
function parseAskInner(inner: string): ExtractedAsk | null {
  const s = inner.trim();
  if (!s) return null;
  // JSON object form: ask_user({"question": "...", "options": [...]})
  if (s.startsWith("{")) {
    try {
      const parsed = JSON.parse(s) as Record<string, unknown>;
      return toAsk(parsed.question ?? parsed.title ?? parsed.text, parsed.options ?? parsed.choices, parsed.allow_free_text);
    } catch { /* fall through to looser forms */ }
  }
  // kwargs form: question="..." options=["a", "b"] allow_free_text=true
  const qMatch = /question\s*[:=]\s*("([^"]*)"|'([^']*)')/.exec(s);
  const oMatch = /(?:options|choices)\s*[:=]\s*\[([^\]]*)\]/.exec(s);
  if (qMatch || oMatch) {
    const options = oMatch ? [...oMatch[1].matchAll(/"([^"]*)"|'([^']*)'/g)].map((m) => m[1] ?? m[2]) : [];
    return toAsk(qMatch?.[2] ?? qMatch?.[3] ?? "", options, !/allow_free_text\s*[:=]\s*false/.test(s));
  }
  // Positional form: "question", ["a", "b"]
  const pos = /^"([^"]*)"\s*(?:,\s*\[([^\]]*)\])?/.exec(s) ?? /^'([^']*)'\s*(?:,\s*\[([^\]]*)\])?/.exec(s);
  if (pos) {
    const options = pos[2] ? [...pos[2].matchAll(/"([^"]*)"|'([^']*)'/g)].map((m) => m[1] ?? m[2]) : [];
    return toAsk(pos[1], options, true);
  }
  // Pipe form: question | option a | option b
  if (s.includes("|")) {
    const parts = s.split("|").map((p) => p.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
    if (parts.length) return toAsk(parts[0], parts.slice(1), true);
  }
  // Bare question text.
  return toAsk(s.replace(/^["']|["']$/g, ""), [], true);
}

/** Find a balanced (...) starting at `open` (index of "("), respecting quotes. */
function balancedParen(text: string, open: number): number {
  let depth = 0, inStr = "", esc = false;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === inStr) inStr = "";
      continue;
    }
    if (ch === '"' || ch === "'") inStr = ch;
    else if (ch === "(") depth++;
    else if (ch === ")" && --depth === 0) return i;
  }
  return -1;
}

/**
 * Extract every printed ask_user form from reply text:
 * [ask_user(...)], ask_user(...), [ask_user: q | a | b], and raw
 * {"kind":"choice",...} JSON. Returns the remaining text plus the asks.
 * Fenced code blocks are left alone (a code sample may legitimately show
 * an ask_user call) except a fenced choice-JSON block, which is a card.
 */
export function extractAskUser(text: string): { text: string; asks: ExtractedAsk[] } {
  const asks: ExtractedAsk[] = [];
  if (!text || !/ask_user|"kind"\s*:\s*"(choice|question)"/.test(text)) return { text, asks };
  // Split out fenced blocks; only process prose segments.
  const segments = text.split(/(```[\s\S]*?```)/g);
  const out = segments.map((seg) => {
    if (seg.startsWith("```")) {
      const body = seg.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
      if (/^\{[\s\S]*"kind"\s*:\s*"(choice|question)"/.test(body)) {
        try {
          const parsed = JSON.parse(body) as Record<string, unknown>;
          const ask = toAsk(parsed.question ?? parsed.title ?? parsed.text, parsed.options ?? parsed.choices, parsed.allow_free_text);
          if (ask) { asks.push(ask); return ""; }
        } catch { /* keep the block as-is */ }
      }
      return seg;
    }
    let s = seg;
    // [ask_user: question | a | b] (no parens)
    s = s.replace(/\[\s*ask_user\s*:\s*([^\]]+)\]/gi, (_m, inner: string) => {
      const ask = parseAskInner(inner);
      if (ask) asks.push(ask);
      return "";
    });
    // [ask_user(...)] and bare ask_user(...)
    for (;;) {
      const m = /\[?\s*ask_user\s*\(/i.exec(s);
      if (!m) break;
      const open = m.index + m[0].length - 1;
      const close = balancedParen(s, open);
      if (close < 0) break; // incomplete (still streaming): leave for a later pass
      const ask = parseAskInner(s.slice(open + 1, close));
      if (ask) asks.push(ask);
      let end = close + 1;
      if (s[end] === "]") end++;
      s = s.slice(0, m.index) + s.slice(end);
    }
    // Raw choice JSON in prose: {"kind":"choice","question":...,"options":[...]}
    for (;;) {
      const m = /"kind"\s*:\s*"(?:choice|question)"/.exec(s);
      if (!m) break;
      let open = -1;
      for (let i = m.index - 1; i >= 0; i--) { if (s[i] === "}") break; if (s[i] === "{") { open = i; break; } }
      if (open < 0) break;
      let depth = 0, inStr = false, esc = false, close = -1;
      for (let i = open; i < s.length; i++) {
        const ch = s[i];
        if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
        if (ch === '"') inStr = true;
        else if (ch === "{") depth++;
        else if (ch === "}" && --depth === 0) { close = i; break; }
      }
      if (close < 0) break;
      let ask: ExtractedAsk | null = null;
      try {
        const parsed = JSON.parse(s.slice(open, close + 1)) as Record<string, unknown>;
        ask = toAsk(parsed.question ?? parsed.title ?? parsed.text, parsed.options ?? parsed.choices, parsed.allow_free_text);
      } catch { /* not valid JSON: strip it anyway below */ }
      if (ask) asks.push(ask);
      s = s.slice(0, open) + s.slice(close + 1);
    }
    return s;
  });
  return { text: out.join("").replace(/\n{3,}/g, "\n\n").trim(), asks };
}

/** True when the text carries markup that must never stream live uncleaned. */
export function hasReplyLeak(text: string): boolean {
  return /ask_user\s*[(:]|\[\[speaker:|\[\s*(?:hand-off|rejected|earlier conversation recap)/i.test(text)
    || /^\s*\*[^*\n]{2,60}\*\s*$/m.test(text)
    || /"kind"\s*:\s*"(choice|question)"/.test(text);
}

const THEATRICAL_LINE = /^\s*(?:\*[^*\n]{2,80}\*|_[^_\n]{2,80}_|\([^()\n]{2,80}\)|\[[^\[\]\n]{2,80}\])\s*[.!؟?]*\s*$/;
const STEP_NARRATION = /^\s*(?:الخطوة|خطوة|step)\s*(?:الأولى|الثانية|الثالثة|الرابعة|الخامسة|\d+|[٠-٩]+)\s*[:：.\-]/i;
const TOOL_NARRATION = /^\s*(?:🔧|⚙️|🛠️|📋|🔍)\s*(?:جاري|بستخدم|بشغّل|بشغل|using|running|calling)\b/i;

/**
 * Clean one reply for the user: strip theatrical stage directions
 * (*يبتسم*, (بابتسامة), [يضحك] on their own line), step/tool narration
 * lines, speaker tags and internal markers, and "as an AI" filler.
 * Fenced code, inline code and math are preserved byte-for-byte.
 */
export function cleanReplyText(text: string): string {
  if (!text) return text;
  const { text: withoutAsks } = extractAskUser(text);
  const segments = withoutAsks.split(/(```[\s\S]*?```|`[^`\n]+`|\$\$[\s\S]*?\$\$|\$[^$\n]+\$)/g);
  const cleaned = segments.map((seg) => {
    if (/^(```|`|\$)/.test(seg)) return seg; // code / math: untouched
    let s = seg;
    s = s.replace(/\[\[speaker:[^\]]*\]\]\s*/g, "");
    s = s.replace(/\[\s*(?:hand-off|rejected|earlier conversation recap)[^\]]*\]\s*/gi, "");
    s = s
      .split("\n")
      .filter((line) => !THEATRICAL_LINE.test(line) && !STEP_NARRATION.test(line) && !TOOL_NARRATION.test(line))
      .join("\n");
    // Inline stage directions mid-sentence: "تمام *يبتسم* هعمل كده"
    s = s.replace(/(?<!\*)\s*\*[^*\n]{2,40}\*(?!\*)(?=\s|$)/g, (m) => {
      // Keep markdown emphasis intact: only a short stage-direction verb
      // phrase (*يبتسم*, *smiles*) is removed, never **bold** or real italic.
      const inner = m.trim().slice(1, -1);
      return /^(يبتسم|يضحك|يتنهد|يومئ|يغمز|يفكر|يبتسّم|تبتسم|تضحك|يقف|يجلس)/.test(inner)
        || /^(smiles|laughs|sighs|nods|grins|winks|shrugs|pauses|thinks)\b/i.test(inner) ? "" : m;
    });
    s = s.replace(/\bas an ai(?: language model)?[,،]?\s*/gi, "");
    s = s.replace(/(?:^|\s)(?:كذكاء اصطناعي|بصفتي ذكاءً? اصطناعيًا?)[,،]?\s*/g, " ");
    return s;
  });
  return cleaned.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
