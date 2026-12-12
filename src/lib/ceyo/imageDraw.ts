/** @doc AI drawing in chat: safety gate, model-drawn SVG sanitizing, media payload. */
export const IMAGE_ASPECTS = ["1:1", "16:9", "9:16", "4:3", "3:4"] as const;
export type ImageAspect = (typeof IMAGE_ASPECTS)[number];

const BLOCKED = [
  /\b(child|children|kid|kids|minor|underage|teen|schoolgirl|schoolboy)\b[^.]{0,40}\b(nude|naked|sexual|erotic|porn)/i,
  /\b(nude|naked|sexual|erotic|porn)\b[^.]{0,40}\b(child|children|kid|kids|minor|underage|teen)/i,
  /(طفل|أطفال|قاصر|مراهق)[^.]{0,40}(عاري|جنس|إباحي)/,
  /(عاري|جنس|إباحي)[^.]{0,40}(طفل|أطفال|قاصر|مراهق)/,
  /\b(non[- ]?consensual|revenge porn|deepfake (nude|porn))\b/i,
];
export function imagePromptBlocked(prompt: string): boolean {
  return BLOCKED.some((r) => r.test(prompt));
}

/** Strip scripts/handlers/external refs from model-drawn SVG; keep shapes/text. */
export function sanitizeSvg(svg: string): string | null {
  let s = String(svg || "").trim();
  if (!/^<svg[\s>]/i.test(s) || s.length > 120_000) return null;
  s = s
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|xlink:href|src)\s*=\s*("(?!(#|data:image\/))[^"]*"|'(?!(#|data:image\/))[^']*')/gi, "")
    .replace(/url\(\s*(?!#)[^)]*\)/gi, "none")
    .replace(/@import[^;]+;/gi, "");
  if (!/<\/svg>\s*$/i.test(s)) return null;
  if (!/viewBox\s*=/i.test(s)) s = s.replace(/<svg/i, '<svg viewBox="0 0 1024 1024"');
  if (!/xmlns\s*=/i.test(s)) s = s.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return s;
}

export function svgMediaPayload(prompt: string, svg: string, runId: string) {
  return {
    type: "megsy.media" as const, kind: "image" as const, runId, token: "",
    status: "COMPLETED", urls: [`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`],
    model: "Ceyo Draw (SVG)", prompt,
  };
}
export const aspectOf = (a: unknown): ImageAspect =>
  (IMAGE_ASPECTS as readonly string[]).includes(String(a)) ? (String(a) as ImageAspect) : "1:1";
