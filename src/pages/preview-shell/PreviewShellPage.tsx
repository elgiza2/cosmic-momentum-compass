import { useEffect, useRef } from "react";
// Hamza (Dec 25, 2026): the full-preview file itself IS the app UI —
// not a reference to redraw. ceyo-full-preview.html is his file copied
// byte-for-byte (md5 ab195a83ec11785886c963c90d8c6bc2); it renders
// untouched in the iframe below. The only additions are (1) the bridge
// script appended after it, which opens its inner app directly (skipping
// its mock welcome/signup — real signup stays on AuthPage, untouched)
// and wires its screens to the real backend, and (2) this parent, which
// loads real bots/groups/threads/routines and performs real actions
// (send, create/edit/delete bot, group, primary, sign out) through the
// same agentApi/Supabase paths the previous UI used.
import fullPreviewHtml from "@/pages/welcome/ceyo-full-preview.html?raw";
import { agentApi } from "@/lib/agentsky/client";
import { supabase } from "@/integrations/supabase/client";

type ShellBot = {
  id: string; name: string; shape: string; color: string; primary?: boolean;
  time: string; preview: string; unread: number; state: string; group?: boolean;
  members?: string[]; description?: string; prompt?: string; agentColor?: string;
  persona?: string; instructions?: string;
};

/** openReal may only navigate to these internal real pages. Anything
 *  else (external URL, protocol-relative, other route) is refused. */
export const ALLOWED_REAL_PATHS = ["/settings/plans", "/settings/gift-cards", "/settings/delete-account", "/auth"] as const;
export function isAllowedRealPath(path: unknown): path is string {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//") || path.includes("\\") || path.split("/").includes("..")) return false;
  try {
    const u = new URL(path, "https://ceyo.invalid");
    return u.origin === "https://ceyo.invalid" && (ALLOWED_REAL_PATHS as readonly string[]).includes(u.pathname);
  } catch { return false; }
}
/** Next run + interval for the preview's routine schedule labels. */
export function routineSchedule(when: string, now = new Date()): { intervalHours: number; nextRunAt: string } {
  const at = (h: number) => { const d = new Date(now); d.setHours(h, 0, 0, 0); if (d <= now) d.setDate(d.getDate() + 1); return d; };
  if (/every hour/i.test(when)) return { intervalHours: 1, nextRunAt: new Date(now.getTime() + 3600_000).toISOString() };
  if (/monday/i.test(when)) { const d = at(9); while (d.getDay() !== 1) d.setDate(d.getDate() + 1); return { intervalHours: 168, nextRunAt: d.toISOString() }; }
  if (/weekday/i.test(when)) { const d = at(9); while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1); return { intervalHours: 24, nextRunAt: d.toISOString() }; }
  return { intervalHours: 24, nextRunAt: at(/6:00\s*PM/i.test(when) ? 18 : 9).toISOString() };
}

/** Preview hex -> real AgentColor family (nearest hue; exact signup hexes
 *  alone missed the preview palette: #9159fe, #00bca6, #ff9800, #1484ff). */
export function agentColorForPreviewHex(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "aurora";
  const n = parseInt(m[1], 16), r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max - min < 24) return "mono";
  let h = max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
  h = (h * 60 + 360) % 360;
  if (h < 15 || h >= 345) return "ember";
  if (h < 45) return "ember";
  if (h < 70) return "sun";
  if (h < 185) return "mint";
  if (h < 255) return "ocean";
  if (h < 320) return "aurora";
  return "rose";
}
/** Real thread messages for the preview chat. `ts` is the persisted
 *  message time (events carry `at`): dropping it made the preview invent
 *  dates (its thread() wrapper back-dates ts-less messages by days). */
export function shellMessagesFromEvents(events: Array<Record<string, unknown>>): Array<{ id: string; from: string; text: string; ts?: number }> {
  return events.flatMap((e) => {
    const ts = typeof e.at === "string" && Number.isFinite(Date.parse(e.at)) ? Date.parse(e.at) : undefined;
    if (e.type === "user.message") {
      const text = ((e.content as Array<{ text?: string }>) || []).map((c) => c.text || "").join("");
      return text ? [{ id: String(e.id), from: "user", text, ...(ts ? { ts } : {}) }] : [];
    }
    if (e.type === "agent.message") {
      const text = ((e.parts as Array<{ type?: string; text?: string }>) || [])
        .filter((x) => x.type === "text").map((x) => x.text || "").join("");
      return text ? [{ id: String(e.id), from: "bot", text, ...(ts ? { ts } : {}) }] : [];
    }
    return [];
  });
}
const SHAPES = ["circle", "cloud", "square", "spark", "flower", "heart", "puff", "drop", "pill", "triangle", "pebble", "star", "hex", "snow"];
const relTime = (iso?: string) => {
  if (!iso) return "";
  const m = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  if (m < 1440) return `${Math.floor(m / 60)}h`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

/** Bridge appended after Hamza's file (the file itself is not edited).
 *  It reaches into the file's own nested app frame, opens it directly,
 *  replaces its mock state with real data sent by the parent, and turns
 *  its mock mutations into postMessage actions the parent executes for
 *  real. Passkeys (real WebAuthn), phone link, auto-review rules,
 *  auto-top-up preference, computer reset/erase, devices and usage are
 *  wired to real backends; SMS/RCS, bot email and credit charging have
 *  no provider yet and say so instead of simulating. */
export function previewBridge(initialScreen: string, topInset = 0, bottomInset = 0, initialParams: Record<string, string> = {}): string {
  return `<script>(function(){
var INITIAL=${JSON.stringify(initialScreen)};var TOP_INSET=${Math.max(0,Math.round(topInset))};var BOTTOM_INSET=${Math.max(0,Math.round(bottomInset))};var INITIAL_PARAMS=${JSON.stringify(initialParams)};
var app=null,ready=false,pending=null;
// The file seeds mock bots/chats and paints them before the bridge wires
// real data in: keep it invisible until wire() has replaced that state.
try{['signup','onboarding'].forEach(function(id){var el=document.getElementById(id);if(el)el.style.visibility='hidden'})}catch(e){}
function post(m){try{parent.postMessage(Object.assign({ceyoShell:true},m),/^https?:$/.test(location.protocol)?location.origin:'*')}catch(e){}}
function ev(code){try{return app.eval(code)}catch(e){return undefined}}
function applyData(d){
  if(!app||!d)return;
  // Local work (drafts/threads/pins/prefs in ceyoPreviewV20) is owner-bound:
  // a different account on this device must never inherit it. Legacy state
  // has no owner stamp (the old bridge wiped storage every mount, so none
  // of it is real persisted work) and is reset once, then stamped.
  if(d.ownerId){try{var owner=ev('S.__ceyoOwner||""');if(owner!==d.ownerId)ev('S.drafts={};S.threads={};S.quotes={};S.attachments={};S.pinned={};S.hidden={};S.muted={};S.reactions={};S.msgPins={};S.sections=[];S.libStar={}');ev('S.__ceyoOwner='+JSON.stringify(d.ownerId))}catch(e){}}
  ev('S.bots='+JSON.stringify(d.bots||[]));
  ev('S.routines='+JSON.stringify(d.routines||[]));
  ev('S.connected='+JSON.stringify(d.connected||{}));
  ev('S.library='+JSON.stringify(d.library||{}));
  ev('S.approval=null;S.giftCards=[];S.earn='+JSON.stringify(d.earn||{earned:0,signups:0,paid:0})+';S.usage='+JSON.stringify(d.usage||{plan:'free',pct:0,voiceMinutes:0})+';S.plan='+JSON.stringify((d.usage&&d.usage.plan)||'free')+';S.subPlan='+JSON.stringify(d.usage&&d.usage.plan?d.usage.plan.charAt(0).toUpperCase()+d.usage.plan.slice(1):'Free')+';S.phoneLinked='+JSON.stringify(!!(d.texting&&d.texting.linked))+';S.botEmail=""');
  // Unconditional: when a parent read fails the field is absent, and the
  // preview's seeded value (mock passkeys, phone, rules, reset date)
  // must not survive as if it were the user's.
  ev('S.passkeys='+JSON.stringify(d.passkeys||[]));
  ev('S.texting='+JSON.stringify(d.texting||{linked:false,phone:'',email:''}));
  ev('S.autoReview='+JSON.stringify(d.autoReview||'on'));
  ev('S.permRules='+JSON.stringify(d.permRules||{alwaysAsk:[],allow:[]}));
  ev('S.autoTopup='+JSON.stringify(!!d.autoTopup)+';S.autoTopupAmt='+JSON.stringify(d.autoTopupAmt||'$10'));
  ev('S.computerResetAt='+JSON.stringify(d.computerResetAt||''));
  // Usage card reads S.usagePct (seeded 75), not S.usage: feed it the real
  // pct. Referral code is the real one or empty — never the generated
  // CEYO-XXXXXX the file invents. connectCount mirrors real connections.
  ev('S.usagePct='+JSON.stringify(Math.min(100,Math.max(0,Math.round((d.usage&&d.usage.pct)||0)))));
  app.__realRefCode=(d.earn&&d.earn.code)||'';ev('S.refCode='+JSON.stringify(app.__realRefCode||null));
  ev('S.connectCount='+Object.keys(d.connected||{}).filter(function(k){return d.connected[k]}).length);
  app.__realUsage=d.usage||{plan:'free',pct:0};ev('S.vaultItems='+JSON.stringify(d.vaultItems||[]));ev('S.devices='+JSON.stringify(d.devices||[]));ev('S.memories='+JSON.stringify(d.memories||[]));ev('S.customSkills='+JSON.stringify(d.customSkills||{}));if(d.threads)ev('S.threads='+JSON.stringify(d.threads));
  if(d.initials){try{
    var doc=app.document;
    var fix=function(){doc.querySelectorAll('.hw').forEach(function(el){if(el.textContent.trim()==='HW')el.textContent=d.initials})};
    fix();new MutationObserver(fix).observe(doc.body,{childList:true,subtree:true});
  }catch(e){}}
  if(!app.__ceyoInitialApplied){app.__ceyoInitialApplied=true;if(INITIAL&&INITIAL!=='home'){var pid=INITIAL_PARAMS.id||(S0primary());ev('stack=[{screen:"home",params:{}},{screen:'+JSON.stringify(INITIAL)+',params:Object.assign({},'+JSON.stringify(INITIAL_PARAMS)+',{id:'+JSON.stringify(pid)+'})}];render()')}}
ev('save();render()');fixReal();
}
function S0primary(){try{var bs=ev('S.bots')||[];var pr=bs.filter(function(b){return b.primary})[0]||bs[0];return pr?pr.id:undefined}catch(e){return undefined}}
function fixReal(){try{if(!app)return;app.document.querySelectorAll('.cTitle,.cSub,.subText,.usagePinned span,.card span').forEach(function(el){if(el.children.length)return;var t=el.textContent;var n=t.replace(/of this week/g,'of today').replace(/Weekly usage/g,"Today's usage").replace(/الأسبوع ده/g,'النهاردة');if(n!==t)el.textContent=n})}catch(e){}}
function applyThread(t){
  if(!app||!t)return;
  // Keep optimistic user bubbles the server list does not contain yet
  // (send in flight / just saved): replacing the thread wholesale made
  // sent messages vanish until a later refresh. Deduped by text once the
  // persisted copy arrives under its real id.
  var incoming=t.messages||[];var local=[];
  try{local=(ev('S.threads['+JSON.stringify(t.botId)+']')||[]).filter(function(m){return m&&m.from==='user'&&/^m\d+$/.test(String(m.id))&&!incoming.some(function(x){return x.from==='user'&&x.text===m.text})})}catch(e){}
  ev('S.threads['+JSON.stringify(t.botId)+']='+JSON.stringify(incoming.concat(local)));
  ev('save();if(cur().screen==="chat"&&cur().params.id==='+JSON.stringify(t.botId)+'){render();scrollChat()}');fixReal();
}
function wire(){
  if(!app||app.__ceyoWired)return;
  // Wait until the inner app document has finished parsing: S exists from
  // its first script block, but later blocks re-assign sendMsg (canned
  // botReply/reply26 answers), createGroup, nav, scrComputer (fake live
  // desktop) etc. Wiring early let those overwrites win.
  try{ if(!app.document||app.document.readyState==='loading')return; }catch(e){return}
  try{ if(typeof app.eval('S')!=='object')return; }catch(e){return}
  app.__ceyoWired=true;
  // NEVER clear() localStorage here: the nested srcDoc frame shares the
  // app origin's storage, so clearing wiped the Supabase session token
  // (signed out on every reload), megsy_seen_welcome_v3 (welcome/onboarding
  // loop) and ceyoPreviewV20 itself (drafts/work lost). Reset only the
  // server-owned/mock fields below; local work and device prefs in S
  // (drafts, threads, pins, theme, lang) persist, owner-checked in applyData.
  ev('S.bots=[];S.routines=[];S.earn={earned:0,signups:0,paid:0};S.plan="free";S.subPlan="Free";S.usage={plan:"free",pct:0};S.devices=[];S.vaultItems=[];S.passkeys=[];S.phoneLinked=false;S.botEmail="";S.connected={};S.library={};S.memories=[];S.customSkills={};S.giftCards=[];S.connectCount=0;S.secretSaved=false;S.choice=null;S.appAccounts={};S.authEmail="";S.invitesLeft=0;S.usagePct=0;S.refCode=null;S.toolPerm={};S.androidPerms={};S.appSetup={};S.extraAccounts=[];S.importedMemory=0;S.importDraft="";S.payoutDest="";S.payoutMethod="";S.period="monthly";S.dataSharing=null;S.permissionRules=null;S.skillsByBot={};S.signupApps=[];S.signupConnected=[];S.signupAnnounced=false;S.voiceActive=null;S.texting={linked:false,phone:"",email:""};S.autoReview="on";S.permRules={alwaysAsk:[],allow:[]};S.autoTopup=false;S.computerResetAt="";render()');
  try{var su=document.getElementById('signup');if(su)su.style.visibility='visible'}catch(e){}
  // thread(): the file's version seeds a fake greeting/conversation for
  // any bot without a loaded thread and its wrapper invents timestamps
  // for ts-less messages (last=today, then yesterday, then days ago).
  // Real threads only: empty until the parent posts the persisted one.
  ev('thread=function(id){if(!S.threads[id])S.threads[id]=[];return S.threads[id]}');
  // Canned-answer generators and other mock mutations: unreachable even
  // if some control still calls them directly.
  ev('try{botReply=function(){return{text:"",rtl:false}}}catch(e){}try{reply26=function(){return{text:"",rtl:false}}}catch(e){}');
  app.buildTemplateInChat=function(){ev('toast("Sharing a Bot template is not available yet")')};
  app.refCode=function(){return app.__realRefCode||''};
  app.refLink=function(){return app.__realRefCode?location.origin+'/auth?mode=signup&ref='+app.__realRefCode:''};
  ev('try{nextSunday=function(){return (typeof isAr==="function"&&isAr())?"بكرة":"tomorrow"}}catch(e){}');var st=app.document.createElement('style');var copyRestricted=(location.hostname==='app.ceyo.si'&&window.innerWidth<=860);st.textContent=':root{--ceyo-top:'+TOP_INSET+'px;--ceyo-bottom:'+BOTTOM_INSET+'px}.bottomBar{padding-bottom:calc(14px + var(--ceyo-bottom))!important}.composerWrap{padding-bottom:calc(12px + var(--ceyo-bottom))!important}.topbar,.pageHead,.pageHeadLeft,.chatHead{padding-top:calc(14px + var(--ceyo-top))!important}.voiceWrap{padding-top:var(--ceyo-top)}.voiceWrap>button.circle{top:calc(14px + var(--ceyo-top))!important}.drawer{padding-top:var(--ceyo-top)}'+(copyRestricted?'*{user-select:none!important;-webkit-user-select:none!important;-webkit-touch-callout:none!important}input,textarea,[contenteditable]{user-select:text!important;-webkit-user-select:text!important}':'')+'.msg,.bubble,.botMsg{font-size:15px!important;line-height:1.45!important;max-width:82%!important;padding:9px 12px!important}.msg p,.bubble p{font-size:15px!important;margin:0!important}svg,.blob,[class*=blob],[class*=avatar]{animation:ceyoAlive 2.6s ease-in-out infinite;transform-origin:center}@keyframes ceyoAlive{0%,100%{transform:translateY(0) scale(1)}50%{transform:translateY(-3px) scale(1.03)}}';app.document.head.appendChild(st);if(copyRestricted){var editable=function(e){return e.target&&e.target.closest&&e.target.closest('input,textarea,[contenteditable]')};app.document.addEventListener('copy',function(e){if(!editable(e))e.preventDefault()},true);app.document.addEventListener('contextmenu',function(e){if(!editable(e))e.preventDefault()},true)}
  // Real send: keep the file's own optimistic bubble, parent runs the
  // real conversation + /api/ceyo-chat turn and posts the thread back.
  app.sendMsg=function(id){
    var text=String(ev('(S.drafts['+JSON.stringify(id)+']||"")')||'').trim();
    if(!text){var el=app.document.querySelector('#composerInput');text=el?el.value.trim():''}
    if(!text)return;
    ev('S.drafts['+JSON.stringify(id)+']="";thread('+JSON.stringify(id)+').push({id:"m"+Date.now(),from:"user",text:'+JSON.stringify(text)+',ts:Date.now()});chatForceBottom=true;save();render();scrollChat()');
    try{var slot=app.document.querySelector('#typingSlot');if(slot)slot.innerHTML='<div class="msg bot typing"><i></i><i></i><i></i></div>';ev('scrollChat()')}catch(e){}
    var q=ev('(S.quotes||{})['+JSON.stringify(id)+']||""');var at=app.__realAttach||[];app.__realAttach=[];ev('if(S.quotes)delete S.quotes['+JSON.stringify(id)+'];if(S.attachments)delete S.attachments['+JSON.stringify(id)+']');post({action:'send',botId:id,text:(q?'> '+q+'\\n\\n':'')+text,images:at.filter(function(a){return a.data&&a.data.indexOf('data:image')===0}).map(function(a){return a.data}),files:at.filter(function(a){return !(a.data&&a.data.indexOf('data:image')===0)})});
  };
  var origOpen=app.openBot;
  app.openBot=function(id){origOpen(id);post({action:'openThread',botId:id})};
  app.createGroup=function(){
    var draft=ev('S.groupDraft')||{};var members=draft.members||[];
    if(members.length<2){ev('toast("Pick at least two Bots")');return}
    post({action:'createGroup',name:draft.name||'',memberIds:members});
  };
  app.submitBot=function(editId){
    var cs=ev('createState')||{};
    if(!String(cs.name||'').trim())return;
    post({action:editId?'editBot':'createBot',botId:editId||null,name:String(cs.name).trim(),shape:cs.shape,color:cs.color,persona:cs.persona||''});
    ev('sheetState=null;render()');
  };
  app.deleteBot=function(id){post({action:'deleteBot',botId:id});ev('nav("home",{},true)')};
  app.makePrimary=function(id){post({action:'makePrimary',botId:id})};
  // No mock money: plans/checkout/gift go to the real pages.
  app.payNow=function(){post({action:'openReal',path:'/settings/plans?real=1'})};
  app.pay26=app.payNow;app.cancelSub=function(){post({action:'openReal',path:'/settings/plans?real=1'})};
  app.authorizeApp=function(key){ev('closeDialog&&closeDialog()');post({action:'connectApp',app:key})};
  app.disconnectApp=function(key){post({action:'disconnectApp',app:key})};
  app.redeemGift=function(){post({action:'openReal',path:'/settings/gift-cards?real=1'})};
  app.toggleConnect=function(key){if(ev('S.connected['+JSON.stringify(key)+']'))app.disconnectApp(key);else app.authorizeApp(key)};
  // Voice: the file's voice screen is the UI; parent starts the real
  // LiveKit call for this bot (same intent path as the old UI).
  var origVoiceNav=app.nav;
  app.nav=function(screen,params,replace){
    origVoiceNav(screen,params,replace);
    if(screen==='voice'&&params&&params.id)post({action:'voice',botId:params.id});
    if(screen==='search')post({action:'searchReady'});
    if(screen==='library'&&params&&params.id)post({action:'library',botId:params.id});
    if(screen==='skills'&&params&&params.id)post({action:'skills',botId:params.id});
    if(screen==='computer'&&params&&params.id){app.__realComputer={status:'checking',botId:params.id};post({action:'computer',botId:params.id})}
    if(['routines','earn','usage','vault','devices','deviceDetail','permissions','connect','search','passkeys','texting','autoTopup','manageUsage'].indexOf(screen)>=0)post({action:'refresh'});
  };
  app.endVoice=function(id){post({action:'voiceEnd',botId:id});ev('back()')};
  // --- Bot computer: honest screen over the real browser session ---
  // The file's scrComputer flips starting->live on a 1.6s timer and
  // draws a fake desktop with a fake Take-control toggle. Replace it:
  // only a verified live session (parent-checked) shows a screen, and
  // that screen is the real live view iframe.
  function escHtml(s){return String(s||'').replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  function computerScreen(p){
    var b={};try{b=ev('bot('+JSON.stringify(p&&p.id)+')')||{}}catch(e){}
    var st=app.__realComputer||{status:'checking'};
    if(st.botId&&p&&st.botId!==p.id)st={status:'checking'};
    var center='';
    if(st.status==='live'&&st.liveUrl&&st.liveUrl.indexOf('https://')===0){
      center='<iframe title="Bot computer live view" src="'+escHtml(st.liveUrl)+'" style="width:100%;height:62dvh;border:0;border-radius:14px;background:#111"></iframe>'
        +'<div class="compNote">Live screen — tap inside it to take control for passwords, 2FA and CAPTCHAs.'
        +(st.expiresAt?' Session ends '+escHtml(new Date(st.expiresAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}))+'.':'')+'</div>';
    }else if(st.status==='live'){
      center='<div style="font-size:17px">Your Bot\\'s browser is running</div><div class="compNote">A live view is not available for this session. Your Bot keeps working; approvals still appear in chat.</div>'
        +'<button class="compRetry" onclick="compRetry()">Check again</button>';
    }else if(st.status==='idle'){
      center='<div style="font-size:17px">No computer session is running</div><div class="compNote">It starts when your Bot uses its browser during a task — then the real live screen appears here.</div>'
        +'<button class="compRetry" onclick="compRetry()">Check again</button>';
    }else if(st.status==='unavailable'){
      center='<div style="font-size:17px">Computer status is unavailable</div><div class="compNote">We could not verify the session just now. Nothing is shown rather than a simulated screen.</div>'
        +'<button class="compRetry" onclick="compRetry()">Try again</button>';
    }else{
      center='<div class="spinner" style="margin:0 auto 18px"></div><div style="font-size:17px">Checking your Bot\\'s computer…</div>';
    }
    return '<div class="computer"><div class="compHead"><button class="darkCircle" aria-label="Back" onclick="back()"><svg width="11" height="18" viewBox="0 0 12 20" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"><path d="M10 2L2 10l8 8"/></svg></button>'
      +'<span style="flex:1;font-size:17px;font-weight:500">'+escHtml(b.name||'Bot')+'</span></div>'
      +'<div style="position:absolute;top:16%;left:16px;right:16px;text-align:center" id="compCenter16">'+center+'</div></div>';
  }
  app.scrComputer=computerScreen;
  try{var screens=ev('SCREENS');if(screens){screens.computer=computerScreen;
    // Bot's-computer settings: "Disk space: Normal" is invented; blank it.
    var origBotComputer=screens.botComputer;
    if(typeof origBotComputer==='function')screens.botComputer=function(p){return String(origBotComputer(p)).replace('>Normal<','>—<')};
  }}catch(e){}
  app.compRetry=function(){var id=ev('cur().params.id');app.__realComputer={status:'checking',botId:id};ev('render()');post({action:'computer',botId:id})};
  app.compPreviewState=function(){app.compRetry()};
  app.compToggleControl=function(){var f=app.document.querySelector('iframe[title="Bot computer live view"]');if(f){f.focus();ev('toast("You are in control — tap inside the live screen")')}else ev('toast("No live screen to control right now")')};

  // --- real wiring for every remaining preview control ---
  app.pickAttach=function(id){var inp=app.document.createElement('input');inp.type='file';inp.multiple=true;inp.onchange=function(){app.__realAttach=app.__realAttach||[];Array.prototype.forEach.call(inp.files,function(f){var r=new FileReader();r.onload=function(){app.__realAttach.push({name:f.name,mime:f.type,data:String(r.result)});ev('S.attachments=S.attachments||{};S.attachments['+JSON.stringify(id)+']=(S.attachments['+JSON.stringify(id)+']||[]).concat(['+JSON.stringify(f.name)+']);save();render()')};r.readAsDataURL(f)})};inp.click()};
  app.addAttach=function(x){app.pickAttach(ev('cur().params.id'))};
  app.setApproval=function(v){post({action:'approval',value:v,botId:ev('cur().params.id')});ev('S.approval=null;save();render();toast("Sent")')};
  app.toggleMsgPin19=function(id,i){var m=ev('thread('+JSON.stringify(id)+')['+i+']');if(m&&m.id)post({action:'pin',messageId:m.id,pinned:!ev('!!(S.msgPins&&S.msgPins['+JSON.stringify(id+':')+'+'+JSON.stringify(String(m.id))+'])')});else ev('toast("That message is not available")');ev('closeCxSheet19&&closeCxSheet19()')};
  app.createRoutine26=function(botId){var name=(app.document.querySelector('#routineName26')||{}).value||'';var when=(app.document.querySelector('#routineWhen26')||{}).value||'';if(!name.trim()){ev('toast("Name the routine first")');return}post({action:'routineCreate',botId:botId,name:name.trim(),when:when})};
  app.runRoutineNow=function(i){var r=ev('S.routines['+i+']');if(r)post({action:'routineRun',id:r.id,botId:r.botId,name:r.name})};
  app.deleteRoutine=function(i){var r=ev('S.routines['+i+']');if(r)post({action:'routineDelete',id:r.id})};
  app.confirmDeleteRoutine=app.deleteRoutine;
  app.saveGroupEdit26=function(){var d=ev('groupEditDraft26');if(d)post({action:'groupEdit',id:d.id,name:d.name,memberIds:d.members});ev('groupEditDraft26=null;back()')};
  app.deleteGroup26=function(id){post({action:'groupDelete',id:id});ev('nav("home",{},true)')};
  app.confirmDeleteGroup26=function(id){app.deleteGroup26(id)};
  app.groupInstructions26=function(id){var cur='';try{cur=(ev('S.bots')||[]).filter(function(b){return b.id===id})[0].instructions||''}catch(e){}app.__groupInstrId=id;if(app.dialog){app.dialog('<h3>Instructions</h3><div class="field"><label>How this group should work</label><textarea id="groupInstr" rows="4" maxlength="1000"></textarea></div><div class="btns"><button class="cancel" onclick="closeDialog()">Cancel</button><button class="cont" onclick="saveGroupInstructions26()\">Save</button></div>');var el=app.document.querySelector('#groupInstr');if(el)el.value=cur}else{var v=app.prompt('Group instructions',cur);if(v!=null)post({action:'groupInstructions',id:id,text:v})}};
  app.saveGroupInstructions26=function(id){id=id||app.__groupInstrId;var el=app.document.querySelector('#groupInstr');if(!el)return;post({action:'groupInstructions',id:id,text:el.value.trim()});ev('closeDialog()')};
  app.saveCustomSkill=function(id){var n=(app.document.querySelector('#csName')||{}).value||'',b=(app.document.querySelector('#csBody')||{}).value||'',w=(app.document.querySelector('#csWhen')||{}).value||'';post({action:'skillSave',botId:id,name:n,body:b,when:w});ev('skillEditor=null;render()')};
  app.toggleSkill18=function(id,i){var c=ev('(S.customSkills['+JSON.stringify(id)+']||[])['+i+']');if(c)post({action:'skillToggle',id:c.id})};
  app.deleteSkill18=function(id,i){var c=ev('(S.customSkills['+JSON.stringify(id)+']||[])['+i+']');if(c)post({action:'skillDelete',id:c.id})};
  app.saveSkillDesc18=function(id,i){var c=ev('(S.customSkills['+JSON.stringify(id)+']||[])['+i+']');var el=app.document.querySelector('#skillDescInput');if(c&&el)post({action:'skillDesc',id:c.id,text:el.value});ev('closeDialog();render()')};
  app.deleteFile26=function(botId,name){var f=(ev('S.library['+JSON.stringify(botId)+']')||[]).filter(function(x){return x[0]===name})[0];if(!f||!f[2]){ev('toast("This file cannot be deleted here")');return}if(app.showMenu)ev('showMenu(null,[{label:"Delete this file?",danger:true,fn:"closeMenu();finishDeleteFile26('+JSON.stringify(botId)+','+JSON.stringify(name)+')"} ,{label:"Cancel",fn:"closeMenu()"}],true)');else app.finishDeleteFile26(botId,name)};
  app.finishDeleteFile26=function(botId,name){var f=(ev('S.library['+JSON.stringify(botId)+']')||[]).filter(function(x){return x[0]===name})[0];if(!f||!f[2]){ev('toast("This file cannot be deleted here")');return}post({action:'fileDelete',id:f[2],botId:botId});ev('back()')};
  app.deleteVault26=function(id){if(!id){ev('toast("This vault item cannot be deleted here")');return}post({action:'vaultDelete',id:id})};
  app.deleteVaultItem=function(i){var x=ev('S.vaultItems['+i+']');if(!x||!x.id){ev('toast("This vault item cannot be deleted here")');return}post({action:'vaultDelete',id:x.id})};
  app.addVault26=function(){var name=app.prompt('Vault item name');if(!name)return;var detail=app.prompt('Detail (label only, no password)')||'';post({action:'vaultAdd',name:name,detail:detail})};
  app.addVaultDialog=app.addVault26;app.finishVault26=app.addVault26;
  app.finishAddVault=function(){var n=(app.document.querySelector('#vaultName')||{}).value||'';if(!n.trim()){ev('toast("Give it a name first")');return}var t=(app.document.querySelector('#vaultType')||{}).value||'contact';var d=(app.document.querySelector('#vaultDetail')||{}).value||'';post({action:'vaultAdd',name:n.trim(),detail:d.trim(),kind:t});ev('closeDialog()')};
  app.saveSecret=function(){var el=app.document.querySelector('#secretInput');var v=el?el.value.trim():'';if(!v){ev('toast("Paste a key first")');return}post({action:'vaultAdd',name:'API key',detail:'Saved key ••••'+v.slice(-4)})};
  app.signOutDevice=function(i){var d=ev('S.devices['+i+']');post({action:'deviceSignOut',index:i,id:d&&d.id||null,current:!!(d&&d.this)});};
  app.signOutOthers=function(){post({action:'deviceSignOutOthers'})};
  app.signOutDevice26=function(i){var d=ev('S.devices['+i+']');if(!d){ev('toast("That device is not available")');return}post({action:'deviceSignOut',index:i,id:d.id||null,current:!!d.this})};
  app.saveEditBot=function(id){var d=ev('editDraft')||{};var pe=app.document.querySelector('#persona26');var name=String(d.name||'').trim();if(!name){ev('toast("Give your Bot a name")');return}post({action:'editBotFull',botId:id,name:name,persona:pe?pe.value.trim():null,voice:d.voice||null,speed:d.speed||null,language:d.language||null});ev('editDraft=null;back()')};
  app.finishPermRule=function(kind){var el=app.document.querySelector('#permRuleText');var v=el?el.value.trim():'';if(!v){ev('toast("Describe the rule first")');return}post({action:'permRuleAdd',kind:kind,text:v});ev('closeDialog()')};
  app.removePermRule=function(kind,i){var r=ev('S.permRules['+JSON.stringify(kind)+']['+i+']');post({action:'permRuleRemove',kind:kind,text:r})};
  app.toolPermMenu=function(){ev('nav("connect")')};
  app.resetComputerConfirm=function(){if(app.confirm('Reset computer? Files and sign-ins stay.'))post({action:'computerReset'})};
  app.eraseComputerConfirm=function(){if(app.confirm('Erase computer permanently? Files, browser sign-ins and paired computers are deleted.'))post({action:'computerErase'})};
  app.computerAction26=app.resetComputerConfirm;
  // Passkeys: real WebAuthn in the parent frame, record stored server-side.
  app.addPasskeyDialog=function(){post({action:'passkeyAdd'})};
  app.finishAddPasskey=app.addPasskeyDialog;app.addPasskey26=app.addPasskeyDialog;
  app.deletePasskey=function(i){var k=ev('S.passkeys['+i+']');post({action:'passkeyDelete',id:k&&k.id})};
  // Texting: phone number is real (profiles.phone_e164, used for agent
  // calls); SMS/RCS and bot email have no provider — say so, never fake.
  app.linkPhoneDialog=function(){app.dialog('<h3>Link your phone</h3><p>Save your number so your Bots can call you. No text message is sent.</p><div class="field"><label>Phone number</label><input id="linkPhone" inputmode="tel" placeholder="+20 1xx xxx xxxx"></div><div class="btns"><button class="cancel" onclick="closeDialog()">Cancel</button><button class="cont" onclick="finishLinkPhone()">Save number</button></div>')};
  app.finishLinkPhone=function(){var el=app.document.querySelector('#linkPhone');var v=el?el.value.trim():'';if(v.replace(/\D/g,'').length<9){ev('toast("Enter your phone number")');return}post({action:'textingLink',phone:v});ev('closeDialog()')};
  app.unlinkPhone=function(){post({action:'textingUnlink'})};
  app.rcsDialog=function(){ev('toast("Texting by SMS/RCS is not available yet")')};
  app.botEmailDialog=function(){ev('toast("Bot email is not available yet")')};
  app.finishBotEmail=app.botEmailDialog;app.botEmail26=app.botEmailDialog;app.linkPhone26=app.linkPhoneDialog;app.finishLinkPhone26=function(){var el=app.document.querySelector('#phone26')||app.document.querySelector('#linkPhone');var v=el?el.value.trim():'';if(v.replace(/\D/g,'').length<9){ev('toast("Enter your phone number")');return}post({action:'textingLink',phone:v});ev('closeDialog()')};
  // Auto-review mode + auto top-up are inline onclick in the file;
  // intercept the taps and persist them for real in the parent.
  app.document.addEventListener('click',function(e){var t=e.target&&e.target.closest?e.target.closest('button'):null;if(!t)return;var label=(t.textContent||'');var scr=ev('cur().screen');
    if(scr==='permissions'&&/Auto-review/.test(label))post({action:'permMode',mode:'on'});
    if(scr==='permissions'&&/Run Everything/.test(label))post({action:'permMode',mode:'everything'});
    if(scr==='autoTopup'&&t.classList.contains('toggle'))post({action:'autoTopup',on:!ev('S.autoTopup'),amt:ev('S.autoTopupAmt')});
    if(scr==='autoTopup'&&/^\$\d+$/.test(label.trim()))post({action:'autoTopup',on:!!ev('S.autoTopup'),amt:label.trim()});
    if(t.id==='muteBtn')post({action:'voiceMute',muted:!ev('voiceMuted')});
  },true);
  app.copyRefLink26=function(){post({action:'referralLink'})};
  app.requestPayout26=function(){ev('toast("Payouts open after your first referral earning")')};
  app.regenRefCode=app.copyRefLink26;
  app.finishImportMemory=function(){var el=app.document.querySelector('#importText');var v=el?el.value.trim():'';if(!v)return;post({action:'memoryImport',text:v})};
  app.deleteAccount26=function(){if(app.confirm('Delete your account permanently? This cannot be undone.'))post({action:'deleteAccount'})};
  app.deleteAccountConfirm=app.deleteAccount26;
  app.sendFeedback=function(){var el=app.document.querySelector('#fbText');var v=el?el.value.trim():'';if(!v)return;post({action:'feedback',text:v})};
  app.endVoiceChat=function(id){app.endVoice(id)};app.minimizeVoice=function(){ev('back()')};
  // Record the actually-tapped message (data-lp="msg:<botId>:<index>")
  // and the long-press sheet target; Edit/Delete/Pin act on that message
  // only — never on the last message in the thread.
  function recordTap(el){try{var lp=el&&el.getAttribute&&el.getAttribute('data-lp');if(!lp||lp.indexOf('msg:')!==0)return;var rest=lp.slice(4);var cut=rest.lastIndexOf(':');var botId=rest.slice(0,cut),idx=+rest.slice(cut+1);var m=(ev('thread('+JSON.stringify(botId)+')')||[])[idx];if(m&&m.id)app.__tappedMsg={botId:botId,index:idx,id:m.id,text:m.text||'',from:m.from}}catch(e){}}
  ['pointerdown','contextmenu','click'].forEach(function(type){app.document.addEventListener(type,function(e){var el=e.target&&e.target.closest?e.target.closest('[data-lp^="msg:"]'):null;if(el)recordTap(el)},true)});
  if(typeof app.cxSheet19==='function'){var origCx=app.cxSheet19;app.cxSheet19=function(id,i){var m=(ev('thread('+JSON.stringify(id)+')')||[])[i];if(m&&m.id)app.__tappedMsg={botId:id,index:i,id:m.id,text:m.text||'',from:m.from};origCx(id,i);try{if(m&&m.from==='user'){var sheet=app.document.querySelector('.cxSheet19');if(sheet&&!sheet.querySelector('[data-ceyo-edit]')){var grp=app.document.createElement('div');grp.className='cxGroup19';grp.innerHTML='<button data-ceyo-edit="1">Edit</button><button data-ceyo-delete="1" style="color:#ff3b30">Delete</button>';sheet.appendChild(grp)}}}catch(e){}};app.showMsgMenu=app.cxSheet19}
  app.document.addEventListener('click',function(e){var t=e.target&&e.target.closest?e.target.closest('button'):null;if(!t)return;var label=(t.textContent||'').trim();var isEdit=t.hasAttribute('data-ceyo-edit')||label==='Edit';var isDelete=t.hasAttribute('data-ceyo-delete')||label==='Delete';if(!isEdit&&!isDelete&&label!=='Pin'&&label!=='Unpin')return;var tap=app.__tappedMsg;var curId=ev('cur().params.id');var m=tap&&(ev('thread('+JSON.stringify(tap.botId)+')')||[]).filter(function(x){return x.id===tap.id})[0];if(!tap||!m||tap.botId!==curId){ev('toast("Long-press the message first")');return}if(isEdit){if(m.from!=='user'){ev('toast("Only your own messages can be edited")');return}var v=app.prompt('Edit message',m.text);if(v&&v.trim())post({action:'msgEdit',messageId:m.id,text:v.trim(),botId:tap.botId});ev('closeCxSheet19&&closeCxSheet19()')}else if(isDelete){if(m.from!=='user'){ev('toast("Only your own messages can be deleted")');return}post({action:'msgDelete',messageId:m.id,botId:tap.botId});ev('closeCxSheet19&&closeCxSheet19()')}else{post({action:'pin',messageId:m.id,pinned:label==='Pin'});ev('closeCxSheet19&&closeCxSheet19()')}},true);
  // Sign out inside the file must really sign out, never mock-welcome.
  app.document.addEventListener('click',function(e){
    var t=e.target&&e.target.closest?e.target.closest('button,.row'):null;
    if(!t||!/sign out/i.test(t.textContent||''))return;
    var oc=t.getAttribute&&t.getAttribute('onclick')||'';
    var scr='';try{scr=ev('cur().screen')}catch(e2){}
    if(scr==='devices'||scr==='deviceDetail'||/signOutDevice|signOutOthers/.test(oc)||/sign out (this|other) device/i.test(t.textContent||''))return;
    e.preventDefault();e.stopPropagation();post({action:'signOut'})
  },true);
  // Initial screen stack is applied in applyData, once real bots exist.
  ready=true;post({action:'ready'});
  if(pending){applyData(pending);pending=null}
}
function openApp(){
  try{
    var onb=document.getElementById('onboarding');if(onb)onb.style.display='none';
    var su=document.getElementById('signup');if(!su)return;
    su.style.display='block';
    var d=su.contentDocument;if(!d)return;
    if(d.body)d.body.classList.add('appOpen');
    var frame=d.getElementById('appFrame');
    if(frame&&frame.contentWindow){app=frame.contentWindow;wire()}
  }catch(e){}
}
var iv=setInterval(function(){openApp();if(ready)clearInterval(iv)},250);
addEventListener('message',function(e){
  if(e.source!==parent)return;
  if(/^https?:$/.test(location.protocol)&&e.origin!==location.origin)return;
  var m=e.data;if(!m||!m.ceyoShellData)return;
  if(m.kind==='data'){if(ready)applyData(m.data);else pending=m.data}
  if(m.kind==='thread')applyThread(m.data);
  if(m.kind==='library'&&app)ev('S.library=Object.assign({},S.library,'+JSON.stringify(m.data||{})+');save();render()');
  if(m.kind==='toast'&&app)ev('toast('+JSON.stringify(String(m.data||''))+')');
  if(m.kind==='computer'&&app){app.__realComputer=m.data||{status:'unavailable'};ev('if(cur().screen==="computer")render()')}
  if(m.kind==='draft'&&app&&m.data)ev('S.drafts=S.drafts||{};if(!S.drafts['+JSON.stringify(String(m.data.botId))+'])S.drafts['+JSON.stringify(String(m.data.botId))+']='+JSON.stringify(String(m.data.text||''))+';save();render()');
});
})();</script>`;
}

type PreviewSettings = {
  passkeys?: Array<{ id: string; name: string; added: string; transports?: string[] }>;
  autoReview?: string; permRules?: { alwaysAsk: string[]; allow: string[] };
  autoTopup?: boolean; autoTopupAmt?: string; computerResetAt?: string;
};
async function loadPreviewSettings(userId: string): Promise<{ all: Record<string, unknown>; preview: PreviewSettings }> {
  const { data } = await (supabase as any).from("user_settings").select("notifications").eq("user_id", userId).maybeSingle();
  const all = data?.notifications && typeof data.notifications === "object" ? data.notifications : {};
  return { all, preview: (all.preview as PreviewSettings) || {} };
}
async function savePreviewSettings(userId: string, patch: Partial<PreviewSettings>) {
  const { all, preview } = await loadPreviewSettings(userId);
  const { error } = await (supabase as any).from("user_settings")
    .upsert({ user_id: userId, notifications: { ...all, preview: { ...preview, ...patch } }, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) throw new Error("Could not save. Please try again.");
}
const b64url = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (v: string) => Uint8Array.from(atob(v.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
/** Phone app UI sat too high (under the status bar): the preview file's
 *  headers only pad 14px and env(safe-area-inset-top) is 0 inside the
 *  nested srcDoc frame on Android. Measure the real inset in the parent
 *  and pass it into the bridge; native/standalone gets a status-bar floor. */
export function measureSafeInsets(): { top: number; bottom: number } {
  if (typeof window === "undefined") return { top: 0, bottom: 0 };
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;top:0;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);visibility:hidden";
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const envTop = parseFloat(cs.paddingTop) || 0;
  const envBottom = parseFloat(cs.paddingBottom) || 0;
  probe.remove();
  const native = !!(window as any).Capacitor?.isNativePlatform?.() || !!(window as any).MegsyAndroid;
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone;
  // env() is 0 inside the nested srcDoc frame on Android, so native gets a
  // floor on BOTH edges: status bar on top, gesture/home bar at the bottom
  // (the preview's .bottomBar/.composerWrap env() padding collapses there).
  return {
    top: Math.round(Math.max(envTop, native ? 28 : 0, standalone ? 14 : 0)),
    bottom: Math.round(Math.max(envBottom, native ? 18 : 0, standalone ? 14 : 0)),
  };
}
export function measureTopInset(): number { return measureSafeInsets().top; }

/** Deep-link params the route shell used to drop: app id/slug, library file,
 *  public username, and /?chat=bot:<id> (the documented chat URL). */
export function initialParamsFromLocation(pathname: string, search: string): { screen?: string; params: Record<string, string> } {
  const params: Record<string, string> = {};
  const app = pathname.match(/^\/settings\/apps\/(?:category\/)?([^/]+)/);
  if (app) params.id = decodeURIComponent(app[1]);
  const lib = pathname.match(/^\/library\/preview\/([^/]+)/);
  if (lib) params.id = decodeURIComponent(lib[1]);
  const pub = pathname.match(/^\/g\/([^/]+)/);
  if (pub) params.username = decodeURIComponent(pub[1]);
  const chat = new URLSearchParams(search).get("chat");
  if (chat?.startsWith("bot:") && chat.length > 4) return { screen: "chat", params: { id: chat.slice(4) } };
  return { params };
}

export default function PreviewShellPage({ initialScreen = "home" }: { initialScreen?: string }) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const sessionByBot = useRef(new Map<string, string>());
  const botsRef = useRef<ShellBot[]>([]);
  const loadSeq = useRef(0);
  const threadSeq = useRef(new Map<string, number>());

  useEffect(() => {
    let alive = true;
    const send = (kind: string, data: unknown) =>
      frameRef.current?.contentWindow?.postMessage({ ceyoShellData: true, kind, data }, window.location.origin);
    const toast = (t: string) => send("toast", t);
    const requireUser = async () => {
      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user) throw new Error("Sign in again");
      return data.user;
    };
    /** Run a user-scoped update/delete; success only if a row changed. */
    const checked = async (q: PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string) => {
      const { data, error } = await q;
      if (error) throw new Error(error.message || `Could not ${what}`);
      if (!Array.isArray(data) || data.length === 0) throw new Error(`Nothing was ${what} — it may already be gone`);
    };

    async function loadData() {
      const seq = ++loadSeq.current;
      const [{ agents }, groups, { sessions }] = await Promise.all([
        agentApi.bootstrap(), agentApi.groups().catch(() => []), agentApi.sessions().catch(() => ({ sessions: [] })),
      ]);
      const latest = new Map<string, { title: string; at?: string }>();
      for (const s of sessions) { const k = (s as { groupId?: string }).groupId || s.agentId; if (k && !latest.has(k)) latest.set(k, { title: s.title, at: s.updatedAt }); }
      const bots: ShellBot[] = agents.map((a, i) => ({
        id: a.id, name: a.name, description: a.description, prompt: a.prompt, persona: a.prompt || "",
        shape: a.look?.shape && SHAPES.includes(a.look.shape) ? a.look.shape : SHAPES[i % SHAPES.length], agentColor: a.color,
        color: a.look?.hex || (a.isDefault ? "#000000" : "#9159fe"),
        primary: a.isDefault, time: relTime(latest.get(a.id)?.at),
        preview: latest.get(a.id)?.title || a.description || "", unread: 0, state: "idle",
      }));
      if (bots.length && !bots.some((b) => b.primary)) bots[0].primary = true;
      for (const g of groups as Array<{ id: string; name: string; memberIds: string[]; description?: string }>) {
        bots.push({ id: g.id, name: g.name, shape: "puff", color: "#1084fe", time: relTime(latest.get(g.id)?.at), preview: latest.get(g.id)?.title || "Group chat",
          unread: 0, state: "idle", group: true, members: g.memberIds, instructions: g.description || "" });
      }
      // agentApi.groups() does not return description; read it owner-scoped.
      if (groups.length) {
        const { data: gRows } = await (supabase as any).from("bot_groups").select("id,description").in("id", bots.filter((b) => b.group).map((b) => b.id));
        for (const r of (gRows || []) as Array<{ id: string; description?: string }>) {
          const b = bots.find((x) => x.id === r.id); if (b) b.instructions = r.description || "";
        }
      }
      botsRef.current = bots;
      const { data: userData } = await supabase.auth.getUser();
      const email = userData.user?.email || "";
      let initials = "C";
      if (userData.user) {
        const { data: prof } = await supabase.from("profiles").select("display_name").eq("id", userData.user.id).maybeSingle();
        const name = (prof as { display_name?: string } | null)?.display_name || email;
        initials = name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "C";
      }
      let routines: unknown[] = [];
      if (userData.user) {
        const { data, error: rErr } = await supabase.from("agent_routines")
          .select("id,title,goal,active,next_run_at,interval_hours,conversation_id")
          .eq("user_id", userData.user.id).order("next_run_at").limit(100);
        if (rErr) throw rErr;
        const convBot = new Map<string, string>();
        const convIds = [...new Set((data || []).map((r: any) => r.conversation_id).filter(Boolean))];
        if (convIds.length) {
          const { data: convs } = await supabase.from("conversations").select("id,bot_id,group_id").eq("user_id", userData.user.id).in("id", convIds);
          for (const c of (convs || []) as any[]) convBot.set(c.id, c.group_id || c.bot_id || "");
        }
        routines = (data || []).map((r: Record<string, unknown>) => ({
          id: r.id, name: r.title || r.goal || "Routine", on: !!r.active,
          botId: convBot.get(String(r.conversation_id)) || "",
          when: r.interval_hours === 1 ? "Every hour" : r.interval_hours === 168 ? "Every Monday · 9:00 AM" : "Every day",
          sub: r.next_run_at ? `Next ${new Date(String(r.next_run_at)).toLocaleString()}` : "",
        }));
      }
      
      let vaultItems: unknown[] = [], memories: unknown[] = [], customSkills: Record<string, unknown[]> = {}, connected: Record<string, boolean> = {};
      if (userData.user) {
        const [v, mem, sk] = await Promise.all([
          supabase.from("vault_items").select("id,kind,title,detail").eq("user_id", userData.user.id).limit(100),
          supabase.from("agent_memories").select("id,content").eq("user_id", userData.user.id).order("created_at",{ascending:false}).limit(100),
          supabase.from("bot_skills").select("id,bot_id,name,description,instructions,enabled").eq("user_id", userData.user.id).limit(200),
        ]);
        if (v.error || mem.error || sk.error) throw (v.error || mem.error || sk.error);
        vaultItems = (v.data||[]).map((x:any)=>({id:x.id,type:x.kind||"Contact info",title:x.title||x.kind,name:x.title||x.kind,sub:x.detail||x.kind,detail:x.detail||""}));
        memories = (mem.data||[]).map((x:any)=>({id:x.id,text:x.content}));
        for (const x of (sk.data||[]) as any[]) (customSkills[x.bot_id]=customSkills[x.bot_id]||[]).push({id:x.id,name:x.name,when:x.description||"",body:x.instructions||"",on:x.enabled!==false});
        try { const { integrationAccounts } = await import("@/lib/ceyo/integrations.functions"); const accts:any = await (integrationAccounts as any)({data:{}}); for (const a of (accts?.accounts||accts||[])) connected[String(a.toolkit||a.slug||a.name||"").toLowerCase().replace(/\s/g,"")]=true; } catch {}
      }
      let devices: unknown[] = [{ name: navigator.userAgent.includes("Android") ? "Android" : "This device", sub: "Current session", this: true }];
      let extra: Record<string, unknown> = {};
      if (userData.user) {
        try {
          const { listDeviceSessions, deviceLabel } = await import("@/pages/ceyo/deviceSessions");
          const rows = await listDeviceSessions();
          if (rows.length) devices = rows.map((r) => ({ id: r.id, name: deviceLabel(r.user_agent), this: !!r.is_current,
            sub: `${r.is_current ? "This device" : "Signed in"}${r.last_active_at ? ` · Last active ${new Date(r.last_active_at).toLocaleString()}` : ""}` }));
        } catch { /* RPC unavailable: current-device row above stays honest */ }
        try {
          const { preview } = await loadPreviewSettings(userData.user.id);
          const { data: prof } = await supabase.from("profiles").select("phone_e164").eq("id", userData.user.id).maybeSingle();
          const phone = (prof as { phone_e164?: string } | null)?.phone_e164 || "";
          extra = {
            passkeys: (preview.passkeys || []).map((k) => ({ id: k.id, name: k.name, added: k.added })),
            texting: { linked: !!phone, phone, email: "" },
            autoReview: preview.autoReview || "on",
            permRules: preview.permRules || { alwaysAsk: [], allow: [] },
            autoTopup: !!preview.autoTopup, autoTopupAmt: preview.autoTopupAmt || "$10",
            computerResetAt: preview.computerResetAt || "",
          };
        } catch { /* settings unreadable: defaults, nothing invented */ }
        try {
          const { getUsageStatus } = await import("@/lib/ceyo/usage.functions");
          const u: any = await (getUsageStatus as any)();
          extra.usage = { plan: u.plan, pct: u.tokenLimit > 0 ? (u.tokensToday / u.tokenLimit) * 100 : 0, voiceMinutes: u.voiceMinutesToday ?? 0 };
        } catch { /* usage unavailable: preview number replaced only with real data */ }
      }
      let library: Record<string, string[][]> = {};
      for (const b of bots) library[b.id] = [];
      if (userData.user) {
        const { data: docs, error: dErr } = await supabase.from("agent_documents")
          .select("id,name,created_at,bot_id").eq("user_id", userData.user.id).order("created_at", { ascending: false }).limit(200);
        if (dErr) throw dErr;
        for (const d of (docs || []) as Array<Record<string, unknown>>) {
          const key = String(d.bot_id || bots.find((b) => b.primary)?.id || "");
          if (key) (library[key] = library[key] || []).push([String(d.name || "file"), new Date(String(d.created_at)).toLocaleDateString(), String(d.id)]);
        }
      }
      let earn: { earned: number; signups: number; paid: number; code?: string } = { earned: 0, signups: 0, paid: 0 };
      if (userData.user) {
        try {
          const { data: summary } = await (supabase as any).rpc("my_referral_summary");
          if (summary && typeof summary.signups === "number") earn = {
            signups: summary.signups, paid: summary.paid || 0,
            earned: Array.isArray(summary.earnings) ? summary.earnings.reduce((n: number, e: any) => n + (Number(e?.share) || 0), 0) : 0,
            code: typeof summary.code === "string" ? summary.code : undefined,
          };
        } catch { /* earn stays zeroed rather than invented */ }
      }
      // A slower earlier loadData must not overwrite a newer one (e.g. a
      // refresh started before a bot delete resurrecting the deleted bot).
      if (alive && seq === loadSeq.current) send("data", { bots, routines, connected, library, initials, vaultItems, memories, customSkills, devices, earn, ownerId: userData.user?.id || "", ...extra });
    }

    async function loadThread(botId: string) {
      const tSeq = (threadSeq.current.get(botId) || 0) + 1;
      threadSeq.current.set(botId, tSeq);
      const bot = botsRef.current.find((b) => b.id === botId);
      let sessionId = sessionByBot.current.get(botId);
      if (!sessionId) {
        if (bot?.group) {
          const { sessions } = await agentApi.sessions();
          sessionId = sessions.find((s) => (s as { groupId?: string }).groupId === botId)?.id;
          if (!sessionId) {
            // Older groups may predate the welcome conversation; create the
            // group conversation itself (same shape saveGroup creates).
            const u = await requireUser();
            const { data, error } = await (supabase as any).from("conversations")
              .insert({ user_id: u.id, group_id: botId, bot_id: bot.members?.[0] || null, title: bot.name })
              .select("id").single();
            if (error) throw error;
            sessionId = data.id;
          }
        } else {
          sessionId = (await agentApi.openBotThread(botId)).session.id;
        }
        sessionByBot.current.set(botId, sessionId);
      }
      const { events } = await agentApi.events(sessionId, { botIdHint: bot?.group ? undefined : botId });
      const messages = shellMessagesFromEvents(events as Array<Record<string, unknown>>);
      if (alive && threadSeq.current.get(botId) === tSeq) send("thread", { botId, messages });
      return messages;
    }

    const onMessage = async (e: MessageEvent) => {
      if (e.source !== frameRef.current?.contentWindow) return;
      if (e.origin !== window.location.origin && e.origin !== "null") return;
      const m = e.data as Record<string, unknown> | null;
      if (!m?.ceyoShell) return;
      try {
        switch (m.action) {
          case "ready": {
            // One retry: a transient bootstrap failure left an empty shell
            // that looked like all the user's work was gone.
            await loadData().catch(async () => { await new Promise((r) => setTimeout(r, 1500)); await loadData(); });
            const chatBot = initialParamsFromLocation(window.location.pathname, window.location.search).params.id;
            if (window.location.search.includes("chat=bot") && chatBot) await loadThread(chatBot).catch(() => {});
            break;
          }
          case "openThread": await loadThread(String(m.botId)); break;
          case "send": {
            const botId = String(m.botId);
            if (!sessionByBot.current.has(botId)) await loadThread(botId).catch(() => {});
            const sessionId = sessionByBot.current.get(botId);
            if (!sessionId) { toast("Couldn't open this chat"); break; }
            
            try {
            for (const f of ((m.files as Array<Record<string,unknown>>)||[])) {
              const u = await requireUser();
              const { error } = await supabase.from("agent_documents").insert({ user_id: u.id, bot_id: botsRef.current.some((b) => b.id === botId && !b.group) ? botId : null, name: String(f.name||"file"), mime: String(f.mime||"application/octet-stream"), content: String(f.data||"") });
              if (error) throw new Error(`Could not save ${String(f.name || "file")}`);
            }
            const sentAt = Date.now();
            await agentApi.send(sessionId, String(m.text || ""), (m.images as string[])||[]);
            // agentApi.send resolves on insert; the reply streams
            // server-side and is saved async. Poll the thread until a
            // bot message newer than this send is persisted (cap ~3min
            // for long tool turns), instead of stopping at 35s.
            void (async () => {
              for (const delay of [3000, 2000, 3000, 4000, 6000, 7000, 10000, 15000, 20000, 25000, 30000, 35000]) {
                await new Promise((r) => setTimeout(r, delay));
                if (!alive) return;
                const msgs = await loadThread(botId).catch(() => null);
                if (msgs?.some((x) => x.from === "bot" && (x.ts || 0) >= sentAt - 5000)) return;
              }
            })();
            } catch (err) {
              // Draft was cleared optimistically in the shell; give the
              // text back instead of losing the user's work on a failure.
              send("draft", { botId, text: String(m.text || "") });
              throw err;
            }
            break;
          }
          case "createBot": {
            const { agent } = await agentApi.createAgent({
              name: String(m.name), description: String(m.persona || ""), prompt: String(m.persona || ""),
              color: agentColorForPreviewHex(String(m.color || "")) as never, look: { shape: String(m.shape || "circle"), hex: String(m.color || "#ff309b") },
            });
            await loadData(); toast("Bot created");
            void agent; break;
          }
          case "editBot": case "editBotFull": {
            const cur = botsRef.current.find((b) => b.id === m.botId);
            if (!cur || cur.group) { toast("That Bot is not available"); break; }
            const persona = typeof m.persona === "string" && m.persona.trim() ? m.persona.trim() : null;
            await agentApi.updateAgent(String(m.botId), {
              name: String(m.name || cur.name), description: cur.description || "",
              // Empty persona in the avatar sheet means "unchanged", never wipe the prompt.
              prompt: persona ?? cur.prompt ?? "",
              color: (m.color ? agentColorForPreviewHex(String(m.color)) : cur.agentColor || "aurora") as never,
              look: { shape: String(m.shape || cur.shape || "circle"), hex: String(m.color || cur.color || "#ff309b") },
            });
            await loadData(); toast("Saved"); break;
          }
          case "deleteBot": {
            const victim = botsRef.current.find((b) => b.id === m.botId && !b.group);
            if (!victim) { toast("That Bot is not available"); break; }
            await agentApi.deleteAgent(victim.id);
            sessionByBot.current.delete(victim.id);
            if (victim.primary) {
              const next = botsRef.current.find((b) => !b.group && b.id !== victim.id);
              // Promote for real; loadData's local bots[0].primary fallback
              // alone left profiles.primary_bot_id pointing at a deleted bot.
              if (next) await agentApi.makePrimary(next.id).catch(() => {});
            }
            await loadData(); toast("Bot deleted"); break;
          }
          case "makePrimary": {
            const target = botsRef.current.find((b) => b.id === m.botId && !b.group);
            if (!target) { toast("That Bot is not available"); break; }
            await agentApi.makePrimary(target.id); await loadData(); toast("Primary Bot updated"); break;
          }
          case "createGroup": {
            const members = ((m.memberIds as string[]) || []).filter((id) => botsRef.current.some((b) => b.id === id && !b.group));
            if (members.length < 2) { toast("Pick at least two Bots"); break; }
            await agentApi.saveGroup({ name: String(m.name || "Group"), coordinatorId: members[0], memberIds: members, category: "" });
            await loadData(); toast("Group created"); break;
          }
          case "voice": {
            // Real LiveKit call via CallHost's invoke event (primary bot).
            { const vb = botsRef.current.find((b) => b.id === m.botId);
              if (!vb || vb.group) { toast("Voice calls need a single Bot, not a group"); break; }
              if (vb.primary) localStorage.setItem("ceyo_primary_bot", JSON.stringify({ id: vb.id, name: vb.name, isDefault: true }));
              window.dispatchEvent(new CustomEvent("ceyo-voice-invoke", { detail: { invokedAt: Date.now(), botId: vb.id } })); }
            break;
          }
          case "library": {
            const u = await requireUser();
            const { data: docs, error } = await supabase.from("agent_documents").select("id,name,created_at,bot_id")
              .eq("user_id", u.id).eq("bot_id", String(m.botId)).order("created_at",{ascending:false}).limit(100);
            if (error) throw error;
            send("library", { [String(m.botId)]: ((docs||[]) as Array<Record<string,unknown>>).map((d) =>
              [String(d.name||"file"), new Date(String(d.created_at)).toLocaleDateString(), String(d.id)]) });
            break;
          }
          case "skills": {
            const u = await requireUser();
            const { data: skills, error } = await supabase.from("bot_skills").select("id,name,description,instructions,enabled")
              .eq("user_id", u.id).eq("bot_id",String(m.botId)).limit(100);
            if (error) throw error;
            await loadData();
            toast(skills?.length?`${skills.length} custom skill(s) on this bot`:"No custom skills yet");
            break;
          }

          case "computer": {
            const botId = String(m.botId || "");
            const bot = botsRef.current.find((b) => b.id === botId);
            if (!bot || bot.group) { send("computer", { status: "unavailable", botId }); break; }
            try {
              const { data: sess } = await supabase.auth.getSession();
              const token = sess.session?.access_token;
              if (!token) throw new Error("Sign in again");
              const res = await fetch("/api/bot-profile", {
                method: "POST",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                body: JSON.stringify({ botId }),
                signal: AbortSignal.timeout(8000),
              });
              if (!res.ok) throw new Error("unavailable");
              const json = await res.json().catch(() => null);
              const c = json?.computer;
              if (c && typeof c.live === "boolean") {
                send("computer", { status: c.live ? "live" : "idle", botId,
                  liveUrl: c.live && typeof c.liveUrl === "string" && c.liveUrl.startsWith("https://") ? c.liveUrl : undefined,
                  expiresAt: typeof c.expiresAt === "string" ? c.expiresAt : undefined });
              } else if (Array.isArray(json?.browserSession)) {
                send("computer", { status: json.browserSession.length ? "live" : "idle", botId });
              } else send("computer", { status: "unavailable", botId });
            } catch { send("computer", { status: "unavailable", botId }); }
            break;
          }
          case "refresh": await loadData(); break;
          case "approval": { const botId=String(m.botId||botsRef.current.find(b=>b.primary)?.id||""); let sent=false; if(botId){ if(!sessionByBot.current.has(botId)) await loadThread(botId).catch(()=>{}); const sid=sessionByBot.current.get(botId); if(sid){ await agentApi.sendInternal(sid, m.value==="deny"?"I deny this action. Do not proceed.":m.value==="always"?"I approve this and similar actions in future.":"I approve this action once. Proceed."); sent=true; } } toast(sent?"Approval sent":"Could not send the approval — open the chat and try again"); break; }
          case "pin": await agentApi.setMessagePinned(String(m.messageId), m.pinned !== false); toast(m.pinned === false ? "Unpinned" : "Pinned"); break;
          case "msgEdit": await agentApi.editMessage(String(m.messageId), String(m.text)); await loadThread(String(m.botId)); break;
          case "msgDelete": await agentApi.deleteMessage(String(m.messageId)); await loadThread(String(m.botId)); break;
          case "groupEdit": { const g=botsRef.current.find(b=>b.id===m.id); const members=(m.memberIds as string[])||[]; if(members.length<2){toast("Pick at least two Bots");break;} await agentApi.saveGroup({id:String(m.id),name:String(m.name||g?.name||"Group"),coordinatorId:members[0],memberIds:members,category:""});
            if (g?.instructions) { const u=await requireUser(); await checked((supabase as any).from("bot_groups").update({description:g.instructions}).eq("id",String(m.id)).eq("owner_id",u.id).select("id"), "saved"); }
            await loadData(); toast("Group saved"); break; }
          case "groupDelete": await agentApi.deleteGroup(String(m.id)); await loadData(); toast("Group deleted"); break;
          case "groupInstructions": {
            // Stored on the group itself — never overwrites a member Bot's prompt.
            const u = await requireUser();
            await checked((supabase as any).from("bot_groups").update({ description: String(m.text || "").slice(0, 1000) })
              .eq("id", String(m.id)).eq("owner_id", u.id).select("id"), "saved");
            await loadData(); toast("Instructions saved"); break; }
          case "routineCreate": {
            const u = await requireUser();
            const botId = String(m.botId || botsRef.current.find((b) => b.primary)?.id || "");
            const bot = botsRef.current.find((b) => b.id === botId);
            if (!bot) { toast("Pick a Bot for this routine"); break; }
            if (!sessionByBot.current.has(botId)) await loadThread(botId).catch(() => {});
            const conversationId = sessionByBot.current.get(botId);
            if (!conversationId) throw new Error("Could not open this Bot's chat for the routine");
            const sched = routineSchedule(String(m.when || ""));
            const { error } = await supabase.from("agent_routines").insert({
              user_id: u.id, conversation_id: conversationId, title: String(m.name).slice(0, 80),
              goal: String(m.name), active: true, interval_hours: sched.intervalHours, next_run_at: sched.nextRunAt,
            } as never);
            if (error) throw error;
            await loadData(); toast("Routine added"); break; }
          case "routineRun": { const botId=String(m.botId||botsRef.current.find(b=>b.primary)?.id||""); let started=false; if(botId){ if(!sessionByBot.current.has(botId)) await loadThread(botId).catch(()=>{}); const sid=sessionByBot.current.get(botId); if(sid){ await agentApi.send(sid,`Run this routine now: ${String(m.name||"")}`); started=true; } } toast(started?"Routine started":"Could not start the routine — open the Bot chat and try again"); break; }
          case "routineDelete": { const u=await requireUser(); await checked(supabase.from("agent_routines").delete().eq("id",String(m.id)).eq("user_id",u.id).select("id"), "deleted"); await loadData(); toast("Routine deleted"); break; }
          case "skillSave": { const u=await requireUser(); if(!String(m.name||"").trim()){toast("Name the skill first");break;} const {error}=await supabase.from("bot_skills").insert({user_id:u.id,bot_id:String(m.botId),name:String(m.name).trim(),description:String(m.when||""),instructions:String(m.body||""),enabled:true}); if(error) throw error; await loadData(); toast("Skill saved"); break; }
          case "skillToggle": { const u=await requireUser(); const {data,error}=await supabase.from("bot_skills").select("enabled").eq("id",String(m.id)).eq("user_id",u.id).maybeSingle(); if(error) throw error; if(!data) throw new Error("Skill not found"); await checked(supabase.from("bot_skills").update({enabled:!(data as any).enabled}).eq("id",String(m.id)).eq("user_id",u.id).select("id"), "updated"); await loadData(); break; }
          case "skillDelete": { const u=await requireUser(); await checked(supabase.from("bot_skills").delete().eq("id",String(m.id)).eq("user_id",u.id).select("id"), "deleted"); await loadData(); toast("Skill deleted"); break; }
          case "skillDesc": { const u=await requireUser(); await checked(supabase.from("bot_skills").update({description:String(m.text||"")}).eq("id",String(m.id)).eq("user_id",u.id).select("id"), "saved"); await loadData(); toast("Saved"); break; }
          case "fileDelete": { const u=await requireUser(); await checked(supabase.from("agent_documents").delete().eq("id",String(m.id)).eq("user_id",u.id).select("id"), "deleted");
            if (m.botId) { const { data: docs } = await supabase.from("agent_documents").select("id,name,created_at").eq("user_id",u.id).eq("bot_id",String(m.botId)).order("created_at",{ascending:false}).limit(100);
              send("library", { [String(m.botId)]: ((docs||[]) as any[]).map((d) => [String(d.name||"file"), new Date(String(d.created_at)).toLocaleDateString(), String(d.id)]) }); }
            toast("File deleted"); break; }
          case "vaultDelete": { const u=await requireUser(); await checked(supabase.from("vault_items").delete().eq("id",String(m.id)).eq("user_id",u.id).select("id"), "deleted"); await loadData(); toast("Vault item deleted"); break; }
          case "voiceEnd": window.dispatchEvent(new CustomEvent("ceyo-voice-end")); break;
          case "voiceMute": window.dispatchEvent(new CustomEvent("ceyo-voice-mute", { detail: { muted: !!m.muted } })); break;
          case "connectApp": {
            const { integrationConnect } = await import("@/lib/ceyo/integrations.functions");
            const r: any = await (integrationConnect as any)({ data: { app: String(m.app) } });
            if (r?.url) window.location.assign(r.url);
            else toast("This app needs its own developer credentials — not connectable here yet");
            break;
          }
          case "disconnectApp": {
            const { integrationAccounts, integrationDisconnect } = await import("@/lib/ceyo/integrations.functions");
            const accts: any = await (integrationAccounts as any)({ data: {} });
            const slug = String(m.app).toLowerCase().replace(/\s/g, "");
            const acct = (accts?.accounts || []).find((a: any) => String(a.toolkit || a.slug || a.name || "").toLowerCase().replace(/\s/g, "") === slug);
            if (!acct?.id) { toast("No connected account found for this app"); break; }
            await (integrationDisconnect as any)({ data: { accountId: String(acct.id) } });
            await loadData(); toast("Disconnected"); break;
          }
          case "vaultAdd": {
            const { data: u } = await supabase.auth.getUser();
            if (!u.user) throw new Error("Sign in again");
            const { error } = await (supabase as any).from("vault_items").insert({ user_id: u.user.id, kind: String(m.kind || "Contact info").slice(0, 40), title: String(m.name).slice(0, 100), detail: String(m.detail || "").slice(0, 160) });
            if (error) throw error;
            await loadData(); toast("Saved to vault"); break;
          }
          case "memoryImport": {
            const u = await requireUser();
            const { error } = await (supabase as any).from("agent_memories").insert({ user_id: u.id, content: String(m.text).slice(0, 8000) });
            if (error) throw error;
            await loadData(); toast("Memory imported"); break;
          }
          case "feedback": {
            const u = await requireUser();
            const { error } = await (supabase as any).from("agent_documents").insert({ user_id: u.id, name: "Feedback", mime: "text/plain", content: String(m.text).slice(0, 4000) });
            if (error) throw error;
            toast("Feedback sent. Thank you"); break;
          }
          case "referralLink": {
            // Real owner-bound code (same RPC as CeyoSettings Referrals);
            // the old ceyo.si/r/<uid8> link matched no route and no code.
            const { data: summary, error } = await (supabase as any).rpc("my_referral_summary");
            if (error || !summary?.code) throw new Error("Referral link is not available yet");
            const link = `${window.location.origin}/auth?mode=signup&ref=${summary.code}`;
            try { await navigator.clipboard.writeText(link); toast("Referral link copied"); }
            catch { toast(`Copy your referral link: ${link}`); }
            break;
          }
          case "deleteAccount": window.location.assign("/settings/delete-account?real=1"); break;
          case "deviceSignOutOthers": {
            const { revokeOtherDeviceSessions } = await import("@/pages/ceyo/deviceSessions");
            await revokeOtherDeviceSessions(); await loadData(); toast("Other devices signed out"); break;
          }
          case "deviceSignOut": {
            if (m.current) { const { signOutEverywhere } = await import("@/lib/signOutEverywhere"); await signOutEverywhere("/auth?mode=signup"); }
            else {
              const { revokeOtherDeviceSessions } = await import("@/pages/ceyo/deviceSessions");
              await revokeOtherDeviceSessions(); await loadData();
              toast("Signed out other devices (per-device sign-out is not available)");
            }
            break;
          }
          case "passkeyAdd": {
            const { data: u } = await supabase.auth.getUser();
            if (!u.user || !window.PublicKeyCredential) throw new Error("Passkeys are not available on this device");
            const cred = (await navigator.credentials.create({ publicKey: {
              challenge: crypto.getRandomValues(new Uint8Array(32)),
              rp: { name: "Ceyo", id: location.hostname },
              user: { id: new TextEncoder().encode(u.user.id), name: u.user.email || "ceyo", displayName: u.user.email || "Ceyo" },
              pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
              authenticatorSelection: { residentKey: "preferred", userVerification: "preferred" },
              attestation: "none", timeout: 60_000,
            } })) as PublicKeyCredential | null;
            if (!cred) throw new Error("Passkey creation was cancelled");
            const { preview } = await loadPreviewSettings(u.user.id);
            const entry = { id: b64url(cred.rawId), name: navigator.userAgent.includes("Android") ? "Android device" : "This device",
              added: new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
              transports: (cred.response as AuthenticatorAttestationResponse).getTransports?.() || [] };
            await savePreviewSettings(u.user.id, { passkeys: [...(preview.passkeys || []).filter((k) => k.id !== entry.id), entry] });
            await loadData(); toast("Passkey added"); break;
          }
          case "passkeyDelete": {
            const { data: u } = await supabase.auth.getUser();
            if (!u.user) throw new Error("Sign in again");
            const { preview } = await loadPreviewSettings(u.user.id);
            await savePreviewSettings(u.user.id, { passkeys: (preview.passkeys || []).filter((k) => k.id !== String(m.id)) });
            await loadData(); toast("Passkey removed from Ceyo"); break;
          }
          case "textingLink": {
            const { normalizeE164 } = await import("@/lib/phone/phoneRules");
            const value = normalizeE164(String(m.phone));
            if (!value) throw new Error("Use international format, e.g. +20 101 234 5678");
            const u = await requireUser();
            const { error } = await supabase.from("profiles").update({ phone_e164: value } as never).eq("id", u.id);
            if (error) throw error;
            await loadData(); toast("Phone number saved — your Bots can call you"); break;
          }
          case "textingUnlink": {
            const u = await requireUser();
            const { error } = await supabase.from("profiles").update({ phone_e164: null } as never).eq("id", u.id);
            if (error) throw error;
            await loadData(); toast("Phone number removed"); break;
          }
          case "permMode": {
            const { data: u } = await supabase.auth.getUser();
            if (!u.user) throw new Error("Sign in again");
            await savePreviewSettings(u.user.id, { autoReview: String(m.mode) });
            toast(m.mode === "on" ? "Auto-review on — sensitive actions still ask you" : "Saved — sensitive actions still ask you");
            break;
          }
          case "permRuleAdd": case "permRuleRemove": {
            const { data: u } = await supabase.auth.getUser();
            if (!u.user) throw new Error("Sign in again");
            const { preview } = await loadPreviewSettings(u.user.id);
            const rules = preview.permRules || { alwaysAsk: [], allow: [] };
            const kind = m.kind === "allow" ? "allow" : "alwaysAsk";
            const text = String(m.text || "").trim();
            rules[kind] = m.action === "permRuleAdd"
              ? [...new Set([...rules[kind], text])].filter(Boolean)
              : rules[kind].filter((r) => r !== text);
            await savePreviewSettings(u.user.id, { permRules: rules });
            await loadData(); toast("Rule saved"); break;
          }
          case "autoTopup": {
            const { data: u } = await supabase.auth.getUser();
            if (!u.user) throw new Error("Sign in again");
            await savePreviewSettings(u.user.id, { autoTopup: !!m.on, autoTopupAmt: String(m.amt || "$10") });
            toast(m.on ? "Auto top-up preference saved — no charge until credits launch" : "Auto top-up off");
            break;
          }
          case "computerReset": {
            const { data: u } = await supabase.auth.getUser();
            if (!u.user) throw new Error("Sign in again");
            const { error } = await (supabase as any).from("agent_browser_contexts")
              .update({ session_id: null, session_key_id: null, session_provider: null, session_connect_url: null, session_live_url: null, session_expires_at: null, lease_until: null })
              .eq("user_id", u.user.id);
            if (error) throw error;
            await savePreviewSettings(u.user.id, { computerResetAt: new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" }) });
            await loadData(); toast("Computer reset — files and sign-ins kept"); break;
          }
          case "computerErase": {
            const { data: u } = await supabase.auth.getUser();
            if (!u.user) throw new Error("Sign in again");
            // Step-up: if a passkey is registered, erasing requires it.
            const { preview } = await loadPreviewSettings(u.user.id);
            if (preview.passkeys?.length && window.PublicKeyCredential) {
              const assertion = await navigator.credentials.get({ publicKey: {
                challenge: crypto.getRandomValues(new Uint8Array(32)), rpId: location.hostname,
                allowCredentials: preview.passkeys.map((k) => ({ type: "public-key" as const, id: fromB64url(k.id) })),
                userVerification: "preferred", timeout: 60_000,
              } });
              if (!assertion) throw new Error("Passkey confirmation cancelled — nothing erased");
            }
            const db = supabase as any;
            const contexts = await db.from("agent_browser_contexts").delete().eq("user_id", u.user.id).select("id");
            if (contexts.error) throw contexts.error;
            const docs = await db.from("agent_documents").delete().eq("user_id", u.user.id).select("id");
            if (docs.error) throw docs.error;
            let revoked = 0;
            try {
              const { desktopListDevices, desktopRevokeDevice } = await import("@/lib/ceyo/desktop.functions");
              for (const d of (await desktopListDevices()).devices as Array<{ id: string }>) {
                await desktopRevokeDevice({ data: { deviceId: d.id } }); revoked++;
              }
            } catch { /* no paired computers / desktop tables pending */ }
            await loadData();
            toast(`Computer erased: ${contexts.data?.length || 0} browser profile(s), ${docs.data?.length || 0} file(s), ${revoked} paired computer(s)`);
            break;
          }
          case "openReal": if (isAllowedRealPath(m.path)) window.location.assign(m.path); else toast("That page is not available here"); break;
          case "signOut": { const { signOutEverywhere } = await import("@/lib/signOutEverywhere"); await signOutEverywhere("/auth?mode=signup"); break; }
          default: break;
        }
      } catch (err) {
        toast(err instanceof Error ? err.message : "Something went wrong");
      }
    };
    window.addEventListener("message", onMessage);
    return () => { alive = false; window.removeEventListener("message", onMessage); };
  }, []);

  const insets = measureSafeInsets();
  const deep = typeof window !== "undefined"
    ? initialParamsFromLocation(window.location.pathname, window.location.search)
    : { params: {} as Record<string, string> };
  const bridge = previewBridge(deep.screen || initialScreen, insets.top, insets.bottom, deep.params);
  const html = fullPreviewHtml.includes("</body>")
    ? fullPreviewHtml.replace("</body>", `${bridge}</body>`)
    : fullPreviewHtml + bridge;
  return (
    <iframe ref={frameRef} title="Ceyo" srcDoc={html}
      style={{ display: "block", width: "100%", height: "100dvh", border: 0, background: "#fcfcfc" }} />
  );
}
