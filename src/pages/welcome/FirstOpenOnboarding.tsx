import { useCallback, useEffect, useRef, useState } from "react";
import "@/styles/first-open.css";

/**
 * First-open onboarding for signed-out visitors — the design approved by the
 * owner on 2026-12-25 (preview: ceyo-onboarding-preview/onboarding.html),
 * ported into the real app. Three slides:
 *   1. Meet Ceyo — character + a task typed letter by letter, then Continue.
 *   2. Working in its own computer, just like you — moving windows, the
 *      character as a small cursor.
 *   3. Bots change shape (3 bots, 3 texts on top changing with them), bot
 *      with no backdrop/halo/shadow, full-screen saturated background that
 *      follows each bot, then "Log in or sign up".
 * No three-dot menu on any slide. Shown only to signed-out first visits
 * (see src/lib/spaBoot.ts) and on direct /welcome visits while signed out;
 * signed-in routing and the profile /onboarding flow are untouched.
 */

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

const LAST_SLIDES: { kind: BotKind; color: string; theme: string; title: [string, string]; text: string }[] = [
  { kind: "ceyo", color: "#15100e", theme: "t0", title: ["Your team of", "always-on bots"], text: "Ready when you are — day and night." },
  { kind: "drop", color: "#ff309b", theme: "t1", title: ["Give it a task,", "it does the rest"], text: "It plans the steps, does the work, and reports back." },
  { kind: "oval", color: "#00e0c0", theme: "t2", title: ["You stay", "in control"], text: "Approve, edit, or stop it anytime." },
];

export function FirstOpenOnboarding({ onLogin }: { onLogin: () => void }) {
  const [screen, setScreen] = useState(0);
  const [typed, setTyped] = useState(0);
  const [continueShown, setContinueShown] = useState(false);
  const [lastIdx, setLastIdx] = useState(0);
  const [themeIdx, setThemeIdx] = useState(0);
  const [swapping, setSwapping] = useState(false);
  const [botPhase, setBotPhase] = useState<"" | "leaving" | "entering">("");
  const touchX = useRef<number | null>(null);
  const lastBusy = useRef(false);

  const go = useCallback((next: number) => {
    setScreen(Math.max(0, Math.min(2, next)));
  }, []);

  // Slide 1: type the task letter by letter, then reveal Continue.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let n = 0;
    const tick = () => {
      setTyped(n);
      if (n < PHRASE.length) {
        n += 1;
        timer = setTimeout(tick, n < 8 ? 85 : 48);
      } else {
        timer = setTimeout(() => setContinueShown(true), 650);
      }
    };
    timer = setTimeout(tick, 650);
    return () => clearTimeout(timer);
  }, []);

  // Slide 3: cycle the 3 bots; background and the texts on top follow.
  useEffect(() => {
    if (screen !== 2) return;
    lastBusy.current = false;
    setLastIdx(0);
    setThemeIdx(0);
    setSwapping(false);
    setBotPhase("");
    const timers: ReturnType<typeof setTimeout>[] = [];
    let idx = 0;
    const interval = setInterval(() => {
      if (lastBusy.current) return;
      lastBusy.current = true;
      idx = (idx + 1) % LAST_SLIDES.length;
      const next = idx;
      setThemeIdx(next);
      setSwapping(true);
      setBotPhase("leaving");
      timers.push(
        setTimeout(() => {
          setLastIdx(next);
          setSwapping(false);
          setBotPhase("entering");
          timers.push(
            setTimeout(() => {
              setBotPhase("");
              lastBusy.current = false;
            }, 640),
          );
        }, 350),
      );
    }, 2700);
    return () => {
      clearInterval(interval);
      timers.forEach(clearTimeout);
    };
  }, [screen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(screen + 1);
      if (e.key === "ArrowLeft") go(screen - 1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [screen, go]);

  const last = LAST_SLIDES[lastIdx];
  const screenClass = (i: number) =>
    `fo-screen${i === 2 ? " fo-screen-last" : ""}${screen === i ? " active" : ""}${i < screen ? " before" : ""}`;
  const dots = (active: number) => (
    <div className="fo-dots" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <i key={i} className={i === active ? "on" : ""} />
      ))}
    </div>
  );

  return (
    <div
      className="fo-root"
      data-theme={screen === 2 ? LAST_SLIDES[themeIdx].theme : undefined}
      dir="ltr"
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to Ceyo"
      onTouchStart={(e) => {
        touchX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        const x0 = touchX.current;
        const x1 = e.changedTouches[0]?.clientX;
        touchX.current = null;
        if (x0 == null || x1 == null) return;
        const dx = x0 - x1;
        if (dx > 50) go(screen + 1);
        else if (dx < -50) go(screen - 1);
      }}
    >
      <div className="fo-phone">
        {/* Slide 1 — Meet Ceyo */}
        <section className={screenClass(0)} aria-hidden={screen !== 0}>
          <div className="fo-top">
            <button type="button" className="fo-circle hidden" tabIndex={-1} aria-hidden="true">
              ‹
            </button>
          </div>
          <h1 className="fo-h1">Meet Ceyo</h1>
          <div className="fo-hero">
            <div className="fo-character">
              <Character kind="ceyo" color="#15100e" />
            </div>
            <div className="fo-composer">
              <div className="fo-plus" aria-hidden="true">
                +
              </div>
              <div className="fo-typed">
                <span>{PHRASE.slice(0, typed)}</span>
                <span className="fo-cursor" aria-hidden="true" />
              </div>
              <button
                type="button"
                className={`fo-send${typed >= PHRASE.length ? " ready" : ""}`}
                aria-label="Send example"
                onClick={() => go(1)}
              >
                ↑
              </button>
            </div>
          </div>
          {dots(0)}
          <button
            type="button"
            className={`fo-cta fo-meet-continue${continueShown ? " show" : ""}`}
            onClick={() => go(1)}
          >
            Continue
          </button>
        </section>

        {/* Slide 2 — Working in its own computer, just like you */}
        <section className={screenClass(1)} aria-hidden={screen !== 1}>
          <div className="fo-top">
            <button type="button" className="fo-circle" aria-label="Back" onClick={() => go(0)}>
              ‹
            </button>
          </div>
          <h1 className="fo-h1">
            Working in its own
            <br />
            computer, just like you
          </h1>
          <div className="fo-computer" aria-hidden="true">
            <div className="fo-laptop" />
            <div className="fo-window fo-win-a">
              <div className="fo-skeleton short" />
              <div className="fo-skeleton" />
              <div className="fo-skeleton block" />
            </div>
            <div className="fo-window fo-win-b">
              <div className="fo-skeleton short" />
              <div className="fo-skeleton" />
              <div className="fo-skeleton" />
              <div className="fo-skeleton block" />
            </div>
            <div className="fo-pointer" />
            <div className="fo-cursor-bot">
              <Character kind="ceyo" color="#00a99a" />
            </div>
          </div>
          {dots(1)}
          <button type="button" className="fo-cta" onClick={() => go(2)}>
            Next
          </button>
        </section>

        {/* Slide 3 — bots change shape, background follows */}
        <section className={screenClass(2)} aria-hidden={screen !== 2}>
          <div className="fo-top">
            <button type="button" className="fo-circle" aria-label="Back" onClick={() => go(1)}>
              ‹
            </button>
          </div>
          <h1 className={`fo-h1 fo-last-title${swapping ? " swap" : ""}`}>
            {last.title[0]}
            <br />
            {last.title[1]}
          </h1>
          <p className={`fo-last-sub${swapping ? " swap" : ""}`}>{last.text}</p>
          <div className="fo-hero fo-last-stage">
            <div className={`fo-character fo-last-bot${botPhase ? ` ${botPhase}` : ""}`}>
              <Character kind={last.kind} color={last.color} />
            </div>
          </div>
          {dots(2)}
          <button type="button" className="fo-cta" onClick={onLogin}>
            Log in or sign up
          </button>
        </section>
      </div>
    </div>
  );
}
