import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

/**
 * ceyo.si/link — approve linking a Ceyo Control phone to this account.
 * Same design as the app's link screen (Shodi sky, living blood-red
 * character, white pill). Automatic: signed out goes to signup first and
 * returns here; signed in approves in one tap. English UI.
 */
type State = "checking" | "redirecting" | "approve" | "working" | "done" | "error" | "nocode";

function LinkPage() {
  const [state, setState] = useState<State>("checking");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const code = typeof window !== "undefined"
    ? (new URLSearchParams(window.location.search).get("code") || "").replace(/\D/g, "")
    : "";

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!code) { if (alive) setState("nocode"); return; }
      const { supabase } = await import("@/integrations/supabase/client");
      const { data } = await supabase.auth.getSession();
      if (!alive) return;
      if (!data.session) {
        setState("redirecting");
        const back = `/link?code=${encodeURIComponent(code)}`;
        window.setTimeout(() => {
          window.location.replace(`/auth?mode=signup&redirect=${encodeURIComponent(back)}`);
        }, 900);
        return;
      }
      setEmail(data.session.user.email || "");
      setState("approve");
    })().catch(() => { if (alive) { setState("error"); setMessage("Could not check your account. Try again."); } });
    return () => { alive = false; };
  }, [code]);

  const approve = async () => {
    setState("working");
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        window.location.replace(`/auth?mode=signup&redirect=${encodeURIComponent(`/link?code=${code}`)}`);
        return;
      }
      const res = await fetch("/api/control/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ code }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Link failed. Start again in the app.");
      setState("done");
    } catch (e) {
      setState("error");
      setMessage(e instanceof Error ? e.message : "Link failed. Start again in the app.");
    }
  };

  return (
    <main style={{
      minHeight: "100dvh", display: "flex", flexDirection: "column", alignItems: "center",
      padding: "84px 24px 34px", boxSizing: "border-box", color: "#14202E",
      fontFamily: "Inter, system-ui, sans-serif",
      background: "linear-gradient(180deg,#2E5C8F 0%,#4A7FB2 30%,#7FABD2 55%,#B9D2E8 78%,#DFE9EF 100%)",
    }}>
      <style>{`@keyframes ceyoBreathe{0%,100%{transform:translateY(0) scale(1,1)}50%{transform:translateY(-7px) scale(1.015,.985)}}
        @keyframes ceyoRise{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
        .ceyo-rise{animation:ceyoRise .8s cubic-bezier(.22,1,.36,1) both}`}</style>
      <img className="ceyo-rise" src="/brand/ceyo-char-red.webp" alt="Ceyo" width={164} height={164}
        style={{ objectFit: "contain", filter: "drop-shadow(0 18px 24px rgba(20,32,46,.35))", animation: "ceyoBreathe 3.2s ease-in-out infinite" }} />
      <h1 className="ceyo-rise" style={{
        fontFamily: "Fraunces, Georgia, serif", fontWeight: 500, fontSize: 46, lineHeight: "52px",
        color: "#14100D", margin: "20px 0 0", textAlign: "center",
      }}>ceyo control</h1>
      <p className="ceyo-rise" style={{ color: "rgba(20,32,46,.66)", fontSize: 15, lineHeight: 1.55, textAlign: "center", margin: "8px 0 0" }}>
        {state === "done"
          ? <>Linked. Your phone is connected to your Ceyo account.<br />Go back to the app and finish permissions.</>
          : state === "nocode"
            ? <>Open Ceyo Control on your phone and tap<br />“Link Ceyo account” to get a link code.</>
            : <>Link this phone to your Ceyo account, and Ceyo<br />controls it from chat — with your OK at every step.</>}
      </p>
      <div style={{ flex: 1 }} />
      <div className="ceyo-rise" style={{ width: "100%", maxWidth: 420 }}>
        {state === "checking" && <p style={{ textAlign: "center", fontWeight: 600 }}>Checking your account…</p>}
        {state === "redirecting" && <p style={{ textAlign: "center", fontWeight: 600 }}>Taking you to sign up first…</p>}
        {(state === "approve" || state === "working") && (
          <>
            <button onClick={approve} disabled={state === "working"} style={{
              width: "100%", height: 56, border: 0, borderRadius: 999, cursor: "pointer",
              background: "rgba(255,255,255,.94)", color: "#14202E", fontSize: 16, fontWeight: 600,
              boxShadow: "0 14px 28px rgba(20,32,46,.22)", fontFamily: "inherit",
            }}>{state === "working" ? "Linking…" : "Approve and link this phone"}</button>
            <button onClick={() => window.location.assign("/")} style={{
              width: "100%", height: 50, border: 0, background: "none", color: "#14202E",
              fontSize: 15, fontWeight: 500, cursor: "pointer", fontFamily: "inherit",
            }}>Not me — cancel</button>
          </>
        )}
        {state === "done" && (
          <a href="/" style={{
            display: "flex", alignItems: "center", justifyContent: "center", height: 56,
            borderRadius: 999, background: "rgba(255,255,255,.94)", color: "#14202E",
            fontSize: 16, fontWeight: 600, textDecoration: "none",
            boxShadow: "0 14px 28px rgba(20,32,46,.22)",
          }}>Open Ceyo</a>
        )}
        {state === "error" && (
          <>
            <p style={{ textAlign: "center", color: "#8C1D18", fontWeight: 600 }}>{message}</p>
            <button onClick={() => window.location.reload()} style={{
              width: "100%", height: 56, border: 0, borderRadius: 999, cursor: "pointer",
              background: "rgba(255,255,255,.94)", color: "#14202E", fontSize: 16, fontWeight: 600,
              fontFamily: "inherit",
            }}>Try again</button>
          </>
        )}
        <p style={{ color: "rgba(20,32,46,.58)", fontSize: 11.5, lineHeight: "17px", textAlign: "center", marginTop: 22 }}>
          {code && state !== "done" && <>Link code <b>{code}</b> is valid for 10 minutes and works once.<br /></>}
          {email && <>Signed in as <b>{email}</b>. </>}
          No password is sent to the app, and you can unlink anytime.
        </p>
      </div>
    </main>
  );
}

export const Route = createFileRoute("/link")({
  ssr: false,
  component: LinkPage,
  head: () => ({
    meta: [
      { title: "Link your phone — Ceyo Control" },
      { name: "description", content: "Approve linking your Android phone to your Ceyo account for Ceyo Control." },
      { name: "robots", content: "noindex" },
    ],
  }),
});
