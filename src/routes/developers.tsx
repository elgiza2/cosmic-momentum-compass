import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState } from "react";
import { MODELS, PLANS, hashKey, newApiKey } from "@/lib/ceyo/apiSite/catalog";
import { supabase } from "@/integrations/supabase/legacyClient";
import { siteCss, SiteAuth, SiteFooter, useSiteUser } from "@/components/sites/siteAuth";
import { getActiveSubscriptionPlan, invalidateEffectivePlan } from "@/lib/effectivePlan";
// The real subscription checkout (the server quote decides the provider;
// only a provider-confirmed payment activates the
// plan). Lazy like Settings/GiftCards so the console stays light.
const CheckoutSheet = lazy(() => import("@/components/billing/CheckoutSheet").then((m) => ({ default: m.CheckoutSheet })));
type Plan = (typeof PLANS)[number];
export const Route=createFileRoute("/developers")({component:DevelopersPage});
const tabs=["Overview","Console","Docs","Pricing","API keys","Usage","Billing","Sign in"] as const;
type Tab=(typeof tabs)[number];
const endpoints=[["POST","/v1/chat/completions","Text and reasoning"],["POST","/v1/audio/speech","Text to speech"],["POST","/v1/audio/transcriptions","Speech to text"],["POST","/v1/images/generations","Images"],["POST","/v1/videos/generations","Video jobs (coming soon — returns 501 today)"],["GET","/v1/jobs/:id","Job status"],["GET","/v1/models","List models"]];
export function DevelopersPage(){
 const user=useSiteUser();const[tab,setTab]=useState<Tab>("Overview");const[keys,setKeys]=useState<any[]>([]);const[usage,setUsage]=useState<any[]>([]);const[fresh,setFresh]=useState("");const[msg,setMsg]=useState("");
 const[checkout,setCheckout]=useState<Plan|null>(null);const[currentPlan,setCurrentPlan]=useState<string|null>(null);const[billingMsg,setBillingMsg]=useState("");
 const load=async()=>{if(!user)return;const k=await supabase.from("ceyo_api_keys").select("id,name,plan,revoked_at,last_used_at,created_at").eq("user_id",user.id).order("created_at",{ascending:false});setKeys(k.data??[]);const u=await supabase.from("ceyo_api_usage").select("kind,model,ok,created_at").eq("user_id",user.id).order("created_at",{ascending:false}).limit(50);setUsage(u.data??[])};
 useEffect(()=>{load()},[user?.id]);
 const loadPlan=async()=>{if(!user){setCurrentPlan(null);return}const p=await getActiveSubscriptionPlan(user.id).catch(()=>null);
  // A free-trial Plus row resolves as paid, but the trial user must still
  // be able to buy Plus (monthly intro ladder Plus $1/$2/$6) instead of a disabled
  // "Current plan" button. Fail-soft: any read error keeps the plan.
  let trialing=false;
  try{const{data}=await supabase.from("subscriptions").select("provider,current_period_end").eq("user_id",user.id);
   trialing=Array.isArray(data)&&data.some((r:any)=>r?.provider==="trial"&&r?.current_period_end&&new Date(r.current_period_end).getTime()>Date.now());}catch{}
  setCurrentPlan(p?.isPaid&&!trialing?p.plan:null)};
 useEffect(()=>{loadPlan()},[user?.id]);
 const createKey=async()=>{if(!user){setTab("Sign in");return}if(keys.filter(k=>!k.revoked_at).length>=10){setMsg("You already have 10 active keys. Revoke one before creating another.");return}const raw=newApiKey();const{error}=await supabase.from("ceyo_api_keys").insert({user_id:user.id,key_hash:await hashKey(raw),name:"Console key"});if(error)setMsg(error.message);else{setFresh(raw);load()}};
 return <div className="site"><style>{siteCss}</style>
 <header><div className="bar"><b>● Ceyo API</b><nav>{tabs.map(t=><a key={t} href="#" onClick={e=>{e.preventDefault();setTab(t)}}>{t}</a>)}<a href="https://startups.ceyo.si">For startups</a></nav></div></header>
 <main>
 <p className="eyebrow">API.CEYO.SI · DEVELOPER PLATFORM</p>
 <h1>One API for text, voice and image.</h1>
 <p className="sub">A complete developer platform on its own domain: register here, create keys here, read the docs, watch usage and manage billing — without leaving api.ceyo.si. Free to start, no card.</p>
 <div className="tabs">{tabs.map(t=><button key={t} className={tab===t?"on":""} onClick={()=>setTab(t)}>{t}</button>)}</div>
 {tab==="Overview"&&<><pre>{`curl https://api.ceyo.si/v1/chat/completions \\
  -H "Authorization: Bearer ceyo_live_..." \\
  -H "Content-Type: application/json" \\
  -d '{"model":"ceyo-text","messages":[{"role":"user","content":"Hello"}]}'`}</pre>
 <div className="grid">{MODELS.map(m=><div className="card" key={m.id}><b>{m.name}</b><p><code>{m.id}</code></p><p>{m.desc}</p></div>)}</div>
 <h2>Built for real products</h2><div className="grid">{[["OpenAI-compatible","Drop-in chat completions shape your SDKs already know."],["One key, every modality","Text, speech, transcription and images."],["Usage you can see","Every request logged by model and endpoint in your console."],["Startup credits","Early teams can apply for $150,000 in credits plus a year of Ceyo."]].map(([a,b])=><div className="card" key={a}><b>{a}</b><p>{b}</p></div>)}</div></>}
 {tab==="Console"&&<><h2>Console</h2>{user?<><p className="sub">Welcome, {user.email}. Your keys, usage and billing live in the tabs above.</p><div className="grid"><div className="card"><b>{keys.filter(k=>!k.revoked_at).length}</b><p>Active API keys</p></div><div className="card"><b>{usage.length}</b><p>Recent requests shown</p></div><div className="card"><b>Free to start</b><p>No card required</p></div></div></>:<SiteAuth title="Create your developer account"/>}</>}
 {tab==="Docs"&&<><h2>Documentation</h2><p className="sub">Base URL <code>https://api.ceyo.si</code>. Authenticate every request with <code>Authorization: Bearer ceyo_live_…</code></p>{endpoints.map(([a,b,c])=><div className="row" key={b}><code>{a} {b}</code><span>{c}</span></div>)}
 <h2>Quickstart</h2><pre>{`const res = await fetch("https://api.ceyo.si/v1/chat/completions", {
  method: "POST",
  headers: { Authorization: "Bearer " + process.env.CEYO_API_KEY, "Content-Type": "application/json" },
  body: JSON.stringify({ model: "ceyo-text", messages: [{ role: "user", content: "Summarize this launch plan" }] })
});`}</pre>
 <h2>Errors</h2><p className="sub">401 invalid key · 404 unknown endpoint · 502 provider error. Keys are shown once; only their hash is stored.</p></>}
 {tab==="Pricing"&&<><h2>Pricing</h2><div className="grid">{PLANS.map(p=><div className="card" key={p.id}><b>{p.name}</b><div className="price">${p.price}<small>/mo</small></div><p>Free to start, no card. Monthly intro pricing by plan for months one to three — Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36 — then the regular price from month four. Text, voice and image through one key.</p><button className="cta" onClick={()=>setTab(user?"Billing":"Sign in")}>Start with {p.name}</button></div>)}</div><p className="sub">Startups can apply for $150,000 in API credits at <a href="https://startups.ceyo.si">startups.ceyo.si</a>.</p></>}
 {tab==="API keys"&&<><h2>API keys</h2>{user?<><p className="sub">Keys start with <code>ceyo_live_</code>, are shown once, and only their hash is stored.</p><button className="cta" onClick={createKey}>Create API key</button>{fresh&&<pre>{fresh}{"\nCopy it now — it will not be shown again."}</pre>}{msg&&<p className="msg">{msg}</p>}{keys.map(k=><div className="row" key={k.id}><span><b>{k.name||"Key"}</b> · {k.plan} · {new Date(k.created_at).toLocaleDateString()}</span>{k.revoked_at?<span>Revoked</span>:<button className="cta ghost" onClick={async()=>{await supabase.from("ceyo_api_keys").update({revoked_at:new Date().toISOString()}).eq("id",k.id);load()}}>Revoke</button>}</div>)}</>:<SiteAuth title="Sign in to manage keys"/>}</>}
 {tab==="Usage"&&<><h2>Usage</h2>{user?(usage.length?usage.map((u,i)=><div className="row" key={i}><span>{u.kind} · {u.model}</span><span>{u.ok?"OK":"Failed"} · {new Date(u.created_at).toLocaleString()}</span></div>):<p className="sub">No requests yet. Create a key and make your first call.</p>):<SiteAuth title="Sign in to see usage"/>}</>}
 {tab==="Billing"&&<><h2>Billing</h2>{user?<><p className="sub">Free to start, no card. Paid plans are the Ceyo subscription on this same account: Plus $20, Pro $60 and Ultra $120 per month from month four; monthly intro pricing by plan for months one to three is Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36, and web checkout charges the EGP equivalent of the current step, shown before you pay. Choosing a plan opens secure checkout — in Egypt it shows the EGP price (from EGP 350/month) before you pay — and the plan activates only after the payment provider confirms your payment. Selecting a plan here charges nothing by itself. API use counts against the same daily allowance as the app; the plan name on a key does not add a separate API quota.</p>{currentPlan&&<p className="msg" role="status">Current plan: <b>{PLANS.find(p=>p.id===currentPlan)?.name??currentPlan}</b></p>}<div className="grid">{PLANS.map(p=><div className="card" key={p.id}><b>{p.name}</b><div className="price">${p.price}<small>/mo</small></div>{currentPlan===p.id?<button className="cta ghost" disabled>Current plan</button>:<button className="cta" onClick={()=>{setBillingMsg("");setCheckout(p)}}>Choose {p.name}</button>}</div>)}</div>{billingMsg&&<p className="msg" role="status">{billingMsg}</p>}</>:<SiteAuth title="Sign in for billing"/>}</>}
 {tab==="Sign in"&&<SiteAuth title="Register or sign in"/>}
 </main>{checkout&&<Suspense fallback={null}><CheckoutSheet tier={checkout.id} name={checkout.name} interval="monthly" onClose={()=>setCheckout(null)} onPaid={()=>{setBillingMsg(`${checkout.name} payment confirmed — it is now active on this account.`);invalidateEffectivePlan();loadPlan()}}/></Suspense>}<SiteFooter name="Ceyo API"/></div>
}
