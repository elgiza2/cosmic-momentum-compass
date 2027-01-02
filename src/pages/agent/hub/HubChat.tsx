import { ReplyMoreMenu, ReportableCard, ReportTargetScope, useReportContent } from "@/components/chat/ReportContentSheet";
import { userErrorText } from "@/lib/errors";
import { consumePhonePrompt, phoneLiveEnd, phoneLiveUpdate, phoneReply, phoneSpeak, takePhoneVoiceReply } from "@/lib/native/assistantBridge";
import { useSwipeReply } from "@/hooks/useSwipeReply";
import { shouldUseExternalBrowser } from "@/lib/native/externalBrowser";
import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { RevealImage } from "@/components/chat/RevealImage";
import { appCopyRestricted } from "@/lib/appInteractionPolicy";
import { ChatLink } from "@/components/chat/ChatLink";
import { PinnedMessages } from "@/components/chat/PinnedMessages";
import {
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Clock,
  Copy,
  Flag,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Pin,
  PinOff,
  Reply,
  Search,
  Trash2,
  UserRound,
  X,
  CircleAlert,
  AudioLines,
  WifiOff,
  RotateCcw,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { agentApi, type AgentInfo } from "@/lib/agentsky/client";
import { refreshSessions, workspace } from "@/lib/agentsky/store";
import { useAgentSession } from "@/hooks/useAgentSession";
import type { VideoProposalCard as VideoProposalCardType } from "@/components/agent/Cards";
import { sanitizeInteractiveCard, cardActionMessage } from "@/lib/ceyo/interactiveCard";
import { calls } from "@/lib/calls/callStore";
import { HoldToRecord } from "./HoldToRecord";
import { VoiceMessage, MorningVoiceMessage } from "./VoiceControls";
import { FilePreview } from "./FilePreview";
import { displayUserText } from "./attachmentDisplay";
import { MediaLightbox } from "@/components/agent/MediaLightbox";
import { MediaCreator } from "./MediaCreator";
import "@/styles/chat-previews.css";
import { prefersVoiceReply, type AgentVoiceSettings, type RecordingOrigin } from "@/lib/audio/agentVoice";
import { cacheRecording } from "@/lib/audio/recordingCache";
import { transcribeRecording, unlockCallAudio } from "@/lib/audio/voiceClient";
import { ChoiceCard, ConnectAppsCard, SecretCard, readConnectApps } from "./HubCards";
import { AgentProposalCard } from "@/components/agent/AgentProposalCard";
import { orbStateFor, type AgentTurn } from "@/lib/agentsky/transcript";
import { groupTranscript, type AgentGroup } from "./hubStorage";
import "@/styles/composer-sheet.css";
import "@/styles/chat-comfort.css";
import { hasFinePointer, isMultiline, isNearBottom, loadDraft, loadScroll, nextPinned, saveDraft, saveScroll, shouldSendOnEnter } from "./chatComfort";
import { BotAvatar, HubSpinner, type HubLang } from "./HubParts";

// Liquid Glass lite chat (owner-approved trial ?lg=lite, 1 Jan 2027):
// clean CSS glass ONLY on back, bot-name pill, gift, input shell and
// the voice/send button (2 Jan 2027 rework: the per-button WebGL engine
// canvases were the lag + solid-black-first-frame report on the real
// phone, so these surfaces are now plain buttons/divs carrying the
// LG_FB_* CSS glass signature — final from frame one, no canvas).
// First-paint glass fallback (owner-approved trial lg-lite, 2 Jan 2027):
// the real WebGL glass only takes over once the shared engine has
// compiled and drawn, so on a cold load the hosts sat on the kit stock
// CSS look for a moment -- the "glass takes time to load" gap. These
// styles paint the final glass signature from the first frame instead
// (translucent fill, rim border, top highlight, blurred backdrop);
// colours come from --lg-fb-* vars scoped on .cx-chat in
// home-trial.css so light mode keeps its own light face. theme-fixed
// on each host stops the index.css bg/border remap (!important) from
// overriding them. Deliberately no background-image: it is not
// transitionable and would snap off when data-glass-ready clears the
// host, so the swap is only a short background-color/box-shadow
// crossfade over the canvas that just drew. Same size/place throughout.
const LG_FB_COMMON = {
  color: "var(--lg-fb-ink)",
  border: "1px solid var(--lg-fb-border)",
  backdropFilter: "blur(16px) saturate(1.5)",
  WebkitBackdropFilter: "blur(16px) saturate(1.5)",
  transition: "transform .16s cubic-bezier(.05,.7,.1,1)",
};
const LG_FB_BTN = { ...LG_FB_COMMON, backgroundColor: "var(--lg-fb-btn-bg)", boxShadow: "var(--lg-fb-btn-shadow)" };
const LG_FB_CARD = { ...LG_FB_COMMON, backgroundColor: "var(--lg-fb-card-bg)", boxShadow: "var(--lg-fb-card-shadow)" };
const LG_CIRCLE = { ...LG_FB_BTN, width: 44, height: 44, minWidth: 44, minHeight: 44, padding: 0, borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "none" } as const;
import { readReactions } from "./chatPrefs";
import { AttachMenu } from "./AttachMenu";
import { IntegrationApprovalCard } from "@/components/agent/IntegrationApprovalCard";
import { WalletApprovalCard } from "@/components/agent/WalletApprovalCard";
import { WalletBalanceCard } from "@/components/agent/WalletBalanceCard";
import { SocialResultsCard } from "@/components/agent/SocialResultsCard";
import { BrowserHandoffCard } from "@/components/agent/BrowserHandoffCard";
import { SecureLoginCard } from "@/components/agent/SecureLoginCard";
import { ComputerCard } from "@/components/agent/ComputerCard";
import { readTextAttachment } from "@/lib/ceyo/content";
import { parseDocumentAttachment, saveDocument } from "@/lib/ceyo/resources";
import { toast as notify } from "sonner";
import { Button } from "@/components/ui/button";
import { isUsageExhausted, usageMessageText } from "@/lib/ceyo/usage";
import { isPendingMessageConfirmed } from "@/lib/chat/pendingMessage";
import { isInterruptedReply } from "./interruptedReply";
import { collapseAckFlood } from "./ackFlood";

// Speed: markdown+KaTeX and card UIs are split out of the chat chunk so the
// shell/messages paint first; plain text shows until formatting arrives.
const FormattedAnswerLazy = lazy(() => import("@/components/chat/FormattedAnswer").then((m) => ({ default: m.FormattedAnswer })));
const FormattedAnswer = memo(function FormattedAnswer(props: { text: string; decorate?: (children: ReactNode) => ReactNode; onSend?: (text: string) => void }) {
  return <Suspense fallback={<p dir="auto" style={{ whiteSpace: "pre-wrap" }}>{props.text}</p>}><FormattedAnswerLazy {...props} /></Suspense>;
});

// Progressive reveal for the live agent bubble: the full text lives in turn
// state (saved as-is), this only smooths what is painted while streaming.
// Same bubble element throughout (stable key in the list), so no interim
// bubble and no flicker; reduced motion renders the full text at once.
const StreamReveal = memo(function StreamReveal(props: { text: string; active: boolean; fromStart?: boolean; reduced?: boolean; decorate?: (children: ReactNode) => ReactNode; onSend?: (text: string) => void }) {
  const { text, active, fromStart, reduced, decorate, onSend } = props;
  const [shownLen, setShownLen] = useState(() => (reduced || !active || !fromStart ? text.length : 0));
  const shownRef = useRef(shownLen);
  const textRef = useRef(text);
  textRef.current = text;
  useEffect(() => {
    if (reduced || !active) {
      if (shownRef.current !== textRef.current.length) { shownRef.current = textRef.current.length; setShownLen(shownRef.current); }
      return;
    }
    let alive = true;
    let raf = 0;
    const schedule = (cb: () => void): number => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(cb) : window.setTimeout(cb, 16));
    const cancel = (id: number) => { if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(id); else window.clearTimeout(id); };
    const step = () => {
      if (!alive) return;
      const target = textRef.current.length;
      const cur = shownRef.current;
      if (cur < target) {
        const next = Math.min(target, cur + Math.max(1, Math.ceil((target - cur) * 0.06)));
        shownRef.current = next;
        setShownLen(next);
      }
      raf = schedule(step);
    };
    raf = schedule(step);
    return () => { alive = false; cancel(raf); };
  }, [active, reduced]);
  const display = reduced || !active ? text : text.slice(0, Math.max(shownLen, fromStart ? 1 : 0));
  return <FormattedAnswer text={display} decorate={decorate} onSend={onSend} />;
});
const MediaCard = lazy(() => import("@/components/agent/Cards").then((m) => ({ default: m.MediaCard })));
const TaskCard = lazy(() => import("@/components/agent/Cards").then((m) => ({ default: m.TaskCard })));
const VideoProposalCard = lazy(() => import("@/components/agent/Cards").then((m) => ({ default: m.VideoProposalCard })));
const InteractiveCard = lazy(() => import("@/components/agent/InteractiveCard").then((m) => ({ default: m.InteractiveCard })));
import { askConfirm } from "@/components/common/CeyoConfirm";
import { useUsage } from "@/hooks/useUsage";
import { canMutateOwnMessage, clampWindowStart, createTapGuard, expandWindowStart, initialWindowStart, shouldShowAuthor, shouldWarnUsage } from "@/lib/chat/chatStability";

const DrawingCanvasModal = lazy(() => import("./DrawingCanvasModal"));
// Typing re-renders Composer per keystroke; these controls must not follow.
const MemoAttachMenu = memo(AttachMenu);
const MemoHoldToRecord = memo(HoldToRecord);

// Full emoji picker (Instagram style bottom sheet) opened from the + in
// the long-press reaction pill: every category, scrollable grid.
const EMOJI_CATEGORIES: { label: string; labelAr: string; emojis: string[] }[] = [
  { label: "Smileys", labelAr: "وجوه", emojis: ["😀","😁","😂","🤣","😃","😄","😅","😆","😉","😊","😋","😎","😍","😘","🥰","😗","😙","😚","🙂","🤗","🤩","🤔","🤨","😐","😑","😶","🙄","😏","😣","😥","😮","🤐","😯","😪","😫","🥱","😴","😌","😛","😜","😝","🤤","😒","😓","😔","😕","🙃","🤑","😲","☹️","🙁","😖","😞","😟","😤","😢","😭","😦","😧","😨","😩","🤯","😬","😰","😱","🥵","🥶","😳","🤪","😵","🥴","😠","😡","🤬","😷","🤒","🤕","🤢","🤮","🤧","😇","🥳","🥸","😈","👿","💀","💩","🤡","👹","👺","👻","👽","🤖","😺","😸","😹","😻","😼","😽","🙀","😿","😾"] },
  { label: "Gestures", labelAr: "إيدين", emojis: ["👍","👎","👊","✊","🤛","🤜","🤞","✌️","🤟","🤘","👌","🤌","🤏","👈","👉","👆","👇","☝️","✋","🤚","🖐️","🖖","👋","🤙","💪","🦾","🖕","✍️","🙏","👏","🙌","👐","🤲","🤝","👀","👁️","🧠","🫀","💋","👄","👅","👂","👃","🦶","🦵"] },
  { label: "Hearts", labelAr: "قلوب", emojis: ["❤️","🧡","💛","💚","💙","💜","🖤","🤍","🤎","💔","❣️","💕","💞","💓","💗","💖","💘","💝","💟","♥️","🫶","💯","💢","💥","💫","💦","💨","🕳️","💬","👁️‍🗨️","🗨️","🗯️","💭","💤"] },
  { label: "Animals", labelAr: "حيوانات", emojis: ["🐶","🐱","🐭","🐹","🐰","🦊","🐻","🐼","🐨","🐯","🦁","🐮","🐷","🐸","🐵","🙈","🙉","🙊","🐒","🐔","🐧","🐦","🐤","🦆","🦅","🦉","🦇","🐺","🐗","🐴","🦄","🐝","🐛","🦋","🐌","🐞","🐜","🦟","🦗","🕷️","🦂","🐢","🐍","🦎","🦖","🦕","🐙","🦑","🦐","🦞","🦀","🐡","🐠","🐟","🐬","🐳","🐋","🦈","🐊","🐅","🐆","🦓","🦍","🦧","🐘","🦛","🦏","🐪","🐫","🦒","🦘","🐃","🐂","🐄","🐎","🐖","🐏","🐑","🦙","🐐","🦌","🐕","🐩","🦮","🐈","🐓","🦃","🦚","🦜","🦢","🦩","🕊️","🐇","🦝","🦨","🦡","🦦","🦥","🐁","🐀","🐿️","🦔"] },
  { label: "Food", labelAr: "أكل", emojis: ["🍏","🍎","🍐","🍊","🍋","🍌","🍉","🍇","🍓","🫐","🍈","🍒","🍑","🥭","🍍","🥥","🥝","🍅","🍆","🥑","🥦","🥬","🥒","🌶️","🫑","🌽","🥕","🧄","🧅","🥔","🍠","🥐","🥯","🍞","🥖","🥨","🧀","🥚","🍳","🧈","🥞","🧇","🥓","🥩","🍗","🍖","🦴","🌭","🍔","🍟","🍕","🥪","🥙","🧆","🌮","🌯","🥗","🥘","🍝","🍜","🍲","🍛","🍣","🍱","🥟","🍤","🍙","🍚","🍘","🍥","🥠","🥮","🍢","🍡","🍧","🍨","🍦","🥧","🧁","🍰","🎂","🍮","🍭","🍬","🍫","🍿","🍩","🍪","🌰","🥜","🍯","🥛","🍼","☕","🍵","🧃","🥤","🍶","🍺","🍻","🥂","🍷","🥃","🍸","🍹","🧉","🍾"] },
  { label: "Activities", labelAr: "أنشطة", emojis: ["⚽","🏀","🏈","⚾","🥎","🎾","🏐","🏉","🥏","🎱","🪀","🏓","🏸","🏒","🏑","🥍","🏏","🪃","🥅","⛳","🪁","🏹","🎣","🤿","🥊","🥋","🎽","🛹","🛼","🛷","⛸️","🥌","🎿","⛷️","🏂","🪂","🏋️","🤼","🤸","🤺","🤾","🏌️","🏇","🧘","🏄","🏊","🤽","🚣","🧗","🚵","🚴","🏆","🥇","🥈","🥉","🏅","🎖️","🏵️","🎗️","🎫","🎟️","🎪","🤹","🎭","🩰","🎨","🎬","🎤","🎧","🎼","🎹","🥁","🎷","🎺","🎸","🪕","🎻","🎲","♟️","🎯","🎳","🎮","🎰","🧩"] },
  { label: "Objects", labelAr: "حاجات", emojis: ["⌚","📱","💻","⌨️","🖥️","🖨️","🖱️","💽","💾","💿","📀","📼","📷","📸","📹","🎥","📽️","🎞️","📞","☎️","📟","📠","📺","📻","🎙️","🎚️","🎛️","🧭","⏱️","⏲️","⏰","🕰️","⌛","⏳","📡","🔋","🔌","💡","🔦","🕯️","🪔","🧯","🛢️","💸","💵","💴","💶","💷","🪙","💰","💳","💎","⚖️","🪜","🧰","🔧","🔨","⚒️","🛠️","⛏️","🪚","🔩","⚙️","🧱","⛓️","🧲","🔫","💣","🧨","🪓","🔪","🗡️","⚔️","🛡️","🚬","⚰️","⚱️","🏺","🔮","📿","🧿","💈","⚗️","🔭","🔬","🕳️","🩹","🩺","💊","💉","🩸","🧬","🦠","🧫","🧪","🌡️","🧹","🧺","🧻","🚽","🚰","🚿","🛁","🧴","🪥","🧼","🪒","🧽","🧯","🛒","🚪","🪑","🛏️","🛋️","🪟","🧳","🎒","🌂","☂️","🧵","🪡","🧶","🪢","👓","🕶️","🥽","🥼","🦺","👔","👕","👖","🧣","🧤","🧥","🧦","👗","👘","🥻","🩱","👙","👚","👛","👜","👝","🎒","👞","👟","🥾","🥿","👠","👡","🩰","👢","👑","👒","🎩","🎓","🧢","⛑️","💄","💍","💼"] },
  { label: "Symbols", labelAr: "رموز", emojis: ["🔥","⭐","🌟","✨","⚡","☄️","💥","❄️","☃️","⛄","🌈","☀️","🌤️","⛅","🌥️","☁️","🌦️","🌧️","⛈️","🌩️","🌨️","🌪️","🌫️","🌬️","🌀","🌊","💧","☔","☂️","🌂","🌍","🌎","🌏","🌐","🗺️","🧭","🏔️","⛰️","🌋","🗻","🏕️","🏖️","🏜️","🏝️","🏞️","🏟️","🏛️","🏗️","🧱","🏘️","🏚️","🏠","🏡","🏢","🏣","🏤","🏥","🏦","🏨","🏩","🏪","🏫","🏬","🏭","🏯","🏰","💒","🗼","🗽","⛪","🕌","🛕","🕍","⛩️","🕋","⛲","⛺","🌁","🌃","🏙️","🌄","🌅","🌆","🌇","🌉","♨️","🎠","🎡","🎢","💈","🎪","🚂","🚃","🚄","🚅","🚆","🚇","🚈","🚉","🚊","🚝","🚞","🚋","🚌","🚍","🚎","🚐","🚑","🚒","🚓","🚔","🚕","🚖","🚗","🚘","🚙","🛻","🚚","🚛","🚜","🏎️","🏍️","🛵","🦽","🦼","🛺","🚲","🛴","🛹","🛼","🚏","🛣️","🛤️","⛽","🚨","🚥","🚦","🛑","🚧","⚓","🛟","⛵","🛶","🚤","🛳️","⛴️","🛥️","🚢","✈️","🛩️","🛫","🛬","🪂","💺","🚁","🚟","🚠","🚡","🛰️","🚀","🛸","🛎️","🧳","⌛","⏳","⌚","⏰","⏱️","⏲️","🕰️","🕛","🕧","🕐","🕜","🕑","🕝","🕒","🕞","🕓","🕟","🕔","🕠","🕕","🕡","🕖","🕢","🕗","🕣","🕘","🕤","🕙","🕥","🕚","🕦","🌑","🌒","🌓","🌔","🌕","🌖","🌗","🌘","🌙","🌚","🌛","🌜","🌡️","☀️","🌝","🌞","🪐","⭐","🌟","🌠","🌌","☁️","⛅","⛈️","🌤️","🌥️","🌦️","🌧️","🌨️","🌩️","🌪️","🌫️","🌬️","🌀","🌈","🌂","☂️","☔","⛱️","⚡","❄️","☃️","⛄","☄️","🔥","💧","🌊","✅","❌","⭕","➕","➖","➗","✖️","♾️","‼️","⁉️","❓","❔","❕","❗","〰️","💱","💲","⚕️","♻️","⚜️","🔱","📛","🔰","⭕","✅","☑️","✔️","❌","❎","➕","➖","➗","✖️","♾️","➰","➿","〽️","✳️","✴️","❇️","©️","®️","™️","#️⃣","*️⃣","0️⃣","1️⃣","2️⃣","3️⃣","4️⃣","5️⃣","6️⃣","7️⃣","8️⃣","9️⃣","🔟","🔠","🔡","🔢","🔣","🔤","🅰️","🆎","🅱️","🆑","🆒","🆓","ℹ️","🆔","Ⓜ️","🆕","🆖","🅾️","🆗","🅿️","🆘","🆙","🆚","🈁","🈂️","🈷️","🈶","🈯","🉐","🈹","🈚","🈲","🉑","🈸","🈴","🈳","㊗️","㊙️","🈺","🈵","🔴","🟠","🟡","🟢","🔵","🟣","🟤","⚫","⚪","🟥","🟧","🟨","🟩","🟦","🟪","🟫","⬛","⬜","◼️","◻️","◾","◽","▪️","▫️","🔶","🔷","🔸","🔹","🔺","🔻","💠","🔘","🔳","🔲"] },
];

type Bubble = {
  key: string;
  turnId: string;
  role: "user" | "agent";
  text: string;
  at?: string;
  atMs?: number;
  speaker?: AgentInfo;
  turn: any;
  partIndex: number;
  lastPart: boolean;
  turnIndex: number;
  messageId?: string;
  pinned?: boolean;
  delivery?: "sending" | "failed";
  edited?: boolean;
  deleted?: boolean;
  hasCards?: boolean;
  foldedAcks?: number;
  speakerId?: string;
  /** Cards deduped by id (within the turn and across turns, last copy wins). */
  cards?: any[];
};

function fmtTime(atMs?: number) {
  if (atMs === undefined || Number.isNaN(atMs)) return "";
  return new Date(atMs).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

const Highlight = memo(function Highlight({ text, q }: { text: string; q: string }): ReactNode {
  if (!q) return text.split(/(https?:\/\/[^\s<>]+)/g).map((part, index) => /^https?:\/\//.test(part) ? <ChatLink key={index} href={part}>{part}</ChatLink> : part);
  const parts = text.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "ig"));
  return parts.map((p, i) => (p.toLowerCase() === q.toLowerCase() ? <mark key={i}>{p}</mark> : p));
});

function ComposerInner({
  lang,
  placeholder,
  queue,
  replyTo,
  onCancelReply,
  onSend,
  onUnqueue,
  onConnect,
  onCall,
  above,
  members = [],
  draftKey,
}: {
  lang: HubLang;
  placeholder: string;
  queue: { id: string; text: string }[];
  replyTo: string | null;
  onCancelReply: () => void;
  onSend: (text: string, origin?: RecordingOrigin, images?: string[]) => void;
  onUnqueue: (id: string) => void;
  onConnect: () => void;
  /** Starts the voice call; shown in the Send slot while the input is empty. Group chats call the whole team (members speak in turn, each in its own voice). */
  onCall?: () => void;
  /** Floating control shown centered just above the input bar (scroll to latest). */
  above?: ReactNode;
  members?: AgentInfo[];
  /** Drafts survive navigating away and back, per chat. */
  draftKey?: string;
}) {
  const [text, setText] = useState(() => loadDraft(draftKey));
  const [multiline, setMultiline] = useState(false);
  const [mediaCreator, setMediaCreator] = useState(false);
  const [drawingOpen, setDrawingOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [listening, setListening] = useState(false);
  const recordingAlive = useRef(true);
  const submitGuard = useRef(false);
  const callGuard = useRef(createTapGuard(1500));
  const textarea = useRef<HTMLTextAreaElement>(null);
  const ar = lang === "ar";

  const draftKeyRef = useRef(draftKey);
  useEffect(() => {
    if (draftKeyRef.current === draftKey) return;
    draftKeyRef.current = draftKey;
    setText(loadDraft(draftKey)); setFiles([]);
  }, [draftKey]);
  // Debounced: a synchronous localStorage write per keystroke janks typing
  // on low-end phones. Flush on unmount / tab hide so drafts still survive.
  const draftRef = useRef({ draftKey, text });
  draftRef.current = { draftKey, text };
  useEffect(() => {
    const t = window.setTimeout(() => saveDraft(draftKey, text), 400);
    return () => window.clearTimeout(t);
  }, [draftKey, text]);
  useEffect(() => {
    const flush = () => saveDraft(draftRef.current.draftKey, draftRef.current.text);
    const onVis = () => { if (document.visibilityState === "hidden") flush(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { document.removeEventListener("visibilitychange", onVis); flush(); };
  }, []);
  const lastHeight = useRef(0);
  useEffect(() => {
    // Coalesce to one layout read per frame and skip when height is unchanged:
    // height:auto + scrollHeight per keystroke forced a full reflow each tap.
    const raf = requestAnimationFrame(() => {
      const el = textarea.current;
      if (!el) return;
      el.style.height = "auto";
      const h = Math.min(el.scrollHeight, 96);
      el.style.height = `${h}px`;
      if (el.selectionStart >= el.value.length) el.scrollTop = el.scrollHeight;
      if (h !== lastHeight.current) { lastHeight.current = h; setMultiline(isMultiline(el.scrollHeight)); }
    });
    return () => cancelAnimationFrame(raf);
  }, [text]);
  useEffect(() => { if (replyTo) textarea.current?.focus(); }, [replyTo]);
  // A prompt handed over by the phone (assistant sheet, widget, share sheet, alerts) is sent or drafted once.
  useEffect(() => {
    const p = consumePhonePrompt();
    if (!p) return;
    if (p.send) onSend(p.text); else { setText(p.text); textarea.current?.focus(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const submit = async () => {
    const typed = text.trim();
    // Synchronous guard: a double-tap in the same tick must not send twice
    // (the uploading state alone updates too late to stop it).
    if (submitGuard.current || uploading || (!typed && !files.length)) return;
    submitGuard.current = true;
    setUploading(true);
    try {
      const pics = files.filter((f) => f.type.startsWith("image/"));
      const images = await Promise.all(pics.map(imageToDataUrl));
      const documents = await Promise.all(files.filter((f) => !f.type.startsWith("image/")).map((f) => parseDocumentAttachment(f)));
      const refs: string[] = [];
      for (const doc of documents) {
        const saved = await saveDocument(doc);
        refs.push(`Attached document: ${doc.name}; read_file id=${saved.id}. Read its actual contents before answering. Answer ONLY from the document text below; if it does not contain the answer, say you could not read it in the document — never guess from earlier messages or images.\nDocument text:\n${doc.content.slice(0, 6000)}`);
      }
      const value = [typed || (images.length ? (ar ? "شوف الصورة دي" : "Look at this image") : ""), ...refs].filter(Boolean).join("\n\n");
      onSend(replyTo ? `> ${replyTo.slice(0, 200).replace(/\n/g, " ")}\n\n${value}` : value, {}, images);
      setText(""); setFiles([]); onCancelReply();
    } catch (error) { notify.error(error instanceof Error ? error.message : "Could not send files"); }
    finally { submitGuard.current = false; setUploading(false); }
  };

  const sendRecordingRef = useRef<(blob: Blob) => Promise<void>>(async () => {});
  const sendRecording = async (blob: Blob) => {
    setUploading(true);
    try {
      const words = await transcribeRecording(blob);
      if (!recordingAlive.current) return;
      const recordingId = crypto.randomUUID();
      await cacheRecording(recordingId, blob);
      if (!recordingAlive.current) return;
      onSend(words, { voiceOrigin: "recording", recordingId });
    } catch (error) { if (recordingAlive.current) notify.error(error instanceof Error ? error.message : "Recording unavailable"); }
    finally { if (recordingAlive.current) setUploading(false); }
  };

  sendRecordingRef.current = sendRecording;
  const addFiles = useCallback((picked: File[]) => setFiles((c) => [...c, ...picked].slice(0, 6)), []);
  const sendRecordingCb = useCallback((blob: Blob) => { void sendRecordingRef.current(blob); }, []);
  const mentionQuery = members.length ? /(?:^|\s)@([^\s@]*)$/.exec(text)?.[1] : undefined;
  const mentionMatches = mentionQuery === undefined ? [] : members.filter((m) => m.name.toLowerCase().includes(mentionQuery.toLowerCase())).slice(0, 6);
  const pickMention = (m: AgentInfo) => { setText((t) => t.replace(/@([^\s@]*)$/, `@${m.name} `)); textarea.current?.focus(); };
  const hasSend = Boolean(text.trim() || files.length);
  const showMorph = hasSend || Boolean(onCall && !listening);

  return (
    <div className="cx-composer-wrap">
      {above}
      {mentionMatches.length > 0 && <div className="cx-mentions" role="listbox">{mentionMatches.map((m) => <button type="button" role="option" key={m.id} onPointerDown={(e) => { e.preventDefault(); pickMention(m); }}><BotAvatar agent={m} size={26} /><span>{m.name}</span></button>)}</div>}
      {queue.map((q) => (
        <div className="cx-queued" key={q.id}>
          <Clock size={14} /><span>{q.text}</span>
          <button type="button" onClick={() => onUnqueue(q.id)} aria-label="Remove"><X size={14} /></button>
        </div>
      ))}
      {replyTo && (
        <div className="cx-reply-chip"><span dir="auto"><strong>{ar ? "بترد على" : "Replying to"}</strong><span className="cx-reply-chip-text">{replyTo}</span></span><button type="button" aria-label="Cancel reply" onClick={onCancelReply}><X size={14} /></button></div>
      )}
      {mediaCreator && <MediaCreator ar={ar} onClose={() => setMediaCreator(false)} />}
      {drawingOpen && <Suspense fallback={<div role="status" className="sr-only">{ar ? "بيفتح الرسم" : "Opening drawing"}</div>}><DrawingCanvasModal ar={ar} onClose={() => setDrawingOpen(false)} onAttach={(file) => setFiles((current) => [...current, file].slice(0, 6))} /></Suspense>}
      {files.length > 0 && (
        <div className="cx-files">{files.map((f, i) => f.type.startsWith("image/")
          ? <span key={`${f.name}-${i}`} className="cx-thumb"><ThumbImage file={f} /><button type="button" aria-label="Remove image" onClick={() => setFiles((c) => c.filter((_, j) => j !== i))}><X size={12} /></button></span>
          : <span key={`${f.name}-${i}`} className="cx-file-chip"><Paperclip size={13} /><span>{f.name}</span><button type="button" aria-label="Remove file" onClick={() => setFiles((c) => c.filter((_, j) => j !== i))}><X size={13} /></button></span>)}</div>
      )}
      <div className="cx-composer cx-composer-lite" data-listening={listening} data-multiline={multiline || undefined}>
        <MemoAttachMenu ar={ar} onFiles={addFiles} />
        <div className="lg-liquid lg-liquid-static" style={{ ...LG_FB_CARD, flex: 1, minWidth: 0, display: "flex", alignItems: multiline ? "flex-start" : "center", paddingInline: 14, minHeight: 44, borderRadius: multiline ? 24 : 999 }}>
        <textarea
          ref={textarea}
          rows={1}
          value={text}
          dir="auto"
          aria-label={placeholder}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (mentionMatches.length && !e.nativeEvent.isComposing && (e.key === "Enter" || e.key === "Tab")) { e.preventDefault(); pickMention(mentionMatches[0]); return; }
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && shouldSendOnEnter(hasFinePointer())) { e.preventDefault(); submit(); }
          }}
        />
        </div>
        {showMorph ? (
          <button type="button" className="lg-liquid" aria-label={hasSend ? "Send" : ar ? "مكالمة صوتية" : "Voice call"} title={hasSend ? "Send" : ar ? "مكالمة صوتية" : "Voice call"} disabled={hasSend ? uploading : undefined} style={LG_CIRCLE} onPointerEnter={hasSend ? undefined : warmCallIntent} onFocus={hasSend ? undefined : warmCallIntent} onPointerDown={hasSend ? undefined : warmCallIntent} onClick={() => { if (hasSend) void submit(); else if (onCall && callGuard.current.claim("call")) onCall(); }}>
            <span key={hasSend ? "send" : "voice"} className="cx-lg-icon-in" aria-hidden style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 20, height: 20, flex: "none" }}>
              {hasSend ? <ArrowUp size={18} /> : <AudioLines size={19} strokeWidth={2.2} />}
            </span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Warm LiveKit only on call intent (hover/focus/press of the call button). */
const warmCallIntent = () => {
  void import("@/lib/calls/preloadCall").then(({ preloadCall }) => preloadCall(true)).catch(() => {});
};

// Streaming re-renders HubChat per frame; the composer (textarea, attach
// menu, recorder) must not follow unless its own props actually change.
export const Composer = memo(ComposerInner);

// LiveKit (~577KB chunk) is NOT warmed when a chat opens — most chats never
// become calls, and warming cost every user network/battery (22 Dec 2026
// audit). It warms on call intent instead: hover/focus/pointer-down on the
// call button (warmCallIntent below), or immediately on voice=1/prewarm
// entry (App.tsx). The call path itself still loads it on tap.

// Chat Earn button glyph: flat filled gift (bow + lid + box with ribbon
// cut-outs) at 24px, pink like the Win Pro glyph — deliberately bolder and
// cleaner in the 44px circle than a thin outline icon (owner 1 Jan 2027
// found the outline gift not nice); same button surface and Earn action.
function EarnGiftIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" className="cx-earn-gift" style={{ display: "block" }} aria-hidden="true" focusable="false">
      <defs>
        <mask id="cx-earn-gift-cut">
          <rect width="24" height="24" fill="#fff" />
          <ellipse cx="7.6" cy="4.6" rx="1.45" ry="0.95" transform="rotate(-30 7.6 4.6)" fill="#000" />
          <ellipse cx="16.4" cy="4.6" rx="1.45" ry="0.95" transform="rotate(30 16.4 4.6)" fill="#000" />
          <rect x="11.05" y="7.2" width="1.9" height="14" fill="#000" />
        </mask>
      </defs>
      <g mask="url(#cx-earn-gift-cut)" fill="#f43f8e">
        <path d="M12 7.2C10.2 7.1 6.9 6.4 5.4 4.9 4.2 3.7 4.9 2 6.6 2.2 8.9 2.5 11.2 4.9 12 7.2Z" />
        <path d="M12 7.2C13.8 7.1 17.1 6.4 18.6 4.9 19.8 3.7 19.1 2 17.4 2.2 15.1 2.5 12.8 4.9 12 7.2Z" />
        <circle cx="12" cy="6.9" r="1.65" />
        <rect x="3.3" y="7.5" width="17.4" height="3.7" rx="1.85" />
        <rect x="4.8" y="12" width="14.4" height="9.1" rx="1.9" />
      </g>
    </svg>
  );
}

export function HubChat({
  lang,
  voiceSettings,
  voicePreferences,
  agent,
  group,
  agents,
  sessionId,
  tier,
  models,
  demo = false,
  onSession,
  onBack,
  onProfile,
  onDelete,
  onMarkUnread,
}: {
  lang: HubLang;
  voiceSettings: AgentVoiceSettings;
  voicePreferences: Record<string, AgentVoiceSettings>;
  agent: AgentInfo;
  group?: AgentGroup;
  agents: AgentInfo[];
  sessionId: string | null;
  tier: "free" | "pro";
  models: Parameters<typeof VideoProposalCardType>[0]["models"];
  demo?: boolean;
  onSession: (id: string | null) => void;
  onBack: () => void;
  onProfile: () => void;
  onDelete?: () => void;
  onMarkUnread?: () => void;
}) {
  const nav = useNavigate();
  const [starting, setStarting] = useState(false);
  const [firstMessage, setFirstMessage] = useState<{ id: string; text: string; images: string[]; at: string; sessionId: string | null; voiceOrigin?: "recording"; recordingId?: string; failed?: boolean } | null>(null);
  const [editing, setEditing] = useState<Bubble | null>(null);
  const [editText, setEditText] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [usageDismissed, setUsageDismissed] = useState(false);
  const usage = useUsage();
  const actionGuard = useRef(createTapGuard(700));
  const [toast, setToast] = useState<{ title: string; body?: string; tone?: "error"; id?: string } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [demoExtra, setDemoExtra] = useState<any[]>([]);
  const [reducedMotion] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  // Close on outside tap / Escape. The scrim must close on click, not
  // pointerdown: unmounting it on pointerdown let the following click
  // fall through to the three-dot button and toggle the menu back open.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); };
  }, [menuOpen]);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findIdx, setFindIdx] = useState(0);
  const bottomSentinel = useRef<HTMLDivElement>(null);
  const [sheet, setSheet] = useState<Bubble | null>(null);
  const [sheetAnchor, setSheetAnchor] = useState<{ top: number; bottom: number; left: number; right: number } | null>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const swipeReply = useSwipeReply<string>((text) => setReplyTo(text.replace(/^> [^\n]*\n\n/, "").slice(0, 200)));
  const [selectable, setSelectable] = useState<string | null>(null);
  const [reactions, setReactions] = useState<Record<string, string>>({});
  const [emojiPicker, setEmojiPicker] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [sheetPos, setSheetPos] = useState<{ left: number; top: number } | null>(null);
  // Measure the real menu height so the whole Instagram-style menu is
  // always fully inside the viewport (never clipped at the bottom).
  useLayoutEffect(() => {
    if (!sheet || !sheetAnchor || !sheetRef.current) { setSheetPos(null); return; }
    const el = sheetRef.current;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = sheet.role === "user"
      ? Math.max(12, Math.min(sheetAnchor.right - w, window.innerWidth - w - 12))
      : Math.max(12, Math.min(sheetAnchor.left, window.innerWidth - w - 12));
    const above = sheetAnchor.top - h - 8;
    const top = above >= 12 ? above
      : Math.max(12, Math.min(sheetAnchor.bottom + 8, window.innerHeight - h - 12));
    setSheetPos((p) => (p && p.left === left && p.top === top ? p : { left, top }));
  }, [sheet, sheetAnchor]);
  useEffect(() => { if (!sheet) setEmojiPicker(false); }, [sheet]);
  const [pinOverrides, setPinOverrides] = useState<Record<string, boolean>>({});
  const [userImageLightbox, setUserImageLightbox] = useState<{ url: string; name: string } | null>(null);
  const press = useRef<number | null>(null);
  const pressCancelRef = useRef<(() => void) | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const scrollKey = group ? `group:${group.id}:${sessionId || "new"}` : `bot:${agent.id}:${sessionId || "new"}`;
  const s = useAgentSession(demo ? null : sessionId, lang, demo ? null : agent.id);
  const reportContent = useReportContent();
  const ar = lang === "ar";
  const title = group?.name || agent.name;

  useEffect(() => { setReactions(readReactions()); }, []);
  useEffect(() => {
    if (!toast) return;
    const options = { ...(toast.body ? { description: toast.body } : {}), ...(toast.id ? { id: toast.id } : {}) };
    if (toast.tone === "error") notify.error(toast.title, options);
    else notify(toast.title, options);
    setToast(null);
  }, [toast]);

  const lastAgent = useMemo(() => { for (let i = s.turns.length - 1; i >= 0; i--) if (s.turns[i].type === "agent") return s.turns[i] as AgentTurn; return undefined; }, [s.turns]);
  const orb = orbStateFor(lastAgent, s.running);
  // Own notifications at the chat level, where real steps and the final answer are available.
  const nativeTurn = useRef<{ turnId: string; shown: boolean; key: string } | null>(null);
  const nativeVoice = useRef(false);
  useEffect(() => {
    if (demo) return;
    const path = "/?chat=" + encodeURIComponent(group ? "group:" + group.id : "bot:" + agent.id) + (sessionId ? "&session=" + encodeURIComponent(sessionId) : "");
    const sync = () => {
      if (s.running) {
        if (takePhoneVoiceReply()) nativeVoice.current = true;
        const id = lastAgent?.id || "pending";
        if (!nativeTurn.current || nativeTurn.current.turnId !== id) nativeTurn.current = { turnId: id, shown: nativeTurn.current?.shown || false, key: "" };
        if (!document.hidden) return;
        const step = [...(lastAgent?.steps || [])].reverse().find((item) => item.status === "active");
        const state = orb === "tool" ? "tool" : orb === "talking" ? "talking" : "thinking";
        const label = ar ? (state === "tool" ? "يعمل" : state === "talking" ? "يكتب" : "بيفكر") : (state === "tool" ? "Working" : state === "talking" ? "Writing" : "Thinking");
        const detail = step?.label || label;
        const key = state + detail;
        if (nativeTurn.current.key !== key) phoneLiveUpdate(label, detail, -1, { name: agent.name, path, state });
        nativeTurn.current.shown = true; nativeTurn.current.key = key;
      } else if (nativeTurn.current?.shown && !lastAgent?.running) {
        phoneLiveEnd(agent.name, phoneReply(lastAgent), path);
        nativeTurn.current = null;
      }
      if (!s.running && nativeVoice.current && lastAgent && !lastAgent.running) {
        nativeVoice.current = false;
        const reply = phoneReply(lastAgent);
        if (reply) phoneSpeak(reply, ar ? "ar" : "en");
      }
    };
    sync(); document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, [demo, s.running, lastAgent, orb, ar, agent.id, agent.name, group?.id, sessionId]);


  useEffect(() => { setMenuOpen(false); setFindOpen(false); setFindQuery(""); setSheet(null); setReplyTo(null); setPinOverrides({}); setDemoExtra([]); seenBubbleKeys.current = null; }, [agent.id, sessionId]);
  // Auto-follow state lives in a ref: scrolling never re-renders the message list.
  const pinnedRef = useRef(true);
  // Entrance animation only for messages that arrive after history loads —
  // never replay it for the whole history on open/return.
  const seenBubbleKeys = useRef<Set<string> | null>(null);
  const restoredKey = useRef<string | null>(null);
  const scrollKeyRef = useRef(scrollKey); scrollKeyRef.current = scrollKey;
  // Returning to a chat restores where the reader left off instead of
  // always jumping to the newest message.
  useLayoutEffect(() => {
    if (restoredKey.current === scrollKey) return;
    const el = scroller.current;
    if (!el || (s.loading && !s.turns.length)) return;
    // Same chat, new session id (first send creates the session): the reader
    // is already here — never yank them to the bottom or a saved spot.
    const prefix = (k: string) => k.split(":").slice(0, 2).join(":");
    if (restoredKey.current && prefix(restoredKey.current) === prefix(scrollKey) && s.turns.length && !pinnedRef.current) {
      restoredKey.current = scrollKey;
      return;
    }
    restoredKey.current = scrollKey;
    const saved = loadScroll(scrollKey);
    if (saved && !saved.pinned && s.turns.length) { pinnedRef.current = false; el.scrollTop = saved.top; }
    else { pinnedRef.current = true; el.scrollTop = el.scrollHeight; }
  }, [scrollKey, s.loading, s.turns.length]);
  const followLatest = () => { pinnedRef.current = true; const el = scroller.current; if (el) el.scrollTop = el.scrollHeight; };
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let saveTimer = 0;
    let lastTop = el.scrollTop;
    const onScroll = () => {
      pressCancelRef.current?.();
      // Direction-aware: scrolling up releases auto-follow even inside the
      // near-bottom slack, so streaming/resizes cannot yank the reader back.
      pinnedRef.current = nextPinned({ prevTop: lastTop, top: el.scrollTop, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, wasPinned: pinnedRef.current });
      lastTop = el.scrollTop;
      if (!saveTimer) saveTimer = window.setTimeout(() => { saveTimer = 0; saveScroll(scrollKeyRef.current, { top: el.scrollTop, pinned: pinnedRef.current }); }, 150);
    };
    // The reader's intent to scroll up must win over auto-follow before the scroll event lands.
    const release = () => { pinnedRef.current = false; };
    let touchY = 0;
    const onTouchStart = (e: TouchEvent) => { touchY = e.touches[0]?.clientY ?? 0; };
    const onTouchMove = (e: TouchEvent) => { if ((e.touches[0]?.clientY ?? 0) - touchY > 6) release(); };
    const onWheel = (e: WheelEvent) => { if (e.deltaY < 0) release(); };
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: true });
    return () => { el.removeEventListener("scroll", onScroll); el.removeEventListener("touchstart", onTouchStart); el.removeEventListener("touchmove", onTouchMove); el.removeEventListener("wheel", onWheel); };
  }, []);
  const followRaf = useRef(0);
  const scheduleFollow = useCallback(() => {
    const el = scroller.current;
    if (!el || !pinnedRef.current || followRaf.current) return;
    // One scroll per frame while streaming: tokens can land many times a
    // frame and each instant jump read as jitter (and forced a layout).
    followRaf.current = requestAnimationFrame(() => { followRaf.current = 0; if (pinnedRef.current) el.scrollTop = el.scrollHeight; });
  }, []);
  useLayoutEffect(() => {
    // A reply arriving while the reader sits near the bottom (or while the
    // agent is running after their own send) must scroll into view instead
    // of hiding behind the composer with only the latest-button showing.
    const el = scroller.current;
    if (el && !pinnedRef.current && (s.running || isNearBottom(el.scrollHeight, el.scrollTop, el.clientHeight, 420))) pinnedRef.current = true;
    scheduleFollow();
    const t = window.setTimeout(scheduleFollow, 320);
    return () => window.clearTimeout(t);
  }, [s.turns, s.queue, s.running, scheduleFollow]);
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => scheduleFollow());
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [s.turns.length === 0, scheduleFollow]);
  // Keyboard: track the visual viewport so the composer sits right above it
  // (iOS overlays the keyboard; 100dvh alone leaves the composer hidden),
  // and publish the real composer height so messages clear it exactly.
  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const vv = window.visualViewport;
    let lastH = vv?.height || window.innerHeight;
    let appliedH = 0;
    const apply = () => {
      const h = vv?.height || window.innerHeight;
      // visualViewport scroll fires constantly on iOS; writing the same
      // custom property each time invalidated style for the whole chat.
      if (h !== appliedH) { appliedH = h; section.style.setProperty("--cx-vvh", `${h}px`); }
      const el = scroller.current;
      if (el && Math.abs(h - lastH) > 40) {
        // Keyboard opened/closed: glued readers stay at the newest message,
        // history readers keep their place (no jump).
        if (pinnedRef.current || isNearBottom(el.scrollHeight, el.scrollTop, el.clientHeight, 320)) {
          pinnedRef.current = true;
          requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
        }
      }
      lastH = h;
    };
    apply();
    vv?.addEventListener("resize", apply);
    vv?.addEventListener("scroll", apply);
    window.addEventListener("orientationchange", apply);
    const wrap = section.querySelector(".cx-composer-wrap");
    let ro: ResizeObserver | undefined;
    if (wrap && typeof ResizeObserver !== "undefined") {
      let composerH = 0;
      ro = new ResizeObserver(() => {
        const h = (wrap as HTMLElement).offsetHeight;
        if (h === composerH) return;
        composerH = h;
        section.style.setProperty("--cx-composer-h", `${h}px`);
        scheduleFollow();
      });
      ro.observe(wrap);
    }
    return () => { vv?.removeEventListener("resize", apply); vv?.removeEventListener("scroll", apply); window.removeEventListener("orientationchange", apply); ro?.disconnect(); };
  }, [findOpen, scheduleFollow]);
  useEffect(() => { if (!demo && !s.running) void refreshSessions(); }, [s.running, demo]);
  useEffect(() => {
    // Refresh once when returning to the tab instead of polling every few seconds.
    if (demo || !sessionId || s.running) return;
    let hiddenAt = 0;
    const onVisible = () => { if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return; } if (hiddenAt && Date.now() - hiddenAt > 120_000) window.dispatchEvent(new Event("ceyo-action-completed")); hiddenAt = 0; };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [demo, sessionId, s.running]);
  // One notification per failure: lastAgent.error and s.error describe the
  // same event and can land in separate renders, so dedupe by turn+message
  // and give the toast a stable id (sonner replaces instead of stacking).
  const errorToasted = useRef("");
  useEffect(() => {
    const err = lastAgent?.error || s.error;
    // The persistent in-chat error row (with safe retry) covers reply
    // failures; a toast on top of it is just noise.
    if (!err || isUsageExhausted(err) || sessionId) return;
    const key = `${lastAgent?.id || sessionId || ""}:${err}`;
    if (errorToasted.current === key) return;
    errorToasted.current = key;
    setToast({ title: ar ? "الوكيل مقدرش يرد" : "No reply received", body: userErrorText(err, ar ? "حصلت مشكلة ومقدرتش أكمل. ابعتها تاني." : "Something went wrong and I couldn't finish. Please send it again."), tone: "error", id: `chat-error-${sessionId || "chat"}` });
  }, [lastAgent?.error, lastAgent?.id, s.error, ar, sessionId]);

  /** Opens the app's sign-in right away, watches for the new account and tells the bot to carry on. */
  const connectInline = async (app: { id?: string; name: string }) => {
    // Web: open the popup synchronously inside the tap (opening after the
    // awaits below loses the user gesture and gets popup-blocked).
    // Android app: never pre-open about:blank — the shell hands it to
    // Chrome as a tab we cannot navigate, stranding the user blank.
    // startIntegrationConnection opens the real URL externally instead.
    const popup = shouldUseExternalBrowser() ? null : window.open("about:blank", "_blank");
    try {
      const [{ integrations }, backend] = await Promise.all([import("@/lib/integrationsData"), import("@/lib/integrationBackend")]);
      const key = (app.id || app.name).toLowerCase().replace(/[\s_-]+/g, "");
      const item = integrations.find((i) => [i.id, i.app, i.name].some((v) => (v || "").toLowerCase().replace(/[\s_-]+/g, "") === key)) || ({ id: key, app: key, name: app.name, domain: `${key}.com`, description: "" } as never);
      const count = async () => (await backend.loadIntegrationConnections([item])).accounts.filter((a) => backend.sameApp(a.app, item.app) && a.status === "ACTIVE").length;
      const before = await count();
      const result = await backend.startIntegrationConnection(item, popup);
      if (result.mode === "redirect") return;
      if (result.mode === "needs_oauth_app") throw new Error(ar ? `اربط ${item.name} من الإعدادات ← ربط التطبيقات، هيحتاج بيانات تطبيق المطور بتاعك` : `Connect ${item.name} from Settings → Connect apps; it needs your own developer app credentials`);
      await backend.waitForConnectionRefresh(async () => (await count()) > before, result.popup);
      setToast({ title: ar ? `اتربط ${item.name}` : `${item.name} connected`, body: ar ? "الوكيل هيكمل شغله دلوقتي" : "Your bot is continuing" });
      void s.sendInternal(ar ? `اتربط ${item.name}. اتأكد من الحساب وكمّل الطلب الأصلي من النتائج المحفوظة من غير إعادة الخطوات اللي خلصت.` : `Connection completed for ${item.name}. Verify the account and continue the existing task from saved results; do not redo completed actions.`);
    } catch (error) {
      popup?.close();
      setToast({ title: ar ? "الربط ما كملش" : "Not connected", body: error instanceof Error ? error.message : "", tone: "error" });
    }
  };

  useEffect(() => {
    const onTask = (e: Event) => {
      const d = (e as CustomEvent<{ conversationId: string; task: string }>).detail;
      if (d?.task && d.conversationId === sessionId) void s.send(d.task);
    };
    window.addEventListener("ceyo-call-task", onTask);
    return () => window.removeEventListener("ceyo-call-task", onTask);
  }, [sessionId, s.send]);

  const [bgJob, setBgJob] = useState(false);
  useEffect(() => {
    if (demo || !sessionId) { setBgJob(false); return; }
    let alive = true;
    const dbPromise = import("@/integrations/supabase/legacyClient");
    const check = async () => {
      const { supabase: legacyDb } = await dbPromise;
      const { data } = await legacyDb.from("agent_jobs").select("id").eq("conversation_id", sessionId).in("status", ["queued", "running"]).limit(1);
      if (alive) setBgJob(Boolean(data?.length));
    };
    void check().catch(() => {});
    // 8s only while a reply/job may be running; 30s idle, nothing hidden.
    let t = 0;
    const tick = () => { t = window.setTimeout(() => { if (!document.hidden) void check().catch(() => {}); tick(); }, s.running ? 8000 : 30000); };
    tick();
    return () => { alive = false; window.clearTimeout(t); };
  }, [sessionId, demo, s.running]);

  const startConversation = async (text: string, origin: RecordingOrigin = {}, images: string[] = [], existingId?: string) => {
    if (demo) return;
    const messageId = existingId ?? crypto.randomUUID();
    setFirstMessage({ id: messageId, text, images, at: new Date().toISOString(), sessionId: null, ...origin });
    setStarting(true);
    try {
      const result = await agentApi.createSession({ agentId: agent.id, text, images, messageId, origin });
      workspace.upsertSession(result.session);
      setFirstMessage((pending) => pending ? { ...pending, sessionId: result.session.id } : null);
      onSession(result.session.id);
    } catch (error) {
      // Keep the user's first message on screen as failed with retry —
      // a network cut must never silently eat it.
      setFirstMessage((pending) => pending ? { ...pending, failed: true } : null);
      setToast({ title: ar ? "الرسالة ما اتبعتش" : "Message not sent", body: ar ? "رسالتك محفوظة هنا، دوس إعادة الإرسال." : "Your message is kept here — tap retry.", tone: "error" });
    } finally {
      setStarting(false);
    }
  };

  // Flatten turns into bubbles (group replies split per speaker).
  const botReacts = useMemo<Record<string, string>>(() => ({}), [s.turns]);
  const bubbles = useMemo<Bubble[]>(() => {
    const out: Bubble[] = [];
    let lastAt: string | undefined;
    const now = new Date().toISOString();
    const demoAgent = (id: string, memberIndex: number, text: string) =>
      group
        ? { id, type: "agent", text: `[[speaker: ${agents.find((a) => a.id === group.memberIds[memberIndex])?.name}]] @${agents.find((a) => a.id === group.memberIds[0])?.name} ${text}`, steps: [], cards: [] }
        : { id, type: "agent", text, steps: [], cards: [] };
    const demoTurns: any[] = ar
      ? [
          { id: "d1", type: "user", text: "عايزكم تجهزوا خطة الأسبوع", images: [], at: now },
          demoAgent("d2", 0, "تمام، هقسمها لثلاث خطوات: مراجعة الأسبوع اللي فات، أولويات النهاردة، وبعدين توزيع الباقي على الأيام."),
          { id: "d3", type: "user", text: "ابدأوا بالأولويات، وسيبوا التفاصيل لبعدين", images: [], at: now },
          demoAgent("d4", 1, "جهزت مسودة المراجعة، وهبعتها أول ما نثبت الأولويات."),
          demoAgent("d5", 0, "أولوية النهاردة: إنهاء عرض العميل. وبكرة: مراجعة الأسعار والخطة الجاية."),
          { id: "d6", type: "user", text: "ضيفوا مراجعة الأسعار يوم الجمعة", images: [], at: now },
          demoAgent("d7", 1, "اتضافت — الجمعة 4 بعد الظهر، وجهزت نقاط النقاش."),
          { id: "d8", type: "user", text: "ممتاز، ابعتوا الملخص بالليل", images: [], at: now },
          demoAgent("d9", 0, "تمام — الملخص الساعة 9 بالليل مع مهام الاثنين الجاي."),
        ]
      : [
          { id: "d1", type: "user", text: "Plan this week for me", images: [], at: now },
          demoAgent("d2", 0, "Sure — three steps: review last week, set today's priorities, then spread the rest across the week."),
          { id: "d3", type: "user", text: "Start with the priorities, details later", images: [], at: now },
          demoAgent("d4", 1, "Draft review is ready, I'll send it once we lock the priorities."),
          demoAgent("d5", 0, "Today's priority: finish the client proposal. Tomorrow: pricing review and next week's plan."),
          { id: "d6", type: "user", text: "Add the pricing review on Friday", images: [], at: now },
          demoAgent("d7", 1, "Added — Friday 4pm, and the talking points are ready."),
          { id: "d8", type: "user", text: "Perfect, send the summary tonight", images: [], at: now },
          demoAgent("d9", 0, "Will do — summary at 9pm with Monday's tasks."),
        ];
    const source: any[] = demo ? [...demoTurns, ...demoExtra] : [...s.turns];
    if (!demo && firstMessage && (!firstMessage.sessionId || firstMessage.sessionId === sessionId) && !isPendingMessageConfirmed(source, firstMessage.id)) {
      source.push({ ...firstMessage, type: "user", delivery: firstMessage.failed ? "failed" : "sending" });
    }
    // The same card (secure-login / approval / question box) can be
    // persisted on several turns; rendering every copy stacks identical
    // boxes. Keep only the last copy of each card id.
    const lastCardTurn = new Map<string, number>();
    source.forEach((turn: any, turnIndex) => {
      if (Array.isArray(turn.cards)) for (const card of turn.cards) if (card?.id) lastCardTurn.set(String(card.id), turnIndex);
    });
    source.forEach((turn: any, turnIndex) => {
      if (turn.type === "user") {
        if (/^\[reacted \S+ to: /.test(turn.text || "")) return;
        lastAt = turn.at || lastAt;
        const messageId = demo ? undefined : turn.messageId || turn.id;
        out.push({ key: turn.id, turnId: turn.id, role: "user", text: String(turn.text || "").replace(/\[\[[^\]]*\]\]\s*/g, ""), at: turn.at, atMs: turn.at ? Date.parse(turn.at) : undefined, turn, partIndex: 0, lastPart: true, turnIndex, messageId, pinned: messageId ? pinOverrides[messageId] ?? turn.pinned === true : false, delivery: turn.delivery, edited: turn.edited, deleted: turn.deleted });
        return;
      }
      const parsed = group ? groupTranscript(turn.text || "") : (turn.messages?.length ? turn.messages : [turn.text || ""]).map((text: string) => ({ speaker: "", text }));
      const parts = parsed.length ? parsed : [{ speaker: "", text: "" }];
      // The bot can react to the user's message by starting its reply with [[react:EMOJI]].
      let lastUser: Bubble | undefined;
      for (let k = out.length - 1; k >= 0; k--) if (out[k].role === "user") { lastUser = out[k]; break; }
      parts.forEach((part) => {
        // Fast path: most replies carry no react marker; skip the regex
        // pass over the full text on every stream flush.
        if (part.text.includes("[[react:")) {
          part.text = part.text.replace(/\[\[react:\s*([^\]\s]{1,8})\s*\]\]\s*/g, (_m, e: string) => { if (lastUser) botReacts[lastUser.key] = e; return ""; });
        }
        // Never show internal markers ([[speaker: …]], [[status: …]], …)
        if (part.text.includes("[[")) part.text = part.text.replace(/\[\[[^\]]*\]\]\s*/g, "");
      });
      parts.forEach((part, partIndex) => {
        const speaker = group && part.speaker ? agents.find((a) => group.memberIds.includes(a.id) && a.name === part.speaker) : undefined;
        const messageId = demo ? undefined : turn.messageId;
        const at = turn.at || lastAt;
        const seenCardIds = new Set<string>();
        const cards = Array.isArray(turn.cards) ? turn.cards.filter((card: any) => {
          if (!card?.id) return true;
          const id = String(card.id);
          if (seenCardIds.has(id) || lastCardTurn.get(id) !== turnIndex) return false;
          seenCardIds.add(id);
          return true;
        }) : undefined;
        out.push({ key: `${turn.id}-${partIndex}`, turnId: turn.id, role: "agent", text: part.text, at, atMs: at ? Date.parse(at) : undefined, speaker: speaker || agent, speakerId: (speaker || agent)?.id, turn, partIndex, lastPart: partIndex === parts.length - 1, turnIndex, messageId, pinned: messageId ? pinOverrides[messageId] ?? turn.pinned === true : false, hasCards: Boolean(cards?.length), cards });
      });
    });
    // Existing ack floods collapse to one bubble so the real chat is visible again.
    const { visible, folded } = collapseAckFlood(out);
    return visible.map((b) => folded.has(b) ? { ...b, foldedAcks: folded.get(b) } : b);
  }, [s.turns, group, agents, agent, demo, ar, firstMessage, sessionId, demoExtra, pinOverrides]);
  const lastAgentIndex = (() => { for (let k = bubbles.length - 1; k >= 0; k--) if (bubbles[k].role === "agent") return k; return -1; })();
  // Per-bubble lookups computed once per list change, not once per bubble
  // per render (the old slice/reverse/find inside the row map was O(n^2)
  // and agents.map allocated a fresh array for every voice bubble).
  const lastUserBefore = useMemo(() => {
    const arr: (Bubble | undefined)[] = new Array(bubbles.length);
    let last: Bubble | undefined;
    bubbles.forEach((b, i) => { arr[i] = last; if (b.role === "user") last = b; });
    return arr;
  }, [bubbles]);
  const agentIds = useMemo(() => agents.map((a) => a.id), [agents]);
  const composerMembers = useMemo(() => (group ? agents.filter((a) => group.memberIds.includes(a.id)) : undefined), [group, agents]);
  useEffect(() => {
    if (s.loading) return;
    if (seenBubbleKeys.current === null) seenBubbleKeys.current = new Set(bubbles.map((b) => b.key));
    else bubbles.forEach((b) => seenBubbleKeys.current!.add(b.key));
  }, [bubbles, s.loading]);


  const pinnedBubbles = useMemo(() => {
    const seen = new Set<string>();
    return bubbles.filter((bubble) => {
      if (!bubble.pinned || !bubble.messageId || !bubble.text || (bubble.role === "agent" && !bubble.lastPart) || seen.has(bubble.messageId)) return false;
      seen.add(bubble.messageId);
      return true;
    });
  }, [bubbles]);

  const pinnedMessages = useMemo(
    () => pinnedBubbles.map((bubble) => ({ key: bubble.key, text: bubble.text, speaker: bubble.role === "agent" ? bubble.speaker?.name || title : undefined })),
    [pinnedBubbles, title],
  );
  const openPinned = (key: string) => {
    pinnedRef.current = false;
    const idx = bubbles.findIndex((b) => b.key === key);
    if (idx >= 0 && idx < windowStartRef.current) setWin({ key: scrollKey, start: idx });
    requestAnimationFrame(() => document.getElementById(`cx-${key}`)?.scrollIntoView({ block: "center", behavior: "smooth" }));
  };

  const togglePin = async (bubble: Bubble) => {
    const messageId = bubble.messageId;
    if (!messageId || demo || !actionGuard.current.claim(`pin:${messageId}`)) return;
    const next = !bubble.pinned;
    setPinOverrides((current) => ({ ...current, [messageId]: next }));
    setSheet(null);
    try {
      await agentApi.setMessagePinned(messageId, next);
    } catch (error) {
      setPinOverrides((current) => ({ ...current, [messageId]: !next }));
      setToast({ title: ar ? "التثبيت ما كملش" : "Could not update the pin", body: error instanceof Error ? error.message : undefined, tone: "error" });
    }
  };

  const pinnedHandlers = useRef({ openPinned, togglePin, bubbles });
  pinnedHandlers.current = { openPinned, togglePin, bubbles };
  const openPinnedCb = useCallback((key: string) => pinnedHandlers.current.openPinned(key), []);
  const unpinCb = useCallback((key: string) => { const bubble = pinnedHandlers.current.bubbles.find((item) => item.key === key); if (bubble) void pinnedHandlers.current.togglePin(bubble); }, []);

  const q = findQuery.trim();
  const matches = useMemo(() => { const ql = q.toLowerCase(); return q ? bubbles.filter((b) => b.text.toLowerCase().includes(ql)).map((b) => b.key) : []; }, [bubbles, q]);
  useEffect(() => { setFindIdx(matches.length ? matches.length - 1 : 0); }, [q, matches.length]);
  const lastFindScroll = useRef("");
  useEffect(() => {
    const key = matches[findIdx];
    // matches gets a new identity on every streamed token; only scroll when
    // the query/index/target actually changes, never per token.
    const mark = `${q}|${findIdx}|${key || ""}`;
    if (key && lastFindScroll.current !== mark) {
      lastFindScroll.current = mark;
      document.getElementById(`cx-${key}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [findIdx, matches, q]);

  // Long chats mount only the newest window of bubbles; scrolling near the
  // top (or the "older" button) widens it backwards without moving the
  // reader's place. Search renders everything so matches exist in the DOM.
  const [win, setWin] = useState<{ key: string; start: number | null }>({ key: "", start: null });
  const windowStart = q ? 0 : win.key !== scrollKey || win.start === null ? initialWindowStart(bubbles.length) : clampWindowStart(win.start, bubbles.length);
  const windowStartRef = useRef(0);
  windowStartRef.current = windowStart;
  const winRef = useRef(win);
  winRef.current = win;
  const expandPreserve = useRef<{ height: number; top: number; anchorId: string | null; anchorOffset: number } | null>(null);
  const expandingRef = useRef(false);
  const expandWindow = useCallback(() => {
    const el = scroller.current;
    const start = windowStartRef.current;
    // One window per restore cycle: scroll events at the top otherwise
    // fired expand repeatedly before the prepend settled, mounting the
    // whole history at once and overwriting the anchor each time.
    if (!el || start <= 0 || expandingRef.current) return;
    expandingRef.current = true;
    // Anchor on the first rendered bubble, not total height: late-loading
    // images/widgets above it change scrollHeight after the prepend and a
    // height-diff restore then lands in the wrong place.
    const anchor = el.querySelector<HTMLElement>("[id^='cx-']");
    expandPreserve.current = {
      height: el.scrollHeight, top: el.scrollTop,
      anchorId: anchor?.id || null,
      anchorOffset: anchor ? anchor.getBoundingClientRect().top - el.getBoundingClientRect().top : 0,
    };
    setWin({ key: scrollKey, start: expandWindowStart(start) });
  }, [scrollKey]);
  useLayoutEffect(() => {
    expandingRef.current = false;
    const el = scroller.current;
    const keep = expandPreserve.current;
    if (!el || !keep) return;
    expandPreserve.current = null;
    const restore = () => {
      const anchor = keep.anchorId ? document.getElementById(keep.anchorId) : null;
      if (anchor) el.scrollTop += (anchor.getBoundingClientRect().top - el.getBoundingClientRect().top) - keep.anchorOffset;
      else el.scrollTop = keep.top + (el.scrollHeight - keep.height);
      return el.scrollTop;
    };
    let settledTop = restore();
    // Re-absorb late height changes above the anchor (images/widgets that
    // size after mount) — only while the reader hasn't scrolled since.
    const timers = [120, 400].map((ms) => window.setTimeout(() => {
      if (Math.abs(el.scrollTop - settledTop) <= 2 && !pinnedRef.current) settledTop = restore();
    }, ms));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [windowStart, scrollKey]);
  // A new message while reading history must not slide the render window:
  // initialWindowStart grows with the list and would drop the bubbles at
  // the top of the DOM, collapsing scrollHeight under the reader.
  const prevWindow = useRef<{ key: string; len: number; start: number }>({ key: "", len: 0, start: 0 });
  useLayoutEffect(() => {
    const prev = prevWindow.current;
    if (prev.key === scrollKey && bubbles.length > prev.len && !pinnedRef.current && win.start === null && prev.start > 0 && !q) {
      setWin({ key: scrollKey, start: prev.start });
    }
    prevWindow.current = { key: scrollKey, len: bubbles.length, start: windowStart };
  }, [bubbles.length, scrollKey, win.start, windowStart, q]);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onScroll = () => {
      // Freeze the window once the reader leaves the bottom, so a new
      // message cannot push their place out of the DOM.
      if (!pinnedRef.current && winRef.current.start === null && windowStartRef.current > 0) {
        setWin({ key: scrollKey, start: windowStartRef.current });
      }
      if (el.scrollTop < 240) expandWindow();
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [expandWindow, scrollKey]);

  // One loader for the whole reply: it stays mounted across brief idle gaps and only its text/avatar change.
  const rawBusy = s.running || starting;
  const [busy, setBusy] = useState(rawBusy);
  useEffect(() => {
    setBusy(rawBusy);
  }, [rawBusy]);
  const lastActivity = useRef<{ bot: AgentInfo; state: "thinking" | "tool" | "talking" } | null>(null);
  // Who is busy right now and what they are doing (thinking / using a tool / writing).
  const activity = useMemo(() => {
    if (!busy) return [] as { bot: AgentInfo; state: "thinking" | "tool" | "talking" }[];
    if (!s.running && !starting) return [] as { bot: AgentInfo; state: "thinking" | "tool" | "talking" }[];
    const live = s.running && lastAgent && s.turns[s.turns.length - 1] === lastAgent ? lastAgent : undefined;
    const st: "thinking" | "tool" | "talking" = orb === "tool" ? "tool" : orb === "talking" ? "talking" : "thinking";
    if (!group) return [{ bot: agent, state: (live ? st : "thinking") as "thinking" | "tool" | "talking" }];
    const coord = agents.find((a) => a.id === group.coordinatorId) || agent;
    const last = live ? lastSpeakerName(live.text || "") : undefined;
    const speaker = last ? agents.find((a) => group.memberIds.includes(a.id) && a.name === last) : undefined;
    if (!speaker) return [{ bot: coord, state: (live ? st : "thinking") as "thinking" | "tool" | "talking" }];
    return [{ bot: speaker, state: st }];
  }, [busy, s.running, starting, s.turns, lastAgent, orb, group, agents, agent]);
  useEffect(() => { lastActivity.current = activity[0] || null; }, [activity]);

  const pressStart = useRef<{ x: number; y: number } | null>(null);
  const startPress = (b: Bubble, e?: React.PointerEvent) => {
    if (press.current) window.clearTimeout(press.current);
    pressStart.current = e ? { x: e.clientX, y: e.clientY } : null;
    const el = (e?.currentTarget as HTMLElement | undefined)?.closest?.(".cx-bubble-user, .cx-bubble-agent") as HTMLElement | null;
    const rect = el?.getBoundingClientRect();
    press.current = window.setTimeout(() => { if (rect) setSheetAnchor({ top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right }); setSheet(b); navigator.vibrate?.(8); }, 320);
  };
  const cancelPress = () => { if (press.current) { window.clearTimeout(press.current); press.current = null; } };
  pressCancelRef.current = cancelPress;

  const copy = async (text: string, label: string) => {
    try { await navigator.clipboard.writeText(text); setToast({ title: label }); }
    catch {
      // Some phone web views refuse the clipboard API; a hidden field copy still works there.
      const field = document.createElement("textarea");
      field.value = text; field.style.cssText = "position:fixed;opacity:0;inset:0 auto auto 0";
      document.body.appendChild(field); field.select();
      const done = document.execCommand("copy"); field.remove();
      setToast(done ? { title: label } : { title: ar ? "النسخ مش متاح" : "Copy unavailable", tone: "error" });
    }
    setSheet(null);
  };

  const placeholder = group ? (ar ? "اسأل فريقك" : "Ask your team") : ar ? `اسأل ${title}` : `Ask ${title}`;
  const empty = bubbles.length === 0;
  const suggestions = group
    ? (ar ? ["جهزوا خطة الأسبوع مع بعض", "قسموا المهمة دي بينكم", "راجعوا شغلي وقولوا رأيكم", "لخصوا أهم حاجة النهارده"] : ["Plan this week together", "Split this task between you", "Review my work and tell me what you think", "Summarize what matters today"])
    : (ar ? ["نظم يومي ورتب أولوياتي", "لخصلي آخر حاجة اشتغلنا عليها", "ساعدني أكتب رسالة مهمة", "ابحثلي عن موضوع وجيب الخلاصة"] : ["Organize my day and priorities", "Summarize what we worked on last", "Help me write an important message", "Research a topic and give me the gist"]);
  const appendDemoTurn = useCallback((text: string) => {
    const at = new Date().toISOString();
    setDemoExtra((prev) => [...prev, { id: `demo-live-${Date.now()}-${prev.length}`, type: "user", text, images: [], at }]);
    // Demo-only agent reply: full text is stored in the turn at once and
    // StreamReveal paints it progressively while `running` is true, then
    // the same turn settles with the complete text saved.
    const reply = ar
      ? "تمام يا حمزة، فهمت عليك. هنفّذ الخطوة دي دلوقتي بنفس الطريقة، وبعد ما تخلص هبعتلك الخلاصة على طول من غير ما تحتاج تسأل تاني."
      : "Got it — I'll do that step now the same way, and once it's done I'll send you the summary right away, no need to ask again.";
    const replyId = `demo-live-agent-${Date.now()}`;
    window.setTimeout(() => {
      setDemoExtra((prev) => [...prev, { id: replyId, type: "agent", text: reply, steps: [], cards: [], at: new Date().toISOString(), running: true, demoStream: true }]);
      window.setTimeout(() => {
        setDemoExtra((prev) => prev.map((turn) => (turn.id === replyId ? { ...turn, running: false } : turn)));
      }, 800 + reply.length * 7);
    }, 500);
  }, [ar]);
  const sendSuggestion = (text: string) => {
    if (!actionGuard.current.claim("suggestion")) return;
    followLatest();
    if (demo) { appendDemoTurn(text); return; }
    if (!sessionId) void startConversation(text);
    else s.send(text);
  };
  const usagePercent = demo ? null : usage.percent;
  const showUsageNote = shouldWarnUsage(usagePercent) && !usageDismissed;
  const chatError = s.error || lastAgent?.error;
  const decorateAnswer = useCallback((children: ReactNode) => mentionify(children, group, agents), [group, agents]);
  const sendAnswer = useCallback((text: string) => { void s.send(text); }, [s.send]);
  // Stable composer props so memo(Composer) can skip stream-frame renders.
  const liveRef = useRef({ sessionId, demo, group, agents, agent, s, startConversation });
  liveRef.current = { sessionId, demo, group, agents, agent, s, startConversation };
  const composerSend = useCallback((text: string, origin?: RecordingOrigin, images?: string[]) => {
    followLatest(); setSelectable(null);
    const v = liveRef.current;
    if (v.demo) { appendDemoTurn(text); return; }
    if (!v.sessionId) void v.startConversation(text, origin, images);
    else v.s.send(text, images || [], origin);
  }, []);
  const composerCall = useCallback(() => {
    const v = liveRef.current;
    if (v.demo) { notify(ar ? "المكالمات الصوتية مش متاحة في المعاينة" : "Voice calls are not available in this preview"); return; }
    unlockCallAudio(); setMenuOpen(false);
    const coord = v.group ? (v.agents.find((a) => a.id === v.group!.coordinatorId && v.group!.memberIds.includes(a.id)) || v.agents.find((a) => v.group!.memberIds.includes(a.id)) || v.agent) : v.agent;
    calls.start({ kind: "voice", agent: coord, agentIds: v.group ? v.group.memberIds : v.agents.map((a) => a.id), conversationId: v.sessionId, groupId: v.group?.id ?? null });
    try { navigator.vibrate?.(15); } catch {}
  }, []);
  const composerConnect = useCallback(() => { if (demo) { notify(ar ? "المعاينة: القسم ده مش متاح هنا" : "Preview: this section is not available here"); return; } nav("/settings/apps"); }, [nav, demo, ar]);
  const cancelReply = useCallback(() => setReplyTo(null), []);
  const unqueueCb = useCallback((id: string) => liveRef.current.s.unqueue(id), []);
  const jumpLatest = useCallback(() => { pinnedRef.current = true; scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }); }, []);
  const latestAbove = useMemo(
    () => (empty ? false : <LatestButton scroller={scroller} sentinel={bottomSentinel} ar={ar} onJump={jumpLatest} />),
    [empty, ar, jumpLatest],
  );
  const todayStr = new Date().toDateString();

  return (
    <section ref={sectionRef} className="cx-chat" data-has-pins={pinnedBubbles.length > 0 || undefined} aria-label={`${title} conversation`}>
      <div className="cx-head" aria-label={ar ? "إجراءات المحادثة" : "Conversation actions"}>
        <button type="button" className="lg-liquid" aria-label={ar ? "رجوع" : "Back"} style={LG_CIRCLE} onClick={onBack}><ArrowLeft size={22} strokeWidth={2.1} aria-hidden="true" style={{ transform: ar ? "scaleX(-1)" : undefined }} /></button>
        <button type="button" className="lg-liquid" aria-label={ar ? `فتح بروفايل ${title}` : `Open ${title} profile`} onClick={onProfile} onContextMenu={(e) => { e.preventDefault(); setMenuOpen(true); }} style={{ ...LG_FB_BTN, height: 44, minHeight: 44, borderRadius: 999, padding: "4px 14px 4px 4px", gap: 9, display: "inline-flex", alignItems: "center", minWidth: 0 }}>
          {group ? <span className="cx-stack">{group.memberIds.slice(0, 6).flatMap((id) => { const member = agents.find((a) => a.id === id); return member ? [<BotAvatar key={member.id} agent={member} size={22} />] : []; })}{group.memberIds.length > 6 && <span className="cx-stack-more">+{group.memberIds.length - 6}</span>}</span> : <BotAvatar agent={agent} size={34} state="idle" context="chat" />}
          <strong dir="auto" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>{title}</strong>
        </button>
        <div className="cx-head-actions">
          <button type="button" className="lg-liquid" aria-label={ar ? "اربح" : "Earn"} title={ar ? "اربح" : "Earn"} style={LG_CIRCLE} onClick={() => { if (demo) { notify(ar ? "المعاينة: القسم ده مش متاح هنا" : "Preview: this section is not available here"); return; } nav("/settings/referrals"); }}><EarnGiftIcon /></button>
          <Button variant="ghost" size="icon" type="button" className="cx-circle cx-head-menu" aria-label="Menu" title={ar ? "المزيد" : "More"} aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}><MoreHorizontal size={20} /></Button>
        </div>
        {menuOpen && <div className="cx-scrim" data-testid="cx-menu-scrim" onClick={() => setMenuOpen(false)} />}
        {menuOpen && (
          <div className="cx-pop cx-pop-down" role="menu">
            <button type="button" onClick={() => { setMenuOpen(false); onProfile(); }}><UserRound size={19} />{ar ? "عرض البروفايل" : "View Profile"}</button>
            <button type="button" onClick={() => { setMenuOpen(false); setFindOpen(true); }}><Search size={19} />{ar ? "دوّر في الشات" : "Find in Chat"}</button>
            {onDelete && <button type="button" data-danger="true" onClick={() => { setMenuOpen(false); onDelete(); }}><Trash2 size={19} />{ar ? "حذف" : "Delete"}</button>}
          </div>
        )}
      </div>

      <PinnedMessages messages={pinnedMessages} ar={ar} onOpen={openPinnedCb} onUnpin={unpinCb} />

      {!demo && s.connection !== "online" && (
        <div className="cx-connection" role="status">
          <WifiOff size={15} />
          <span>{s.connection === "offline"
            ? (ar ? "مفيش اتصال دلوقتي. رسايلك محفوظة وهنكمل أول ما النت يرجع." : "You are offline. Your messages are kept and we will continue when the connection returns.")
            : (ar ? "الاتصال وقع وبيعيد الاتصال. رسالتك محفوظة." : "Connection dropped — reconnecting. Your message is saved.")}</span>
        </div>
      )}
      {chatError && isUsageExhausted(chatError) && <div className="cx-chat-error" role="alert"><CircleAlert size={18} /><span className="min-w-0 flex-1">{usageMessageText(chatError, ar)}</span><Button className="shrink-0 whitespace-nowrap" variant="secondary" size="sm" onClick={() => nav("/settings/plans")}>{ar ? "اشترك" : "Subscribe"}</Button></div>}
      {chatError && !isUsageExhausted(chatError) && !s.running && !starting && (
        <div className="cx-chat-error" role="alert">
          <CircleAlert size={18} />
          <span className="min-w-0 flex-1">{userErrorText(chatError, ar ? "حصلت مشكلة ومقدرتش أكمل. رسالتك محفوظة." : "Something went wrong. Your message is saved.")}</span>
          {!demo && sessionId && <button type="button" className="cx-retry shrink-0" onClick={() => void s.retryReply()}><RotateCcw size={14} />{ar ? "إعادة المحاولة" : "Retry"}</button>}
        </div>
      )}

      <div
        className="cx-scroll"
        ref={scroller}
      >
        {empty && !s.running && !starting ? (
          <div className="cx-empty">
            {!s.loading && !demo && (
              <div className="cx-suggestions">
                <BotAvatar agent={agent} size={54} state="idle" context="chat" />
                <p dir="auto">{group ? (ar ? `اسأل ${title} أي حاجة، أو ابدأ بواحدة من دول` : `Ask ${title} anything, or start with one of these`) : (ar ? `أهلا، أنا ${title}. ابدأ بأي حاجة أو اختار اقتراح` : `Hi, I am ${title}. Ask anything, or pick a starter`)}</p>
                <div className="cx-suggestion-list">
                  {suggestions.map((text) => <button key={text} type="button" dir="auto" onClick={() => sendSuggestion(text)}>{text}</button>)}
                </div>
              </div>
            )}
            {(s.loading || starting) && (
            <div className="flex w-full flex-col gap-3 p-4" role="status" aria-label={ar ? "جارٍ تحميل المحادثة…" : "Loading conversation…"}>
              <div className="h-10 w-3/4 animate-pulse rounded-2xl bg-muted" />
              <div className="h-10 w-1/2 animate-pulse self-end rounded-2xl bg-muted" />
              <div className="h-16 w-5/6 animate-pulse rounded-2xl bg-muted" />
              <span className="text-center text-sm text-muted-foreground">{ar ? "لحظة" : "One moment"}</span>
            </div>
            )}
          </div>
        ) : (
          <div className="cx-column">
            {s.loading && !bubbles.length && <HubSpinner label={ar ? "بنحمّل الرسائل" : "Loading messages"} />}
            {windowStart > 0 && <button type="button" className="cx-older" onClick={expandWindow}>{ar ? `عرض رسائل أقدم (${windowStart})` : `Show older messages (${windowStart})`}</button>}
            {bubbles.slice(windowStart).map((b, vi) => {
              const i = vi + windowStart;
              const prev = bubbles[i - 1];
              // The ⋯ menu (copy / report) lives only on the newest assistant message.
              const isLastAgent = b.role === "agent" && i === lastAgentIndex;
              const showDay = b.atMs !== undefined && !Number.isNaN(b.atMs) && (prev?.atMs === undefined || Number.isNaN(prev.atMs) || new Date(prev.atMs).toDateString() !== new Date(b.atMs).toDateString() || (b.atMs - prev.atMs) > 3600_000);
              const hit = matches[findIdx] === b.key;
              const handlers = {
                onPointerDown: (e: React.PointerEvent) => startPress(b, e),
                onPointerMove: (e: React.PointerEvent) => { const st = pressStart.current; if (st && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 10) cancelPress(); },
                onPointerUp: cancelPress,
                onPointerCancel: cancelPress,
                onPointerLeave: cancelPress,
                onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); cancelPress(); const el = (e.currentTarget as HTMLElement).closest?.(".cx-bubble-user, .cx-bubble-agent") as HTMLElement | null; const rect = el?.getBoundingClientRect(); if (rect) setSheetAnchor({ top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right }); setSheet(b); },
              };
              const input = lastUserBefore[i];
              const voiceReply = b.role === "agent" && prefersVoiceReply(input?.turn.voiceOrigin, b.text) && !b.turn.running && !b.turn.error && !b.turn.stopped;
              const speaker = b.speaker || agent;
              const settings = speaker.voiceSettings || voicePreferences[speaker.id] || voiceSettings;
              const reaction = reactions[b.key] || botReacts[b.key];
              const time = fmtTime(b.atMs);
              const next = bubbles[i + 1];
              const showAvatar = !next || next.role !== "agent" || (next.speaker || agent).id !== speaker.id;
              const interrupted = isInterruptedReply(b.text);
              const copyLabel = ar ? "اتنسخ" : "Copied";
              const enter = seenBubbleKeys.current !== null && !seenBubbleKeys.current.has(b.key);
              return (
                <div key={b.key} id={`cx-${b.key}`} className="cx-row-wrap" data-enter={enter || undefined}>
                  {showDay && <p className="cx-day">{b.atMs !== undefined && new Date(b.atMs).toDateString() === todayStr ? (ar ? "النهارده " : "Today ") : ""}{time}</p>}
                  {b.role === "user" ? (<>
                    <div className="cx-row cx-row-user" {...swipeReply(b.text)}>
                      <div data-no-translate className="cx-bubble cx-bubble-user" data-reply={b.text.startsWith("> ") || undefined} data-hit={hit} data-select={selectable === b.key} data-deleted={b.deleted || undefined} data-failed={b.delivery === "failed" || undefined} dir="auto" {...handlers}>
                        {b.deleted ? <span className="cx-deleted">{ar ? "الرسالة دي اتحذفت" : "This message was deleted"}</span> : <>
                        {b.partIndex === 0 && Array.isArray(b.turn.images) && b.turn.images.length > 0 && <span className="cx-user-images">{b.turn.images.map((src: string, k: number) => <button key={k} type="button" className="cx-user-image-btn" aria-label={ar ? "عرض الصورة بالحجم الكامل" : "View image full size"} onClick={() => setUserImageLightbox({ url: src, name: ar ? "صورة" : "Image" })}><RevealImage src={src} alt="" borderRadius={12} /></button>)}</span>}
                        {b.turn.voiceOrigin === "recording" && b.turn.recordingId ? <VoiceMessage own text={b.text} recordingId={b.turn.recordingId} agentId={agent.id} agentIds={agentIds} settings={voiceSettings} ar={ar} /> : b.text.startsWith("> ") ? (() => { const [quote, ...rest] = b.text.split("\n\n"); return <><span className="cx-replied-label">{ar ? "رديت على" : "You replied to"}</span><span className="cx-quote">{quote.slice(2)}</span><span className="cx-reply-own"><Highlight text={displayUserText(rest.join("\n\n"), ar)} q={q} /></span></>; })() : <CollapsibleText text={displayUserText(b.text, ar)} ar={ar}><Highlight text={displayUserText(b.text, ar)} q={q} /></CollapsibleText>}
                        {b.edited && <small className="cx-edited">{ar ? "اتعدلت" : "Edited"}</small>}
                        {reaction && <em className="cx-reaction">{reaction}</em>}
                        </>}
                      </div>
                      <span className="cx-time">{time}</span>
                    </div>
                    {b.delivery === "failed" && (
                      <div className="cx-send-failed" role="alert">
                        <span>{ar ? "ما اتبعتش. رسالتك محفوظة هنا." : "Not sent. Your message is kept here."}</span>
                        <button type="button" onClick={() => {
                          if (firstMessage && b.turnId === firstMessage.id && !sessionId) void startConversation(firstMessage.text, { voiceOrigin: firstMessage.voiceOrigin, recordingId: firstMessage.recordingId }, firstMessage.images, firstMessage.id);
                          else s.retrySend(b.turnId);
                        }}><RotateCcw size={13} />{ar ? "إعادة الإرسال" : "Retry"}</button>
                        <button type="button" onClick={() => { if (firstMessage && b.turnId === firstMessage.id) setFirstMessage(null); else s.discardFailed(b.turnId); }}>{ar ? "حذف" : "Discard"}</button>
                      </div>
                    )}
                    {b.delivery === "sending" && <p className="cx-sending" role="status">{ar ? "بيتبعت" : "Sending"}</p>}
                  </>) : !b.text && !(b.lastPart && (b.cards ?? b.turn.cards)?.length) ? null : (
                    <div className="cx-row cx-row-agent" {...swipeReply(b.text)}>
                      <div className="cx-avatar">{showAvatar ? <BotAvatar agent={b.speaker || agent} size={29} state="idle" context="chat" /> : null}</div>
                      {interrupted ? (
                        <div className="cx-interrupted" role="status">
                          <span>{ar ? "الرد اتقطع." : "The reply was interrupted."}</span>
                          {!demo && sessionId && <button type="button" className="cx-retry" onClick={() => void s.retryReply()}>{ar ? "حاول تاني" : "Retry"}</button>}
                        </div>
                      ) : (
                      <ReportTargetScope target={{ messageId: b.messageId, botId: speaker.id, sessionId, excerpt: b.text }}><div className="cx-agent-body">
                        {shouldShowAuthor({ isGroup: Boolean(group), speakerId: speaker.id, prevRole: prev?.role ?? null, prevSpeakerId: prev?.speaker?.id ?? null }) && <span className="cx-author" dir="auto">{b.speaker?.name || title}</span>}
                        {b.turn.morning && b.partIndex === 0 ? (
                          <div className="cx-bubble-wrap">
                            <div data-no-translate className="cx-bubble cx-bubble-agent cx-morning-bubble" data-hit={hit} data-select={selectable === b.key} dir="auto" {...handlers}>
                              <MorningVoiceMessage
                                messageId={b.messageId || b.turnId}
                                spokenText={b.turn.morning.spokenText}
                                voiceReady={b.turn.morning.status === "ready"}
                                language={b.turn.morning.language}
                                agentId={speaker.id} agentIds={agentIds}
                                settings={settings} ar={ar} />
                              <FormattedAnswer text={b.text} decorate={decorateAnswer} onSend={sendAnswer} />
                            </div>
                            {isLastAgent && <ReplyMoreMenu text={b.text} onCopy={() => void copy(b.text, copyLabel)} />}
                          </div>
                        ) : voiceReply && input ? (
                          <div className="cx-bubble-wrap">
                            <VoiceMessage text={b.text} recordingId={`${input.turn.recordingId || input.turnId}:${b.partIndex}`} agentId={speaker.id} agentIds={agentIds} settings={settings} ar={ar} />
                            {isLastAgent && <ReplyMoreMenu text={b.text} onCopy={() => void copy(b.text, copyLabel)} />}
                          </div>
                        ) : b.text && (
                          <div className="cx-bubble-wrap">
                            <div data-no-translate className="cx-bubble cx-bubble-agent" data-hit={hit} data-select={selectable === b.key} dir="auto" {...handlers}>
                              {q ? <p><Highlight text={b.text} q={q} /></p> : (
                                <StreamReveal text={b.text} active={Boolean(b.turn.running && isLastAgent)} fromStart={Boolean(b.turn.demoStream)} reduced={reducedMotion} decorate={decorateAnswer} onSend={sendAnswer} />
                              )}
                              {b.turn.running && isLastAgent && <span className="cx-stream-caret" aria-hidden />}
                              {reaction && <em className="cx-reaction">{reaction}</em>}
                              {b.foldedAcks ? <small className="cx-edited">{ar ? `و${b.foldedAcks} رسالة مكررة مطوية` : `${b.foldedAcks} duplicate messages folded`}</small> : null}
                            </div>
                            {isLastAgent && <ReplyMoreMenu text={b.text} onCopy={() => void copy(b.text, copyLabel)} />}
                          </div>
                        )}
                        {b.lastPart && (b.cards ?? b.turn.cards)?.map((card: any) => {
                          if (card.kind === "agent-proposal") return <AgentProposalCard key={card.id} proposal={card.proposal} />;
                          if (card.kind === "media") return <ReportableCard menu={isLastAgent} key={card.id} contentType={card.media?.kind === "video" ? "video" : "image"} excerpt={b.text}><Suspense fallback={null}><MediaCard media={card.media} lang={lang} onAction={sendAnswer} /></Suspense></ReportableCard>;
                          if (card.kind === "file") return <ReportableCard menu={isLastAgent} key={card.id} contentType={card.mime === "text/html" || card.mime === "image/svg+xml" || /\.(html?|svg)$/i.test(card.name || "") ? "page" : "file"} excerpt={card.name}><FilePreview id={card.id} name={card.name} content={card.content} url={card.url} mime={card.mime} /></ReportableCard>;
                          if (card.kind === "video") return <Suspense key={card.id} fallback={null}><VideoProposalCard proposal={card.proposal} models={models} tier={tier} lang={lang} onUpgrade={() => nav("/settings/plans")} /></Suspense>;
                          if (card.kind === "question") return <ChoiceCard key={card.id} question={card.question} options={card.options} allowFreeText={card.allowFreeText} answered={card.answered} ar={ar} onAnswer={(v) => s.send(v)} />;
                          if (card.kind === "widget") {
                            const d = (card.data || {}) as Record<string, any>;
                            if (card.name === "interactive_card") { const cd = sanitizeInteractiveCard(d); return cd ? <Suspense key={card.id} fallback={null}><InteractiveCard data={cd} ar={ar} onAction={(actionId, item, data) => { void s.sendInternal(cardActionMessage(data, actionId, item, ar)); }} /></Suspense> : null; }
                            if (card.name === "connect_app") return <ConnectAppsCard key={card.id} apps={readConnectApps(d)} title={d.title || d.question} ar={ar} onAuthorize={(app) => void connectInline(app)} />;
                            if (card.name === "wallet_balance") return <WalletBalanceCard key={card.id} data={d} ar={ar} />;
                            if (card.name === "social_results") return <SocialResultsCard key={card.id} data={d} ar={ar} />;
                            if (card.name === "computer") return <ComputerCard key={card.id} data={d} ar={ar} />;
                            if (card.name === "screenshot") return d.screenshot?.id ? <FilePreview key={card.id} id={d.screenshot.id} name={d.screenshot.name || "screenshot.jpg"} mime={d.screenshot.mime || "image/jpeg"} /> : <p key={card.id} className="cx-sending" role="status">{ar ? "معرفناش ناخد سكرين شوت للخطوة دي" : "Screenshot unavailable for this step"}</p>;
                            if (card.name === "secure_login") return <SecureLoginCard key={card.id} data={d} ar={ar} superseded={i < bubbles.length - 1} onDone={(msg) => { void s.sendInternal(msg); }} />;
                            if (card.name === "browser_handoff") return <BrowserHandoffCard key={card.id} id={card.id} data={d} onDone={(msg) => { void s.sendInternal(msg); }} />;
                            if (card.name === "wallet_approval") return <WalletApprovalCard key={card.id} data={d} />;
                            if (card.name === "integration_approval" || card.name === "action_approval") return <IntegrationApprovalCard key={card.id} data={d} ar={ar} onDone={() => window.dispatchEvent(new Event("ceyo-action-completed"))} onApproved={(msg) => { void s.sendInternal(msg); }} />;
                            if (card.name === "secret" || card.name === "api_key") return <SecretCard key={card.id} name={String(d.name || d.title || "API key")} ar={ar} onOpen={() => nav("/settings/vault")} />;
                            if (card.name === "question" || card.name === "option_picker") {
                              const opts = (Array.isArray(d.options) ? d.options : Array.isArray(d.choices) ? d.choices : []).map((o: any) => typeof o === "string" ? o : String(o?.label ?? o?.name ?? o?.title ?? "")).filter(Boolean);
                              return <ChoiceCard key={card.id} question={d.question || d.title} options={opts} allowFreeText={d.allow_free_text !== false} ar={ar} onAnswer={(v) => s.send(v)} />;
                            }
                          }
                          if (card.kind === "task") return <Suspense key={card.id} fallback={null}><TaskCard title={card.title} dueAt={card.dueAt} status={card.status} lang={lang} onOpen={() => card.taskKind === "routine" ? onProfile() : nav("/agents")} /></Suspense>;
                          return null;
                        })}
                        {!b.text && !(b.cards ?? b.turn.cards)?.some((c: any) => c.kind === "media" || c.kind === "file") && isLastAgent && <ReplyMoreMenu />}
                      </div></ReportTargetScope>
                      )}
                      <span className="cx-time">{time}</span>
                    </div>
                  )}
                </div>
              );
            })}
            {!demo && s.requests.map((r) => (
              r.kind === "connect_app"
                ? <ConnectAppsCard key={r.id} title={r.question} apps={readConnectApps({ apps: r.options?.length ? r.options.map((o) => ({ id: o.id, name: o.label, description: o.description })) : [r.subject || r.question] })} ar={ar} onAuthorize={(app) => void connectInline(app)} />
                : <ChoiceCard key={r.id} question={r.question} options={r.options?.length ? r.options.map((o) => o.label) : r.kind === "approval" ? [ar ? "موافق" : "Approve", ar ? "لأ" : "Don't"] : []} allowFreeText={r.allow_free_text || r.kind === "question"} ar={ar} onAnswer={(v) => { s.setRequests((rs) => rs.filter((x) => x.id !== r.id)); s.send(v); }} />
            ))}
            {bgJob && !activity.length && <div className="cx-working" key="bg"><BotAvatar agent={agent} size={30} state="tool" context="chat" /><span dir="auto" className="cx-working-text"><span className="cx-shimmer">{ar ? "لسه شغال عليها" : "Still working"}</span></span></div>}
            {activity.slice(0, 1).map(({ bot, state }) => {
              const lastUserText = [...s.turns].reverse().find((t) => t.type === "user")?.text || "";
              const others = group ? Math.max(0, group.memberIds.filter((id) => id !== bot.id).length) : 0;
              return (
                <div className="cx-working" key="working">
                  <BotAvatar agent={bot} size={30} state={state} context="chat" />
                  <WorkingStatus
                    steps={lastAgent?.steps || []}
                    state={state}
                    ar={/[\u0600-\u06FF]/.test(lastUserText) || (!lastUserText && ar)}
                    groupName={group ? bot.name : undefined}
                    others={others}
                  />
                </div>
              );
            })}
            <div ref={bottomSentinel} className="cx-bottom-sentinel" aria-hidden />
          </div>
        )}
      </div>

      {showUsageNote && (
        <div className="cx-usage-note" role="status">
          <span>{ar ? `استخدمت ${usagePercent}% من حد النهارده. الحد بيتجدد بكرة.` : `You have used ${usagePercent}% of today's limit. It renews tomorrow.`}</span>
          <button type="button" aria-label={ar ? "إخفاء" : "Dismiss"} onClick={() => setUsageDismissed(true)}><X size={14} /></button>
        </div>
      )}
      {findOpen ? (
        <div className="cx-find">
          <label className="cx-find-input"><Search size={18} /><input autoFocus value={findQuery} onChange={(e) => setFindQuery(e.target.value)} placeholder={ar ? "دوّر في الشات" : "Find in chat"} />{q && <small>{matches.length ? findIdx + 1 : 0}/{matches.length}</small>}</label>
          <button type="button" className="cx-circle cx-glass cx-lg" aria-label="Previous" disabled={!matches.length} onClick={() => setFindIdx((i) => Math.max(0, i - 1))}><ChevronUp size={20} /></button>
          <button type="button" className="cx-circle cx-glass cx-lg" aria-label="Next" disabled={!matches.length} onClick={() => setFindIdx((i) => Math.min(matches.length - 1, i + 1))}><ChevronDown size={20} /></button>
          <button type="button" className="cx-done cx-glass" onClick={() => { setFindOpen(false); setFindQuery(""); }}>{ar ? "تم" : "Done"}</button>
        </div>
      ) : (
        <Composer
          lang={lang}
          placeholder={placeholder}
          queue={s.queue}
          replyTo={replyTo}
          onCancelReply={cancelReply}
          onSend={composerSend}
          onUnqueue={unqueueCb}
          onConnect={composerConnect}
          above={latestAbove}
          onCall={composerCall}
          members={composerMembers}
          draftKey={scrollKey}
        />
      )}

      {sheet && (
        <>
          <div className="cx-sheet-scrim" onPointerDown={() => setSheet(null)} />
          <div ref={sheetRef} className="cx-sheet cx-press-menu" data-role={sheet.role} role="dialog" aria-label="Message options" style={sheetAnchor ? (() => {
              // Anchored to the message like Instagram DM: measured real
              // height (sheetPos) so the whole menu is always visible,
              // fully above the message when it fits, else below, always
              // clamped inside the viewport. First paint uses a safe
              // full-height estimate, then the measured position applies.
              const w = Math.min(336, window.innerWidth - 24);
              const h = sheet.role === "user" ? 520 : 470;
              const left = sheetPos?.left ?? (sheet.role === "user"
                ? Math.max(12, Math.min(sheetAnchor.right - w, window.innerWidth - w - 12))
                : Math.max(12, Math.min(sheetAnchor.left, window.innerWidth - w - 12)));
              const above = sheetAnchor.top - h - 8;
              const top = sheetPos?.top ?? (above >= 12 ? above
                : Math.max(12, Math.min(sheetAnchor.bottom + 8, window.innerHeight - h - 12)));
              return { position: "fixed" as const, width: w, left, top, bottom: "auto" as const, right: "auto" as const, height: "auto" as const, maxHeight: "calc(100dvh - 24px)", ["--cx-sheet-left" as string]: `${left}px`, ["--cx-sheet-top" as string]: `${top}px` };
            })() : undefined}>
            <span className="cx-grip" />
            <div className="cx-sheet-reactions" role="group" aria-label="Reactions">
              {["👍", "❤️", "😂", "😮", "😢", "🙏", "💗"].map((e) => (
                <button key={e} type="button" aria-label={`React ${e}`} onClick={() => { setReactions((r) => ({ ...r, [sheet.key]: e })); setSheet(null); }}>{e}</button>
              ))}
              <button type="button" className="cx-reaction-more" aria-label="More reactions" aria-expanded={emojiPicker} onClick={() => setEmojiPicker(true)}>+</button>
            </div>
            <div className="cx-sheet-group">
              {sheet.messageId && !demo && <button type="button" className="cx-sheet-extra" onClick={() => void togglePin(sheet)}>{sheet.pinned ? <PinOff size={20} /> : <Pin size={20} />}{sheet.pinned ? (ar ? "إلغاء التثبيت" : "Unpin") : (ar ? "تثبيت" : "Pin")}</button>}
              <button type="button" onClick={() => { setReplyTo(sheet.text); setSheet(null); }}><Reply size={20} />{ar ? "رد" : "Reply"}</button>
              <button type="button" onClick={() => void copy(sheet.text, ar ? "اتنسخت" : "Copied")}><Copy size={20} />{ar ? "نسخ" : "Copy"}</button>
            {canMutateOwnMessage({ role: sheet.role, deleted: sheet.deleted, failed: sheet.delivery === "failed", messageId: sheet.messageId }) && !demo && (
              <>
                <button type="button" onClick={() => { setEditing(sheet); setEditText(sheet.text); setSheet(null); }}><Pencil size={20} />{ar ? "تعديل" : "Edit"}</button>
                <button type="button" data-danger="true" onClick={async () => {
                  const target = sheet;
                  setSheet(null);
                  if (!target.messageId || !actionGuard.current.claim(`delete:${target.messageId}`)) return;
                  if (!(await askConfirm({ title: ar ? "تحذف الرسالة دي؟" : "Delete this message?", body: ar ? "هتتشال من الشات ومش هتتحسب في كلام البوت بعد كده." : "It will be removed from the chat and no longer count in later replies.", confirm: ar ? "حذف" : "Delete", danger: true }))) return;
                  try { await s.deleteMessage(target.messageId); } catch { setToast({ title: ar ? "الحذف ما كملش" : "Could not delete", tone: "error" }); }
                }}><Trash2 size={20} />{ar ? "حذف" : "Delete"}</button>
              </>
            )}
            </div>
            <div className="cx-sheet-group cx-sheet-extra" hidden={sheet.role === "user"}>
              <button type="button" onClick={() => { const target = { messageId: sheet.messageId, botId: (sheet.speaker || agent).id, sessionId, excerpt: sheet.text }; setSheet(null); reportContent?.(target); }}><Flag size={20} />{ar ? "إبلاغ" : "Report"}</button>
            </div>
          </div>
          {emojiPicker && (
            <>
              <div className="cx-emoji-scrim" onPointerDown={() => setEmojiPicker(false)} />
              <div className="cx-emoji-picker" role="dialog" aria-label={ar ? "كل الإيموجي" : "All emojis"}>
                <span className="cx-emoji-grip" />
                <div className="cx-emoji-scroll">
                  {EMOJI_CATEGORIES.map((cat) => (
                    <div key={cat.label} className="cx-emoji-cat">
                      <div className="cx-emoji-cat-label">{ar ? cat.labelAr : cat.label}</div>
                      <div className="cx-emoji-grid">
                        {cat.emojis.map((e, i) => (
                          <button key={`${e}-${i}`} type="button" aria-label={`React ${e}`} onClick={() => { setReactions((r) => ({ ...r, [sheet.key]: e })); setEmojiPicker(false); setSheet(null); }}>{e}</button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </>
      )}

      {editing && (
        <>
          <div className="cx-sheet-scrim" onPointerDown={() => !savingEdit && setEditing(null)} />
          <section className="cx-edit-dialog" role="dialog" aria-modal="true" aria-label={ar ? "تعديل الرسالة" : "Edit message"}>
            <header><h2>{ar ? "تعديل الرسالة" : "Edit message"}</h2><Button variant="ghost" size="icon" aria-label={ar ? "إلغاء" : "Cancel"} disabled={savingEdit} onClick={() => setEditing(null)}><X /></Button></header>
            <textarea aria-label={ar ? "نص الرسالة" : "Edited message"} autoFocus rows={4} dir="auto" value={editText} maxLength={8000} onChange={(e) => setEditText(e.target.value)} />
            <p className="cx-edit-note">{ar ? "النص الجديد هو اللي هيتحسب في رد البوت بعد كده." : "Later replies will use the new text."}</p>
            <Button disabled={savingEdit || !editText.trim()} onClick={async () => {
              if (!editing.messageId || savingEdit) return;
              setSavingEdit(true);
              try { await s.editMessage(editing.messageId, editText.trim()); setEditing(null); }
              catch { setToast({ title: ar ? "التعديل ما كملش" : "Could not edit", tone: "error" }); }
              finally { setSavingEdit(false); }
            }}>{savingEdit ? (ar ? "بيحفظ" : "Saving") : (ar ? "حفظ" : "Save changes")}</Button>
          </section>
        </>
      )}

      {userImageLightbox && (
        <MediaLightbox
          open
          onClose={() => setUserImageLightbox(null)}
          name={userImageLightbox.name}
          url={userImageLightbox.url}
          mime="image/"
        />
      )}
    </section>
  );
}

/** "Scroll to latest": its own state, driven by the scroller's real distance
 *  from the bottom, so scrolling never re-renders the chat. It shows only
 *  when the reader has scrolled up away from the latest message — at the
 *  bottom (or in a chat too short to scroll) it stays hidden. The old
 *  IntersectionObserver-on-sentinel version could stick on "away" and leave
 *  the button visible at the bottom. */
function LatestButton({ scroller, sentinel, ar, onJump }: { scroller: React.RefObject<HTMLDivElement | null>; sentinel: React.RefObject<HTMLDivElement | null>; ar: boolean; onJump: () => void }) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    let raf = 0;
    const check = () => {
      raf = 0;
      setAway(!isNearBottom(root.scrollHeight, root.scrollTop, root.clientHeight, 140));
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(check); };
    check();
    root.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    // New/streamed messages grow the column: re-check so the button appears
    // if the reader is scrolled up, and stays hidden while following latest.
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(schedule);
      ro.observe(root);
      if (sentinel.current?.parentElement) ro.observe(sentinel.current.parentElement);
    }
    return () => {
      if (raf) cancelAnimationFrame(raf);
      root.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      ro?.disconnect();
    };
  }, [scroller, sentinel]);
  if (!away) return null;
  return <button type="button" className="cx-circle cx-glass cx-latest" aria-label={ar ? "انزل لآخر رسالة" : "Scroll to latest"} onClick={() => { setAway(false); onJump(); }}><ChevronDown size={20} /></button>;
}

function WorkingStatus({ steps, state, ar, groupName, others }: {
  steps: { kind: string; label: string; status: string }[];
  state: "thinking" | "tool" | "talking";
  ar: boolean;
  groupName?: string;
  others: number;
}) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => { if (!document.hidden) setTick((value) => value + 1); }, 1800);
    return () => window.clearInterval(timer);
  }, []);
  const label = clampStatus(workingLabel(steps, state, tick, ar));
  return (
    <span dir="auto" className="cx-working-text">
      <span key={label} className="cx-shimmer cx-label-swap">{label}</span>
    </span>
  );
}

/** Last [[speaker: Name]] with non-empty text after it — the activity line
 *  needs only this, not a full groupTranscript split of the streamed text. */
function lastSpeakerName(text: string): string | undefined {
  let end = text.length;
  for (;;) {
    const open = text.lastIndexOf("[[speaker:", end - 1);
    if (open < 0) return undefined;
    const close = text.indexOf("]]", open);
    if (close < 0 || close - open > 100) { end = open; continue; }
    const name = text.slice(open + 10, close).trim();
    if (!name || name.includes("\n")) { end = open; continue; }
    if (text.slice(close + 2, end).trim()) return name;
    end = open;
  }
}

function mentionify(children: ReactNode, group: AgentGroup | undefined, agents: AgentInfo[]): ReactNode {
  if (!group) return children;
  const names = group.memberIds.map((id) => agents.find((a) => a.id === id)?.name).filter(Boolean) as string[];
  if (!names.length) return children;
  const re = new RegExp(`(@?(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}))`, "g");
  const walk = (node: ReactNode): ReactNode => {
    if (typeof node === "string") return node.split(re).map((p, i) => (names.includes(p.replace(/^@/, "")) ? <span key={i} className="cx-mention">{p}</span> : p));
    if (Array.isArray(node)) return node.map((n, i) => <span key={i} style={{ display: "contents" }}>{walk(n)}</span>);
    return node;
  };
  return walk(children);
}

/** Shrinks a picked photo to a small JPEG data URL so it can travel with the message. */
function imageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      const context = c.getContext("2d");
      if (!context) { URL.revokeObjectURL(url); reject(new Error(`${file.name}: image unavailable`)); return; }
      context.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(file.type === "image/png" ? c.toDataURL("image/png") : c.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`${file.name}: could not read this image`)); };
    img.src = url;
  });
}

function ThumbImage({ file }: { file: File }) {
  const [src, setSrc] = useState("");
  useEffect(() => { const u = URL.createObjectURL(file); setSrc(u); return () => URL.revokeObjectURL(u); }, [file]);
  return src ? <img src={src} alt={file.name} /> : null;
}

/** Very long user messages collapse to one line with a "Show more" link. */
export function CollapsibleText({ text, ar, children }: { text: string; ar: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  if (text.length < 400 || open) return <>{children}</>;
  return <span className="cx-collapsed"><span className="cx-collapsed-line" dir="auto">{text.replace(/\s+/g, " ").slice(0, 160)}</span><button type="button" className="cx-more" onClick={(e) => { e.stopPropagation(); setOpen(true); }}>{ar ? "عرض المزيد" : "Show more"}</button></span>;
}

const STEP_WORDS: Record<string, [string, string]> = {
  search: ["Searching the web", "بدوّر على النت"],
  read: ["Reading the page", "بقرا الصفحة"],
  browse: ["Opening the website", "بفتح الموقع"],
  image: ["Making the image", "بعمل الصورة"],
  video: ["Making the video", "بعمل الفيديو"],
  helper: ["Asking a teammate", "بسأل زميل"],
  command: ["Running it now", "بشغّلها على الكمبيوتر"],
  python: ["Running it now", "بشغّلها على الكمبيوتر"],
  code: ["Writing code", "بكتب الكود"],
  edit: ["Editing the file", "بعدّل الملف"],
  file: ["Preparing your file", "بجهّز الملف"],
  memory: ["Checking my memory", "بفتكر اللي أعرفه"],
  email: ["Working on email", "شغال على الإيميل"],
  calendar: ["Checking your calendar", "بشوف الكالندر"],
  map: ["Looking at the map", "بشوف الخريطة"],
  data: ["Crunching the numbers", "بحسب الأرقام"],
  task: ["Organizing your request", "برتب طلبك"],
  plan: ["Organizing the project", "برتب المشروع"],
  ask: ["Preparing a question", "بجهّز سؤال"],
};

/** Turns a step's concrete label ("Searched for “x”", "فتح amazon.com") into what is happening right now. */
export function liveStepText(label: string, ar: boolean): string {
  const l = (label || "").trim();
  if (!l) return "";
  const rules: [RegExp, string][] = ar
    ? [[/^بحث عن/, "بدوّر على"], [/^بحث في الويب/, "بدوّر على النت"], [/^فتح /, "بفتح "], [/^قرأ /, "بقرا "], [/^ضغط على/, "بضغط على"], [/^كتب «/, "بكتب «"], [/^عدّل /, "بعدّل "], [/^شغّل مساعد/, "بشغّل مساعد"], [/^ضاف مهمة/, "بضيف مهمة"], [/^بص على/, "ببص على"], [/^نزل في/, "بنزل في"]]
    : [[/^Searched for/, "Searching for"], [/^Searched the web/, "Searching the web"], [/^Opened /, "Opening "], [/^Read /, "Reading "], [/^Clicked/, "Clicking"], [/^Typed/, "Typing"], [/^Edited /, "Editing "], [/^Started a helper/, "Starting a helper"], [/^Added a task/, "Adding a task"], [/^Looked at/, "Looking at"], [/^Scrolled/, "Scrolling"]];
  for (const [re, to] of rules) if (re.test(l)) return l.replace(re, to);
  return "";
}

/** Owner rule: status is at most 3 words, never an ellipsis. */
export function clampStatus(text: string): string {
  return text.replace(/[.…]+$/u, "").trim().split(/\s+/).slice(0, 3).join(" ");
}

/** Status line under the avatar: follows what the bot is really doing, in the user's language. */
function workingLabel(steps: { kind: string; label: string; status: string }[], state: string, tick: number, ar: boolean) {
  const active = [...steps].reverse().find((st) => st.status === "active" && st.kind !== "thought");
  if (active) {
    const exact = liveStepText(active.label, ar);
    if (exact) return clampStatus(exact);
    // Real current tool label only — never a canned status.
    return clampStatus(active.label);
  }
  if (state === "talking") return ar ? "بكتب الرد" : "Writing reply";
  return "";
}
