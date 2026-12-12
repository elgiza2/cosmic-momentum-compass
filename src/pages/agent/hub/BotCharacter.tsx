/** Original premium animated bot characters (owl / panda / astronaut),
 *  pure SVG + CSS. Soft 3D-like gradients, plush feel, no assets,
 *  transform/opacity animations only (no lag). */
import { memo, useId } from "react";
import "@/styles/bot-characters.css";

type P = { g: string };

function Owl({ g }: P) {
  return (
    <g className="bc-bob">
      <ellipse className="bc-shadow" cx="60" cy="112" rx="26" ry="5" />
      {/* ear tufts */}
      <path className="bc-tuft bc-tuft-l" d="M34 30 Q26 12 40 8 Q44 20 46 26 Z" fill={`url(#${g}-body)`} />
      <path className="bc-tuft bc-tuft-r" d="M86 30 Q94 12 80 8 Q76 20 74 26 Z" fill={`url(#${g}-body)`} />
      {/* wings */}
      <path className="bc-wing bc-wing-l" d="M28 58 Q8 66 14 88 Q26 92 32 80 Q30 68 28 58Z" fill={`url(#${g}-dark)`} />
      <g className="bc-wing-wave">
        <path className="bc-wing bc-wing-r" d="M92 58 Q112 50 108 30 Q96 28 90 42 Q90 52 92 58Z" fill={`url(#${g}-dark)`} />
      </g>
      {/* plush body */}
      <path d="M60 14 Q94 14 96 56 Q97 96 60 104 Q23 96 24 56 Q26 14 60 14Z" fill={`url(#${g}-body)`} />
      <ellipse className="bc-shine" cx="42" cy="34" rx="16" ry="10" transform="rotate(-24 42 34)" />
      {/* belly with scallop feathers */}
      <path className="bc-cream" d="M60 62 Q82 62 81 82 Q80 100 60 101 Q40 100 39 82 Q38 62 60 62Z" />
      <path className="bc-scallop" d="M46 74 q5 5 10 0 q5 5 10 0 q5 5 8 1 M48 86 q5 5 10 0 q5 5 10 0" fill="none" strokeWidth="2.4" strokeLinecap="round" />
      {/* face disc */}
      <path className="bc-cream" d="M60 26 Q84 26 84 48 Q84 66 60 68 Q36 66 36 48 Q36 26 60 26Z" opacity=".92" />
      <g className="bc-eyes">
        <circle className="bc-eyewhite" cx="48" cy="46" r="9.5" />
        <circle className="bc-eyewhite" cx="72" cy="46" r="9.5" />
        <circle className="bc-iris" cx="48" cy="47" r="5.6" />
        <circle className="bc-iris" cx="72" cy="47" r="5.6" />
        <circle className="bc-pupil" cx="48" cy="47" r="2.9" />
        <circle className="bc-pupil" cx="72" cy="47" r="2.9" />
        <circle className="bc-spark" cx="46" cy="44.6" r="1.7" />
        <circle className="bc-spark" cx="70" cy="44.6" r="1.7" />
      </g>
      <path className="bc-beak" d="M54 56 Q60 53 66 56 Q63 63 60 64 Q57 63 54 56Z" />
      {/* feet */}
      <path className="bc-beak" d="M44 104 q-3 6 3 6 q6 0 5-6 M68 104 q-1 6 5 6 q6 0 3-6" fill="none" strokeWidth="3.4" strokeLinecap="round" />
    </g>
  );
}

function Panda({ g }: P) {
  return (
    <g className="bc-bob">
      <ellipse className="bc-shadow" cx="60" cy="113" rx="28" ry="5" />
      {/* ears */}
      <g className="bc-ear bc-ear-l"><circle cx="32" cy="28" r="14" fill={`url(#${g}-dark)`} /><circle className="bc-inner-ear" cx="32" cy="28" r="7" /></g>
      <g className="bc-ear bc-ear-r"><circle cx="88" cy="28" r="14" fill={`url(#${g}-dark)`} /><circle className="bc-inner-ear" cx="88" cy="28" r="7" /></g>
      {/* body */}
      <path d="M60 66 Q88 66 89 92 Q89 110 60 110 Q31 110 31 92 Q32 66 60 66Z" fill={`url(#${g}-white)`} />
      <ellipse className="bc-belly-soft" cx="60" cy="94" rx="17" ry="13" />
      {/* arms */}
      <path className="bc-arm-shape" d="M34 76 Q18 82 20 96 Q28 100 34 92Z" fill={`url(#${g}-dark)`} />
      <g className="bc-wave">
        <path className="bc-arm-shape" d="M88 78 Q110 72 106 50 Q97 46 90 60 Q86 69 88 78Z" fill={`url(#${g}-dark)`} />
        <circle className="bc-paw" cx="104" cy="50" r="4" />
      </g>
      {/* feet */}
      <ellipse cx="42" cy="109" rx="10" ry="5.5" fill={`url(#${g}-dark)`} />
      <ellipse cx="78" cy="109" rx="10" ry="5.5" fill={`url(#${g}-dark)`} />
      <circle className="bc-paw" cx="42" cy="108" r="2.6" /><circle className="bc-paw" cx="78" cy="108" r="2.6" />
      {/* head */}
      <circle cx="60" cy="46" r="34" fill={`url(#${g}-white)`} />
      <ellipse className="bc-shine" cx="42" cy="28" rx="15" ry="9" transform="rotate(-24 42 28)" />
      {/* eye patches */}
      <ellipse cx="45" cy="44" rx="9" ry="12" transform="rotate(18 45 44)" fill={`url(#${g}-dark)`} />
      <ellipse cx="75" cy="44" rx="9" ry="12" transform="rotate(-18 75 44)" fill={`url(#${g}-dark)`} />
      <g className="bc-eyes">
        <circle className="bc-eyewhite" cx="46" cy="44" r="4.6" />
        <circle className="bc-eyewhite" cx="74" cy="44" r="4.6" />
        <circle className="bc-pupil" cx="46" cy="44.6" r="2.7" />
        <circle className="bc-pupil" cx="74" cy="44.6" r="2.7" />
        <circle className="bc-spark" cx="44.8" cy="42.8" r="1.2" />
        <circle className="bc-spark" cx="72.8" cy="42.8" r="1.2" />
      </g>
      <ellipse className="bc-nose-dark" cx="60" cy="56" rx="5" ry="3.6" />
      <path className="bc-mouth" d="M60 60 q0 5 -6 5 M60 60 q0 5 6 5" fill="none" strokeWidth="2.4" strokeLinecap="round" />
    </g>
  );
}

function Astro({ g }: P) {
  return (
    <g className="bc-float">
      <ellipse className="bc-shadow" cx="60" cy="114" rx="24" ry="4.6" />
      {/* backpack */}
      <rect x="84" y="58" width="16" height="34" rx="7" fill={`url(#${g}-dark)`} />
      <rect className="bc-pack-light" x="89" y="65" width="6" height="6" rx="2" />
      <rect className="bc-pack-light bc-pack-light2" x="89" y="75" width="6" height="6" rx="2" />
      {/* legs + boots */}
      <path className="bc-suit" d="M44 92 h13 v13 h-13z M63 92 h13 v13 h-13z" />
      <path d="M40 104 h20 q3 0 3 4 q0 4 -5 4 h-18z M60 104 h20 q3 0 3 4 q0 4 -5 4 h-18z" fill={`url(#${g}-dark)`} />
      {/* suit body */}
      <path d="M60 62 Q86 62 87 84 Q87 98 60 98 Q33 98 33 84 Q34 62 60 62Z" fill={`url(#${g}-white)`} />
      <rect className="bc-chest" x="48" y="74" width="24" height="16" rx="6" />
      <circle className="bc-pack-light" cx="55" cy="80" r="2.8" />
      <circle className="bc-pack-light2" cx="63" cy="80" r="2.8" />
      <path className="bc-chest-line" d="M52 86 h16" strokeWidth="2.4" strokeLinecap="round" />
      <path className="bc-belt" d="M36 94 q24 6 48 0" fill="none" strokeWidth="4" strokeLinecap="round" />
      {/* arms */}
      <path className="bc-suit" d="M36 70 Q18 76 20 90 Q28 94 34 84Z" />
      <circle cx="22" cy="90" r="6" fill={`url(#${g}-dark)`} />
      <g className="bc-wave">
        <path className="bc-suit" d="M84 70 Q102 64 100 46 Q92 42 86 54 Q83 62 84 70Z" />
        <circle cx="98" cy="46" r="6.5" fill={`url(#${g}-dark)`} />
      </g>
      {/* helmet */}
      <circle cx="60" cy="38" r="32" fill={`url(#${g}-white)`} />
      <circle cx="60" cy="38" r="25" fill={`url(#${g}-visor)`} />
      {/* little blob inside */}
      <path d="M60 24 Q76 24 76 42 Q76 56 60 57 Q44 56 44 42 Q44 24 60 24Z" fill={`url(#${g}-body)`} />
      <g className="bc-eyes">
        <ellipse className="bc-pupil" cx="52" cy="40" rx="3" ry="4.2" />
        <ellipse className="bc-pupil" cx="68" cy="40" rx="3" ry="4.2" />
        <circle className="bc-spark" cx="51" cy="38.4" r="1.2" />
        <circle className="bc-spark" cx="67" cy="38.4" r="1.2" />
      </g>
      <path className="bc-mouth" d="M55 48 q5 4 10 0" fill="none" strokeWidth="2.4" strokeLinecap="round" />
      {/* glass shine */}
      <path className="bc-glass" d="M42 24 Q50 15 62 14 Q50 20 46 32 Q42 30 42 24Z" />
      <circle className="bc-glass" cx="76" cy="52" r="3" />
      {/* antenna star */}
      <path className="bc-antenna-line" d="M60 7 V2" strokeWidth="3" strokeLinecap="round" />
      <path className="bc-star" d="M60 0 l1.8 3.6 4 .6 -2.9 2.8 .7 4 -3.6-1.9 -3.6 1.9 .7-4 -2.9-2.8 4-.6Z" transform="translate(0 -1) scale(.92) translate(5 0)" />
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
        <radialGradient id={`${g}-body`} cx="35%" cy="28%" r="85%">
          <stop offset="0%" className="bc-stop-light" />
          <stop offset="55%" className="bc-stop-main" />
          <stop offset="100%" className="bc-stop-deep" />
        </radialGradient>
        <radialGradient id={`${g}-dark`} cx="35%" cy="28%" r="85%">
          <stop offset="0%" className="bc-stop-dark-light" />
          <stop offset="100%" className="bc-stop-dark" />
        </radialGradient>
        <radialGradient id={`${g}-white`} cx="35%" cy="26%" r="88%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="70%" stopColor="#f2f0ea" />
          <stop offset="100%" stopColor="#d9d4c8" />
        </radialGradient>
        <radialGradient id={`${g}-visor`} cx="38%" cy="30%" r="85%">
          <stop offset="0%" stopColor="#2b3550" />
          <stop offset="100%" stopColor="#10131f" />
        </radialGradient>
      </defs>
      {shape === "owl" ? <Owl g={g} /> : shape === "panda" ? <Panda g={g} /> : <Astro g={g} />}
    </svg>
  );
});
