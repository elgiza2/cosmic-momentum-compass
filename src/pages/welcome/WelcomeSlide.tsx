import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import "@/styles/first-open.css";

type BotKind = "ceyo" | "drop" | "oval";

function Character({ kind, color }: { kind: BotKind; color: string }) {
  const eyes = (
    <>
      <g className="fo-eye">
        <path d="M43 105 Q68 96 91 105 Q82 132 58 128 Q40 122 43 105Z" fill="#fff" />
      </g>
      <g className="fo-eye fo-eye-r">
        <path d="M130 105 Q155 96 178 105 Q169 132 145 128 Q127 122 130 105Z" fill="#fff" />
      </g>
      <path
        className="fo-mouth"
        d="M99 126 Q110 137 122 126"
        fill="none"
        stroke="#fff"
        strokeWidth="6"
        strokeLinecap="round"
      />
    </>
  );
  return (
    <svg viewBox="0 0 220 190" aria-hidden="true">
      {kind === "drop" ? (
        <path
          d="M110 4 C137 47 184 84 184 126 C184 163 151 188 110 188 C69 188 36 163 36 126 C36 84 83 47 110 4Z"
          fill={color}
        />
      ) : kind === "oval" ? (
        <rect x="6" y="28" width="208" height="134" rx="67" fill={color} />
      ) : (
        <path
          d="M111 12 C124 12 132 25 140 34 C154 28 166 36 174 50 C199 66 214 91 214 116 C214 156 168 184 110 184 C52 184 6 156 6 116 C6 82 38 54 78 43 C86 24 96 12 111 12Z"
          fill={color}
        />
      )}
      {eyes}
    </svg>
  );
}

const PHRASE = "Give any task to your team of agents";

export default function WelcomeSlide() {
  const navigate = useNavigate();
  const [typed, setTyped] = useState(0);
  useEffect(() => {
    setTyped(0);
    const timers: number[] = [];
    for (let i = 1; i <= PHRASE.length; i++) {
      timers.push(window.setTimeout(() => setTyped(i), 700 + i * 45));
    }
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, []);
  const go = () => navigate("/auth?mode=signup");
  return (
    <div className="first-open">
      <section className="fo-screen is-active" aria-label="Welcome">
        <div className="fo-top">
          <div className="fo-brand"><span className="fo-brand__dot" /> Ceyo</div>
        </div>
        <div className="fo-body">
          <div className="fo-stage">
            <div className="fo-ring" /><div className="fo-ring fo-ring--2" />
            <span className="fo-spark" style={{ left: "18%", top: "22%" }} />
            <span className="fo-spark" style={{ left: "82%", top: "16%", animationDelay: ".6s" }} />
            <span className="fo-spark" style={{ left: "70%", top: "72%", animationDelay: "1.1s" }} />
            <div className="fo-orbit fo-orbit--a"><Character kind="research" size={44} /></div>
            <div className="fo-orbit fo-orbit--b"><Character kind="data" size={44} /></div>
            <div className="fo-orbit fo-orbit--c"><Character kind="design" size={44} /></div>
            <div className="fo-orbit fo-orbit--d"><Character kind="code" size={44} /></div>
            <div className="fo-hero"><Character kind="ceyo" size={132} /></div>
          </div>
          <h1 className="fo-title">Meet <span className="fo-accent">Ceyo</span></h1>
          <p className="fo-sub">Your personal AI team. Each bot owns a whole job — research, data, design, code — and finishes it.</p>
          <div className="fo-prompt" aria-hidden="true">
            <span className="fo-prompt__text">{PHRASE.slice(0, typed)}<span className="fo-caret" /></span>
            <button type="button" className="fo-send" onClick={go} aria-label="Get started">↑</button>
          </div>
        </div>
        <div className="fo-foot">
          <div className="fo-dots">{[0, 1, 2, 3].map((d) => <span key={d} className={d === 0 ? "fo-dot is-on" : "fo-dot"} />)}</div>
          <button type="button" className="fo-btn" onClick={go}>Continue</button>
        </div>
      </section>
    </div>
  );
}
