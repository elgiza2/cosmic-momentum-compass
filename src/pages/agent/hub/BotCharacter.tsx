/** Original premium plush bot mascots v3 (Nova / Boba / Sprout), pure
 *  SVG + CSS. Big head, tiny body, glossy eyes, soft gradients — the
 *  clean silhouette of top AI-app mascots, no assets, no copies.
 *  Transform/opacity animations only (no lag). */
import { memo, useId } from "react";
import "@/styles/bot-characters.css";

type P = { g: string };

function Eyes({ y }: { y: number }) {
  return (
    <g className="bc-eyes">
      <ellipse className="bc-pupil" cx="46" cy={y} rx="5.2" ry="7.4" />
      <ellipse className="bc-pupil" cx="74" cy={y} rx="5.2" ry="7.4" />
      <circle className="bc-spark" cx="44.2" cy={y - 2.8} r="2" />
      <circle className="bc-spark" cx="72.2" cy={y - 2.8} r="2" />
      <circle className="bc-spark bc-spark-soft" cx="47.8" cy={y + 2.6} r="1" />
      <circle className="bc-spark bc-spark-soft" cx="75.8" cy={y + 2.6} r="1" />
    </g>
  );
}

function Cheeks({ y }: { y: number }) {
  return (
    <>
      <ellipse className="bc-cheek" cx="34" cy={y} rx="6.5" ry="3.8" />
      <ellipse className="bc-cheek" cx="86" cy={y} rx="6.5" ry="3.8" />
    </>
  );
}

function Mouth({ y }: { y: number }) {
  return (
    <path
      className="bc-mouth"
      d={`M55 ${y} Q60 ${y + 4.5} 65 ${y}`}
      fill="none"
      strokeWidth="2.6"
      strokeLinecap="round"
    />
  );
}

/** Tiny body + feet + stub arms shared by Nova and Boba. */
function TinyBody({ g }: P) {
  return (
    <>
      <ellipse className="bc-foot" cx="45" cy="106" rx="9" ry="5" />
      <ellipse className="bc-foot" cx="75" cy="106" rx="9" ry="5" />
      <path d="M42 84 Q60 76 78 84 Q82 102 60 104 Q38 102 42 84Z" fill={`url(#${g}-body)`} />
      <ellipse className="bc-belly" cx="60" cy="95" rx="11" ry="8" />
      <path className="bc-arm" d="M41 87 Q27 91 29 100 Q37 103 42 95Z" />
      <g className="bc-wave">
        <path className="bc-arm" d="M79 87 Q95 82 94 69 Q86 67 80 78Z" />
      </g>
    </>
  );
}

function Nova({ g }: P) {
  return (
    <g className="bc-bob">
      <ellipse className="bc-shadow" cx="60" cy="112" rx="30" ry="6" fill={`url(#${g}-shadow)`} />
      <path className="bc-antenna" d="M60 17 Q60 7 70 6" fill="none" strokeWidth="4" strokeLinecap="round" />
      <g className="bc-orb">
        <circle className="bc-orb-ball" cx="73" cy="7" r="6" />
        <circle className="bc-spark" cx="71" cy="5" r="2" />
      </g>
      <TinyBody g={g} />
      <circle cx="60" cy="52" r="37" fill={`url(#${g}-body)`} />
      <ellipse className="bc-shine" cx="43" cy="33" rx="15" ry="9" transform="rotate(-22 43 33)" />
      <path className="bc-face" d="M60 30 Q86 30 86 56 Q86 80 60 81 Q34 80 34 56 Q34 30 60 30Z" />
      <Eyes y={56} />
      <Cheeks y={68} />
      <Mouth y={67} />
    </g>
  );
}

function Boba({ g }: P) {
  return (
    <g className="bc-bob">
      <ellipse className="bc-shadow" cx="60" cy="112" rx="30" ry="6" fill={`url(#${g}-shadow)`} />
      <g className="bc-ear bc-ear-l">
        <circle cx="33" cy="26" r="13" fill={`url(#${g}-body)`} />
        <circle className="bc-inner-ear" cx="33" cy="27" r="6" />
      </g>
      <g className="bc-ear bc-ear-r">
        <circle cx="87" cy="26" r="13" fill={`url(#${g}-body)`} />
        <circle className="bc-inner-ear" cx="87" cy="27" r="6" />
      </g>
      <TinyBody g={g} />
      <circle cx="60" cy="52" r="37" fill={`url(#${g}-body)`} />
      <ellipse className="bc-shine" cx="43" cy="33" rx="15" ry="9" transform="rotate(-22 43 33)" />
      <Eyes y={52} />
      <Cheeks y={65} />
      <ellipse className="bc-face" cx="60" cy="66" rx="13" ry="9.5" />
      <ellipse className="bc-nose" cx="60" cy="62.5" rx="4.6" ry="3.4" />
      <path
        className="bc-mouth bc-mouth-bear"
        d="M60 66 Q60 70 55 70 M60 66 Q60 70 65 70"
        fill="none"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
    </g>
  );
}

function Sprout({ g }: P) {
  return (
    <g className="bc-bob">
      <ellipse className="bc-shadow" cx="60" cy="112" rx="30" ry="6" fill={`url(#${g}-shadow)`} />
      <g className="bc-leaf bc-leaf-l">
        <path className="bc-leaf-dark" d="M60 19 Q57 6 45 3 Q41 16 53 21Z" />
      </g>
      <g className="bc-leaf bc-leaf-r">
        <path className="bc-leaf-light" d="M61 19 Q65 5 77 4 Q80 17 67 21Z" />
      </g>
      <ellipse className="bc-foot" cx="45" cy="106" rx="9" ry="5" />
      <ellipse className="bc-foot" cx="75" cy="106" rx="9" ry="5" />
      <path className="bc-arm" d="M34 84 Q20 88 22 97 Q30 100 35 92Z" />
      <g className="bc-wave">
        <path className="bc-arm" d="M86 84 Q102 79 101 66 Q93 64 87 75Z" />
      </g>
      <path d="M60 16 Q95 16 95 58 Q95 102 60 104 Q25 102 25 58 Q25 16 60 16Z" fill={`url(#${g}-body)`} />
      <ellipse className="bc-shine" cx="43" cy="34" rx="14" ry="9" transform="rotate(-22 43 34)" />
      <ellipse className="bc-belly" cx="60" cy="90" rx="16" ry="11" />
      <Eyes y={56} />
      <Cheeks y={68} />
      <Mouth y={67} />
    </g>
  );
}

export const BotCharacter = memo(function BotCharacter({
  shape,
  hex,
  size = 46,
  state = "idle",
}: {
  shape: string;
  hex: string;
  size?: number;
  state?: string;
}) {
  const g = `${shape}${hex}`.replace(/[^a-zA-Z0-9]/g, "") + useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg
      className="bc-character"
      data-character={shape}
      data-state={state}
      width={size}
      height={size}
      viewBox="0 0 120 120"
      style={{ ["--bc" as any]: hex }}
      role="img"
      aria-label={shape}
    >
      <defs>
        <radialGradient id={`${g}-body`} cx="36%" cy="26%" r="90%">
          <stop offset="0%" className="bc-stop-light" />
          <stop offset="55%" className="bc-stop-main" />
          <stop offset="100%" className="bc-stop-deep" />
        </radialGradient>
        <radialGradient id={`${g}-shadow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#000" stopOpacity=".38" />
          <stop offset="100%" stopColor="#000" stopOpacity="0" />
        </radialGradient>
      </defs>
      {shape === "boba" ? <Boba g={g} /> : shape === "sprout" ? <Sprout g={g} /> : <Nova g={g} />}
    </svg>
  );
});
