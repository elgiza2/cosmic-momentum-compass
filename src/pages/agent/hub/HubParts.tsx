import { botTintTable, lookFor, normalizeBotShape, shapeImage, shapeLuminance, shapeStyle, tintShades, type BotLook } from "./botLooks";
import { memo, useEffect, useId, useState, type ReactNode } from "react";
import { readGroupAvatar } from "./chatPrefs";
import { Bot, Check, ChevronLeft, ChevronRight, Loader2, Mic, Plus, Search, Users, X } from "lucide-react";
import type { OrbState } from "@/components/agent/AgentOrb";
import type { AgentColor, AgentInfo } from "@/lib/agentsky/client";
import type { AgentGroup } from "./hubStorage";

export type HubLang = "en" | "ar";

/** Group title like Grok Bot (preview v27/v29): first 3 member names, then ", …". */
export function groupDisplayName(names: string[], fallback = ""): string {
  const clean = names.map((n) => n.trim()).filter(Boolean);
  if (!clean.length) return fallback;
  return clean.slice(0, 3).join(", ") + (clean.length > 3 ? ", …" : "");
}

export function useGroupAvatar(id: string) {
  const [v, setV] = useState<string | null>(null);
  useEffect(() => {
    const read = () => setV(readGroupAvatar(id));
    read();
    window.addEventListener("ceyo-group-avatar", read);
    return () => window.removeEventListener("ceyo-group-avatar", read);
  }, [id]);
  return v;
}

/** Landing-page robots drawn as SVG (lavender + aurora), replicating the
 *  landing CSS characters in ceyo-landing.html (.cc-lav-body/.cc-aurora-body);
 *  the Ceyo red/black robots render from their brand images instead. */
export function BotShapeSvg({ shape, hex, size }: { shape: string; hex: string; size: number }) {
  // Unique gradient ids per instance: shared static ids made every avatar
  // reuse the first one's gradient, so colour changes never showed.
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const tint = tintShades(hex);
  if (shape === "landing-aurora") {
    return (
      <svg className="hub-bot-shape" data-shape={shape} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <linearGradient id={`cc-aurora-${uid}`} x1="0" y1="0" x2="0" y2="1">
            {tint
              ? <><stop offset="0%" stopColor="#ffffff" /><stop offset="25%" stopColor={tint.light} /><stop offset="50%" stopColor={tint.base} /><stop offset="74%" stopColor={tint.dark} /><stop offset="92%" stopColor={tint.dark} /><stop offset="100%" stopColor={tint.deep} /></>
              : <><stop offset="0%" stopColor="#ffffff" /><stop offset="28%" stopColor="#f6f0ff" /><stop offset="52%" stopColor="#e3c8ff" /><stop offset="74%" stopColor="#9a6bff" /><stop offset="92%" stopColor="#4f7cff" /><stop offset="100%" stopColor="#3b6bff" /></>}
          </linearGradient>
          <clipPath id={`cc-aurora-clip-${uid}`}><circle cx="32" cy="32" r="30" /></clipPath>
        </defs>
        <g clipPath={`url(#cc-aurora-clip-${uid})`}>
          <circle cx="32" cy="32" r="30" fill={`url(#cc-aurora-${uid})`} />
          <ellipse cx="14" cy="50" rx="22" ry="16" fill={tint ? tint.dark : "#8a3fff"} opacity="0.55" />
          <ellipse cx="36" cy="56" rx="28" ry="15" fill={tint ? tint.deep : "#265cff"} opacity="0.6" />
          <ellipse cx="52" cy="14" rx="15" ry="12" fill={tint ? tint.soft : "#ffa67a"} opacity="0.55" />
        </g>
        <ellipse cx="26.4" cy="29.4" rx="2.7" ry="5" fill="#17142b" />
        <ellipse cx="37.6" cy="29.4" rx="2.7" ry="5" fill="#17142b" />
      </svg>
    );
  }
  // landing-lavender (default drawn robot)
  return (
    <svg className="hub-bot-shape" data-shape={shape} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <radialGradient id={`cc-lav-${uid}`} cx="35%" cy="28%" r="80%">
          {tint
            ? <><stop offset="0%" stopColor={tint.light} /><stop offset="45%" stopColor={tint.soft} /><stop offset="78%" stopColor={tint.base} /><stop offset="100%" stopColor={tint.dark} /></>
            : <><stop offset="0%" stopColor="#f3e8ff" /><stop offset="45%" stopColor="#d9bfff" /><stop offset="78%" stopColor="#b388ff" /><stop offset="100%" stopColor="#9668e8" /></>}
        </radialGradient>
      </defs>
      <circle cx="32" cy="32" r="30" fill={`url(#cc-lav-${uid})`} />
      <ellipse cx="20" cy="31" rx="5" ry="3.8" fill={tint ? tint.dark : "#ff9696"} opacity="0.55" />
      <ellipse cx="44" cy="28.6" rx="5" ry="3.8" fill={tint ? tint.dark : "#ff9696"} opacity="0.55" />
      <ellipse cx="27.8" cy="25.3" rx="2.75" ry="4.55" fill="#ffffff" transform="rotate(-11 27.8 25.3)" />
      <ellipse cx="38.4" cy="23.1" rx="2.75" ry="4.55" fill="#ffffff" transform="rotate(-11 38.4 23.1)" />
    </svg>
  );
}

// Memoised: a chat window holds dozens of avatars and streaming re-renders
// the list per frame; each avatar otherwise re-read its stored look.
// The ceyo-bot-look listener inside still forces a refresh on look change.
export const BotAvatar = memo(function BotAvatar({
  agent,
  size = 46,
  className = "",
  look,
}: {
  agent: Pick<AgentInfo, "name" | "color" | "isDefault" | "look"> & { id?: string };
  size?: number;
  /** Kept for call-site compatibility (call/chat states); the avatar
   *  itself always renders the bot's look, never the default orb. */
  state?: OrbState;
  className?: string;
  look?: BotLook;
}) {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((n) => n + 1); window.addEventListener("ceyo-bot-look", f); return () => window.removeEventListener("ceyo-bot-look", f); }, []);
  // lookFor resolves every case: a look the user actually picked (explicit
  // prop below, saved bot look, or the signup-slides device pick in
  // botLooks' ceyo_bot_looks_v1 store) wins — including drawn non-image
  // shapes for the primary bot — and an untouched primary bot falls back
  // to the base default { landing-ceyo, #ffffff } (the landing Ceyo image,
  // untinted), never the AgentOrb.
  const raw = look || lookFor(agent);
  const resolved = { ...raw, shape: normalizeBotShape(raw.shape) };
  const img = shapeImage(resolved.shape);
  const tintTable = img ? botTintTable(resolved.hex, shapeLuminance(resolved.shape)) : null;
  const tintId = `cc-tint-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <span
      className={`hub-bot-avatar ${className}`}
      data-agent-color={agent.color}
      data-look={resolved.shape}
      style={shapeStyle(resolved) as import("react").CSSProperties}
      aria-label={agent.name}
    >
      {img
        ? <>
            {tintTable && (
              <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
                <defs>
                  <filter id={tintId} colorInterpolationFilters="sRGB">
                    <feColorMatrix type="matrix" values="0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0" />
                    <feComponentTransfer>
                      <feFuncR type="table" tableValues={tintTable.r} />
                      <feFuncG type="table" tableValues={tintTable.g} />
                      <feFuncB type="table" tableValues={tintTable.b} />
                    </feComponentTransfer>
                  </filter>
                </defs>
              </svg>
            )}
            <img className="hub-bot-img" src={img} alt="" width={size} height={size} loading="lazy" decoding="async" draggable={false} data-tint={resolved.hex} style={tintTable ? { filter: `url(#${tintId})` } : undefined} />
          </>
        : <BotShapeSvg shape={resolved.shape} hex={resolved.hex} size={size} />}
    </span>
  );
});

/** Compact member portraits occupy the same home-list slot as a single bot. */
export function GroupRowAvatar({ label, portraits }: { label: string; portraits: ReactNode[] }) {
  return <span className="hub-row-avatars" aria-label={label}>
    {portraits.slice(0, 3).map((portrait, index) => <span className="hub-row-avatar-member" key={index}>{portrait}</span>)}
    {!portraits.length && <Users size={24} aria-hidden />}
  </span>;
}

export function GroupAvatar({
  group,
  agents,
  size = 42,
  className = "",
}: {
  group: AgentGroup;
  agents: AgentInfo[];
  size?: number;
  className?: string;
}) {
  const members = group.memberIds
    .map((id) => agents.find((agent) => agent.id === id))
    .filter((agent): agent is AgentInfo => !!agent)
    .slice(0, 3);
  const custom = useGroupAvatar(group.id);
  if (custom) return <img className={`hub-group-avatar-img ${className}`} src={custom} alt={group.name} width={size * 1.6} height={size * 1.6} loading="lazy" decoding="async" style={{ width: size * 1.6, height: size * 1.6 }} />;
  return (
    <span className={`hub-group-avatar ${className}`} aria-label={group.name}>
      {members.map((agent, index) => (
        <span className={`hub-group-member hub-group-member-${index + 1}`} key={agent.id}>
          <BotAvatar agent={agent} size={size} />
        </span>
      ))}
      {!members.length && <Users size={size * 0.65} aria-hidden />}
    </span>
  );
}

export function HubIconButton({
  label,
  children,
  onClick,
  active = false,
  disabled = false,
  className = "",
}: {
  label: string;
  children: ReactNode;
  onClick?: () => void;
  active?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`hub-icon-button ${className}`}
      aria-label={label}
      title={label}
      data-active={active}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

export function BackButton({ lang, onClick, label }: { lang: HubLang; onClick: () => void; label?: string }) {
  return (
    <HubIconButton label={label || (lang === "ar" ? "رجوع" : "Back")} onClick={onClick}>
      {lang === "ar" ? <ChevronRight size={20} /> : <ChevronLeft size={20} />}
    </HubIconButton>
  );
}

export function HubSpinner({ label }: { label: string }) {
  return (
    <div className="hub-loading" role="status">
      <Loader2 size={19} className="animate-spin" />
      <span>{label}</span>
    </div>
  );
}

export function EmptySearch({ lang, query }: { lang: HubLang; query: string }) {
  return (
    <div className="hub-empty-state">
      <span className="hub-empty-icon"><Search size={22} /></span>
      <strong>{lang === "ar" ? "مفيش نتائج" : "No results"}</strong>
      <p>{lang === "ar" ? `جرّب كلمة تانية غير «${query}».` : `Try a different search than “${query}”.`}</p>
    </div>
  );
}

export function SelectionToggle({ selected, label }: { selected: boolean; label: string }) {
  return (
    <span className="hub-selection-toggle" data-selected={selected} aria-label={label} aria-hidden>
      {selected && <Check size={14} />}
    </span>
  );
}

export function FormFooter({
  lang,
  busy,
  disabled,
  submitLabel,
  onCancel,
}: {
  lang: HubLang;
  busy: boolean;
  disabled?: boolean;
  submitLabel: string;
  onCancel: () => void;
}) {
  return (
    <div className="hub-form-footer">
      <button type="submit" className="hub-button hub-button-primary" disabled={busy || disabled}>
        {busy && <Loader2 size={16} className="animate-spin" />}
        {submitLabel}
      </button>
      <button type="button" className="hub-button hub-button-secondary" onClick={onCancel} disabled={busy}>
        {lang === "ar" ? "إلغاء" : "Cancel"}
      </button>
    </div>
  );
}

export function ColorSwatches({ value, onChange }: { value: AgentColor; onChange: (color: AgentColor) => void }) {
  const colors: AgentColor[] = ["aurora", "ocean", "ember", "mint", "sun", "rose", "mono"];
  return (
    <div className="hub-swatches" role="radiogroup" aria-label="Bot color">
      {colors.map((color) => (
        <button
          type="button"
          role="radio"
          aria-checked={value === color}
          aria-label={color}
          className="hub-swatch"
          data-agent-color={color}
          data-selected={value === color}
          key={color}
          onClick={() => onChange(color)}
        >
          <span />
        </button>
      ))}
    </div>
  );
}

export function VoiceCaptureButton({
  lang,
  listening,
  onClick,
  waveform = false,
}: {
  lang: HubLang;
  listening: boolean;
  onClick: () => void;
  waveform?: boolean;
}) {
  const label = listening ? (lang === "ar" ? "وقّف الاستماع" : "Stop listening") : lang === "ar" ? "تحدث" : "Speak";
  return (
    <HubIconButton label={label} onClick={onClick} active={listening} className={waveform ? "hub-voice-button" : ""}>
      {waveform ? (
        <span className="hub-waveform" aria-hidden><i /><i /><i /><i /></span>
      ) : listening ? <X size={18} /> : <Mic size={18} />}
    </HubIconButton>
  );
}

export function CreateHint({ lang, onClick }: { lang: HubLang; onClick: () => void }) {
  return (
    <button type="button" className="hub-create-hint" onClick={onClick}>
      <span className="hub-create-hint-icon"><Plus size={18} /></span>
      <span>
        <strong>{lang === "ar" ? "عايز وكيل جديد؟" : "Need another agent?"}</strong>
        <small>{lang === "ar" ? "اطلبه من Ceyo أو اعمله بنفسك" : "Ask Ceyo or create it yourself"}</small>
      </span>
      <Bot size={17} />
    </button>
  );
}
