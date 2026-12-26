import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/legacyClient";
import { signOutEverywhere } from "@/lib/signOutEverywhere";
export const siteCss=`
.site{font-family:Inter,system-ui,sans-serif;background:#faf9f6;color:#171512;min-height:100vh}
.site *{box-sizing:border-box}.site a{color:inherit}
.site header{position:sticky;top:0;background:rgba(250,249,246,.9);backdrop-filter:blur(14px);border-bottom:1px solid #e8e2d9;z-index:5}
.site .bar{max-width:1240px;margin:auto;padding:18px 28px;display:flex;justify-content:space-between;align-items:center;gap:20px;flex-wrap:wrap}
.site nav{display:flex;gap:22px;flex-wrap:wrap;font-size:15px}.site nav a{text-decoration:none;color:#575147}
.site main{max-width:1240px;margin:auto;padding:64px 28px 100px}
.site h1{font-family:Georgia,serif;font-weight:500;font-size:clamp(44px,7vw,86px);line-height:1.02;letter-spacing:-.035em;margin:18px 0;max-width:920px}
.site h2{font-family:Georgia,serif;font-weight:500;font-size:clamp(30px,4vw,48px);letter-spacing:-.02em}
.site .sub{font-size:20px;color:#625c53;max-width:720px;line-height:1.65}
.site .eyebrow{letter-spacing:.18em;font-size:12px;font-weight:700;color:#c94f38}
.site .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px;margin:36px 0}
.site .card{background:#fff;border:1px solid #e8e2d9;border-radius:24px;padding:28px}
.site .price{font-size:48px;margin:12px 0}.site pre{background:#171512;color:#f7f2ea;padding:24px;border-radius:20px;overflow:auto;line-height:1.65}
.site .tabs{display:flex;gap:8px;flex-wrap:wrap;margin:34px 0}.site .tabs button{border:1px solid #e2dcd2;background:#fff;padding:10px 18px;border-radius:999px;font:inherit;cursor:pointer}
.site .tabs button.on{background:#171512;color:#fff}
.site .cta{display:inline-block;background:#e4573d;color:#fff!important;padding:14px 24px;border-radius:999px;text-decoration:none;border:0;font:inherit;cursor:pointer}
.site .ghost{background:#fff;color:#171512!important;border:1px solid #ddd6ca}
.site form{display:grid;gap:12px;max-width:560px}.site input,.site textarea,.site select{padding:15px;border:1px solid #ddd6ca;border-radius:14px;font:inherit;background:#fff;width:100%}
.site .row{display:flex;justify-content:space-between;gap:16px;padding:18px 0;border-top:1px solid #e8e2d9;flex-wrap:wrap}
.site footer{border-top:1px solid #e8e2d9;padding:36px 28px;color:#6b655b}.site footer div{max-width:1240px;margin:auto;display:flex;justify-content:space-between;flex-wrap:wrap;gap:16px}
.site .msg{background:#fff;border:1px solid #e8e2d9;border-radius:16px;padding:16px;max-width:560px}
@media(max-width:640px){.site main{padding:32px 20px 70px}.site .bar{padding:12px 20px;flex-wrap:nowrap}.site nav{flex-wrap:nowrap;overflow-x:auto;max-width:100%;scrollbar-width:none;-webkit-overflow-scrolling:touch}.site nav::-webkit-scrollbar{display:none}.site nav a{white-space:nowrap;padding:6px 0}.site input,.site textarea,.site select{font-size:16px}}
html{scroll-padding-top:84px}
`;
export function useSiteUser(){const[user,setUser]=useState<any>(null);useEffect(()=>{supabase.auth.getSession().then(({data})=>setUser(data.session?.user??null));const{data}=supabase.auth.onAuthStateChange((_e,s)=>setUser(s?.user??null));return()=>data.subscription.unsubscribe()},[]);return user}
export function SiteAuth({title}:{title:string}){
 const user=useSiteUser();const[email,setEmail]=useState("");const[code,setCode]=useState("");const[sent,setSent]=useState(false);const[msg,setMsg]=useState("");const[busy,setBusy]=useState(false);const[cooldown,setCooldown]=useState(0);const[attempts,setAttempts]=useState(0);
 useEffect(()=>{if(cooldown<=0)return;const t=setInterval(()=>setCooldown(c=>Math.max(0,c-1)),1000);return()=>clearInterval(t)},[cooldown>0]);
 if(user)return <div className="msg"><b>Signed in</b><p>{user.email}</p><button className="cta ghost" onClick={()=>void signOutEverywhere("/auth")}>Sign out</button></div>;
 return <div><h2>{title}</h2><p className="sub">Create your account here — you stay on this site. We email you a one-time code, no password and no card.</p>
 {!sent?<form onSubmit={async e=>{e.preventDefault();if(busy||cooldown>0)return;setBusy(true);const{error}=await supabase.auth.signInWithOtp({email:email.trim().toLowerCase(),options:{shouldCreateUser:true,emailRedirectTo:window.location.origin+"/auth?oauth=1&redirect=%2Fchat"}});setBusy(false);setCooldown(60);if(error)setMsg("Could not send the code. Check the email and try again.");else{setSent(true);setMsg("Code sent. Check your email.")}}}>
 <label htmlFor="site-email">Work email</label><input id="site-email" required type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="Work email"/><button className="cta" disabled={busy}>{busy?"Sending…":"Email me a code"}</button></form>
 :<form onSubmit={async e=>{e.preventDefault();if(busy)return;if(attempts>=5){setMsg("Too many attempts. Request a new code.");return}setAttempts(a=>a+1);setBusy(true);const{error}=await supabase.auth.verifyOtp({email:email.trim().toLowerCase(),token:code.trim(),type:"email"});setBusy(false);if(error)setMsg("That code did not work. Check it and try again.");else setMsg("Welcome — you are signed in.")}}>
 <label htmlFor="site-code">6-digit code</label><input id="site-code" required inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value)} placeholder="6-digit code"/><button className="cta" disabled={busy}>{busy?"Verifying…":"Verify and continue"}</button></form>}
 {msg&&<p className="msg" role="status">{msg}</p>}</div>
}
export function SiteFooter({name}:{name:string}){return <footer><div><b>● {name}</b><span>Free to start, no card · Plus $20 · Pro $60 · Ultra $120</span><span>hello@ceyo.si</span></div></footer>}
