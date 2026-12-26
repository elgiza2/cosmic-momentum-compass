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
  members?: string[]; description?: string; prompt?: string;
};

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
export function previewBridge(initialScreen: string, topInset = 0): string {
  return `<script>(function(){
var INITIAL=${JSON.stringify(initialScreen)};var TOP_INSET=${Math.max(0,Math.round(topInset))};
var app=null,ready=false,pending=null;
function post(m){try{parent.postMessage(Object.assign({ceyoShell:true},m),'*')}catch(e){}}
function ev(code){try{return app.eval(code)}catch(e){return undefined}}
function applyData(d){
  if(!app||!d)return;
  ev('S.bots='+JSON.stringify(d.bots||[]));
  ev('S.routines='+JSON.stringify(d.routines||[]));
  ev('S.connected='+JSON.stringify(d.connected||{}));
  ev('S.library='+JSON.stringify(d.library||{}));
  ev('S.approval=null;S.giftCards=[]');
  if(d.passkeys)ev('S.passkeys='+JSON.stringify(d.passkeys));
  if(d.texting)ev('S.texting='+JSON.stringify(d.texting));
  if(d.autoReview)ev('S.autoReview='+JSON.stringify(d.autoReview));
  if(d.permRules)ev('S.permRules='+JSON.stringify(d.permRules));
  if(d.autoTopup!==undefined)ev('S.autoTopup='+JSON.stringify(!!d.autoTopup)+';S.autoTopupAmt='+JSON.stringify(d.autoTopupAmt||'$10'));
  if(d.computerResetAt)ev('S.computerResetAt='+JSON.stringify(d.computerResetAt));
  if(d.usage){app.__realUsage=d.usage;if(d.usage.plan)ev('S.subPlan='+JSON.stringify(d.usage.plan))}ev('S.vaultItems='+JSON.stringify(d.vaultItems||[]));ev('S.devices='+JSON.stringify(d.devices||[]));ev('S.memories='+JSON.stringify(d.memories||[]));ev('S.customSkills='+JSON.stringify(d.customSkills||{}));if(d.threads)ev('S.threads='+JSON.stringify(d.threads));
  if(d.initials){try{
    var doc=app.document;
    var fix=function(){doc.querySelectorAll('.hw').forEach(function(el){if(el.textContent.trim()==='HW')el.textContent=d.initials})};
    fix();new MutationObserver(fix).observe(doc.body,{childList:true,subtree:true});
  }catch(e){}}
  ev('save();render()');fixReal();
}
function fixReal(){try{if(!app)return;var u=app.__realUsage;if(u){var pct=Math.min(100,Math.max(0,Math.round(u.pct||0)));app.document.querySelectorAll('*').forEach(function(el){if(el.children.length===0&&/77% of this week|75% of this week/.test(el.textContent))el.textContent=el.textContent.replace(/7[57]%/,pct+'%')});app.document.querySelectorAll('div[style*="width:77%"]').forEach(function(el){el.style.width=pct+'%'})}}catch(e){}}
function applyThread(t){
  if(!app||!t)return;
  ev('S.threads['+JSON.stringify(t.botId)+']='+JSON.stringify(t.messages||[]));
  ev('save();if(cur().screen==="chat"&&cur().params.id==='+JSON.stringify(t.botId)+'){render();scrollChat()}');
}
function wire(){
  if(!app||app.__ceyoWired)return;
  try{ if(typeof app.eval('S')!=='object')return; }catch(e){return}
  app.__ceyoWired=true;try{app.localStorage.clear()}catch(e){} ev('S.bots=[];S.threads={};S.routines=[];render()');var st=app.document.createElement('style');st.textContent=':root{--ceyo-top:'+TOP_INSET+'px}.topbar,.pageHead,.pageHeadLeft,.chatHead{padding-top:calc(14px + var(--ceyo-top))!important}.voiceWrap{padding-top:var(--ceyo-top)}.voiceWrap>button.circle{top:calc(14px + var(--ceyo-top))!important}.drawer{padding-top:var(--ceyo-top)}*{user-select:none!important;-webkit-user-select:none!important;-webkit-touch-callout:none!important}input,textarea{user-select:text!important;-webkit-user-select:text!important}.msg,.bubble,.botMsg{font-size:15px!important;line-height:1.45!important;max-width:82%!important;padding:9px 12px!important}.msg p,.bubble p{font-size:15px!important;margin:0!important}svg,.blob,[class*=blob],[class*=avatar]{animation:ceyoAlive 2.6s ease-in-out infinite;transform-origin:center}@keyframes ceyoAlive{0%,100%{transform:translateY(0) scale(1)}50%{transform:translateY(-3px) scale(1.03)}}';app.document.head.appendChild(st);app.document.addEventListener('copy',function(e){if(!/INPUT|TEXTAREA/.test(e.target.tagName))e.preventDefault()},true);app.document.addEventListener('contextmenu',function(e){if(!/INPUT|TEXTAREA/.test(e.target.tagName))e.preventDefault()},true);
  // Real send: keep the file's own optimistic bubble, parent runs the
  // real conversation + /api/ceyo-chat turn and posts the thread back.
  app.sendMsg=function(id){
    var text=String(ev('(S.drafts['+JSON.stringify(id)+']||"")')||'').trim();
    if(!text){var el=app.document.querySelector('#composerInput');text=el?el.value.trim():''}
    if(!text)return;
    ev('S.drafts['+JSON.stringify(id)+']="";thread('+JSON.stringify(id)+').push({id:"m"+Date.now(),from:"user",text:'+JSON.stringify(text)+'});chatForceBottom=true;save();render();scrollChat()');
    var q=ev('(S.quotes||{})['+JSON.stringify(id)+']||""');var at=app.__realAttach||[];app.__realAttach=[];ev('if(S.quotes)delete S.quotes['+JSON.stringify(id)+'];if(S.attachments)delete S.attachments['+JSON.stringify(id)+']');post({action:'send',botId:id,text:(q?'> '+q+'\n\n':'')+text,images:at.filter(function(a){return a.data&&a.data.indexOf('data:image')===0}).map(function(a){return a.data}),files:at.filter(function(a){return !(a.data&&a.data.indexOf('data:image')===0)})});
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
    if(screen==='skills'&&params&&params.id)post({action:'skills',botId:params.id});if(['routines','earn','usage','vault','devices','deviceDetail','permissions','computer','connect','search','passkeys','texting','autoTopup','manageUsage'].indexOf(screen)>=0)post({action:'refresh'});
  };
  app.endVoice=function(id){post({action:'voiceEnd',botId:id});ev('back()')};

  // --- real wiring for every remaining preview control ---
  app.pickAttach=function(id){var inp=app.document.createElement('input');inp.type='file';inp.multiple=true;inp.onchange=function(){app.__realAttach=app.__realAttach||[];Array.prototype.forEach.call(inp.files,function(f){var r=new FileReader();r.onload=function(){app.__realAttach.push({name:f.name,mime:f.type,data:String(r.result)});ev('S.attachments=S.attachments||{};S.attachments['+JSON.stringify(id)+']=(S.attachments['+JSON.stringify(id)+']||[]).concat(['+JSON.stringify(f.name)+']);save();render()')};r.readAsDataURL(f)})};inp.click()};
  app.addAttach=function(x){app.pickAttach(ev('cur().params.id'))};
  app.setApproval=function(v){post({action:'approval',value:v,botId:ev('cur().params.id')});ev('S.approval=null;save();render();toast("Sent")')};
  app.toggleMsgPin19=function(id,i){var m=ev('thread('+JSON.stringify(id)+')['+i+']');if(m)post({action:'pin',messageId:m.id});ev('closeCxSheet19&&closeCxSheet19()')};
  app.createRoutine26=function(botId){var name=(app.document.querySelector('#routineName26')||{}).value||'';var when=(app.document.querySelector('#routineWhen26')||{}).value||'';if(!name.trim()){ev('toast("Name the routine first")');return}post({action:'routineCreate',botId:botId,name:name.trim(),when:when})};
  app.runRoutineNow=function(i){var r=ev('S.routines['+i+']');if(r)post({action:'routineRun',id:r.id,botId:r.botId,name:r.name})};
  app.deleteRoutine=function(i){var r=ev('S.routines['+i+']');if(r)post({action:'routineDelete',id:r.id})};
  app.confirmDeleteRoutine=app.deleteRoutine;
  app.saveGroupEdit26=function(){var d=ev('groupEditDraft26');if(d)post({action:'groupEdit',id:d.id,name:d.name,memberIds:d.members});ev('groupEditDraft26=null;back()')};
  app.deleteGroup26=function(id){post({action:'groupDelete',id:id});ev('nav("home",{},true)')};
  app.confirmDeleteGroup26=function(id){app.deleteGroup26(id)};
  app.groupInstructions26=function(id){var v=app.prompt('Group instructions');if(v!=null)post({action:'groupInstructions',id:id,text:v})};
  app.saveGroupInstructions26=app.groupInstructions26;
  app.saveCustomSkill=function(id){var n=(app.document.querySelector('#csName')||{}).value||'',b=(app.document.querySelector('#csBody')||{}).value||'',w=(app.document.querySelector('#csWhen')||{}).value||'';post({action:'skillSave',botId:id,name:n,body:b,when:w});ev('skillEditor=null;render()')};
  app.toggleSkill18=function(id,i){var c=ev('(S.customSkills['+JSON.stringify(id)+']||[])['+i+']');if(c)post({action:'skillToggle',id:c.id})};
  app.deleteSkill18=function(id,i){var c=ev('(S.customSkills['+JSON.stringify(id)+']||[])['+i+']');if(c)post({action:'skillDelete',id:c.id})};
  app.saveSkillDesc18=function(id,i){var c=ev('(S.customSkills['+JSON.stringify(id)+']||[])['+i+']');var el=app.document.querySelector('#skillDescInput');if(c&&el)post({action:'skillDesc',id:c.id,text:el.value});ev('closeDialog();render()')};
  app.deleteFile26=function(id){post({action:'fileDelete',id:id})};app.finishDeleteFile26=app.deleteFile26;
  app.deleteVault26=function(id){post({action:'vaultDelete',id:id})};app.deleteVaultItem=app.deleteVault26;
  app.addVault26=function(){var name=app.prompt('Vault item name');if(!name)return;var detail=app.prompt('Detail (label only, no password)')||'';post({action:'vaultAdd',name:name,detail:detail})};
  app.addVaultDialog=app.addVault26;app.finishVault26=app.addVault26;
  app.saveSecret=function(){var el=app.document.querySelector('#secretInput');var v=el?el.value.trim():'';if(!v){ev('toast("Paste a key first")');return}post({action:'vaultAdd',name:'API key',detail:'Saved key ••••'+v.slice(-4)})};
  app.signOutDevice=function(i){var d=ev('S.devices['+i+']');post({action:'deviceSignOut',index:i,current:!!(d&&d.this)});if(!(d&&d.this))ev('S.devices.splice('+i+',1);save();render()')};
  app.signOutOthers=function(){post({action:'deviceSignOutOthers'});ev('S.devices=S.devices.filter(function(d){return d.this});save();render()')};
  app.finishPermRule=function(kind){var el=app.document.querySelector('#permRuleText');var v=el?el.value.trim():'';if(!v){ev('toast("Describe the rule first")');return}post({action:'permRuleAdd',kind:kind,text:v});ev('closeDialog()')};
  app.removePermRule=function(kind,i){var r=ev('S.permRules['+JSON.stringify(kind)+']['+i+']');post({action:'permRuleRemove',kind:kind,text:r})};
  app.toolPermMenu=function(){ev('nav("connect")')};
  app.resetComputerConfirm=function(){if(app.confirm('Reset computer? Files and sign-ins stay.'))post({action:'computerReset'})};
  app.eraseComputerConfirm=function(){if(app.confirm('Erase computer permanently? Files, browser sign-ins and paired computers are deleted.'))post({action:'computerErase'})};
  app.computerAction26=app.resetComputerConfirm;
  // Passkeys: real WebAuthn in the parent frame, record stored server-side.
  app.addPasskeyDialog=function(){post({action:'passkeyAdd'})};
  app.finishAddPasskey=app.addPasskeyDialog;
  app.deletePasskey=function(i){var k=ev('S.passkeys['+i+']');post({action:'passkeyDelete',id:k&&k.id})};
  // Texting: phone number is real (profiles.phone_e164, used for agent
  // calls); SMS/RCS and bot email have no provider — say so, never fake.
  app.linkPhoneDialog=function(){app.dialog('<h3>Link your phone</h3><p>Save your number so your Bots can call you. No text message is sent.</p><div class="field"><label>Phone number</label><input id="linkPhone" inputmode="tel" placeholder="+20 1xx xxx xxxx"></div><div class="btns"><button class="cancel" onclick="closeDialog()">Cancel</button><button class="cont" onclick="finishLinkPhone()">Save number</button></div>')};
  app.finishLinkPhone=function(){var el=app.document.querySelector('#linkPhone');var v=el?el.value.trim():'';if(v.replace(/\D/g,'').length<9){ev('toast("Enter your phone number")');return}post({action:'textingLink',phone:v});ev('closeDialog()')};
  app.unlinkPhone=function(){post({action:'textingUnlink'})};
  app.rcsDialog=function(){ev('toast("Texting by SMS/RCS is not available yet")')};
  app.botEmailDialog=function(){ev('toast("Bot email is not available yet")')};
  app.finishBotEmail=app.botEmailDialog;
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
  // edit/delete own message via menu labels
  app.document.addEventListener('click',function(e){var t=e.target&&e.target.closest?e.target.closest('button'):null;if(!t)return;var label=(t.textContent||'').trim();if(!/^(Edit|Delete|Pin|Unpin)$/.test(label))return;var id=ev('cur().params.id');var msgs=ev('thread('+JSON.stringify(id)+')')||[];var m=msgs[msgs.length-1];if(!m)return;if(label==='Edit'){var v=app.prompt('Edit message',m.text);if(v)post({action:'msgEdit',messageId:m.id,text:v,botId:id})}if(label==='Delete')post({action:'msgDelete',messageId:m.id,botId:id});if(label==='Pin'||label==='Unpin')post({action:'pin',messageId:m.id})},true);
  // Sign out inside the file must really sign out, never mock-welcome.
  app.document.addEventListener('click',function(e){
    var t=e.target&&e.target.closest?e.target.closest('button,.row'):null;
    if(t&&/sign out/i.test(t.textContent||'')){e.preventDefault();e.stopPropagation();post({action:'signOut'})}
  },true);
  if(INITIAL&&INITIAL!=='home')ev('stack=[{screen:"home",params:{}},{screen:'+JSON.stringify(INITIAL)+',params:{id:(S.bots.find(function(b){return b.primary})||S.bots[0]||{}).id}}];render()');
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
setTimeout(function(){clearInterval(iv)},30000);
addEventListener('message',function(e){
  var m=e.data;if(!m||!m.ceyoShellData)return;
  if(m.kind==='data'){if(ready)applyData(m.data);else pending=m.data}
  if(m.kind==='thread')applyThread(m.data);
  if(m.kind==='library'&&app)ev('S.library='+JSON.stringify(m.data||{})+';save();render()');
  if(m.kind==='toast'&&app)ev('toast('+JSON.stringify(String(m.data||''))+')');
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
export function measureTopInset(): number {
  if (typeof window === "undefined") return 0;
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;top:0;padding-top:env(safe-area-inset-top,0px);visibility:hidden";
  document.body.appendChild(probe);
  const env = parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  const native = !!(window as any).Capacitor?.isNativePlatform?.() || !!(window as any).MegsyAndroid;
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone;
  return Math.round(Math.max(env, native ? 28 : 0, standalone ? 14 : 0));
}

export default function PreviewShellPage({ initialScreen = "home" }: { initialScreen?: string }) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const sessionByBot = useRef(new Map<string, string>());
  const botsRef = useRef<ShellBot[]>([]);

  useEffect(() => {
    let alive = true;
    const send = (kind: string, data: unknown) =>
      frameRef.current?.contentWindow?.postMessage({ ceyoShellData: true, kind, data }, "*");
    const toast = (t: string) => send("toast", t);

    async function loadData() {
      const [{ agents }, groups, { sessions }] = await Promise.all([
        agentApi.bootstrap(), agentApi.groups().catch(() => []), agentApi.sessions().catch(() => ({ sessions: [] })),
      ]);
      const latest = new Map<string, { title: string; at?: string }>();
      for (const s of sessions) if (s.agentId && !latest.has(s.agentId)) latest.set(s.agentId, { title: s.title, at: s.updatedAt });
      const bots: ShellBot[] = agents.map((a, i) => ({
        id: a.id, name: a.name, description: a.description, prompt: a.prompt,
        shape: a.look?.shape && SHAPES.includes(a.look.shape) ? a.look.shape : SHAPES[i % SHAPES.length],
        color: a.look?.hex || (a.isDefault ? "#000000" : "#9159fe"),
        primary: a.isDefault, time: relTime(latest.get(a.id)?.at),
        preview: latest.get(a.id)?.title || a.description || "", unread: 0, state: "idle",
      }));
      if (bots.length && !bots.some((b) => b.primary)) bots[0].primary = true;
      for (const g of groups as Array<{ id: string; name: string; memberIds: string[] }>) {
        bots.push({ id: g.id, name: g.name, shape: "puff", color: "#1084fe", time: "", preview: "Group chat",
          unread: 0, state: "idle", group: true, members: g.memberIds });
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
        const { data } = await supabase.from("agent_routines")
          .select("id,title,goal,active,next_run_at,interval_hours")
          .eq("user_id", userData.user.id).order("next_run_at").limit(100);
        routines = (data || []).map((r: Record<string, unknown>) => ({
          id: r.id, name: r.title || r.goal || "Routine", on: !!r.active, 
          sub: r.next_run_at ? `Next ${new Date(String(r.next_run_at)).toLocaleString()}` : "",
        }));
      }
      
      let vaultItems: unknown[] = [], memories: unknown[] = [], customSkills: Record<string, unknown[]> = {}, connected: Record<string, boolean> = {};
      if (userData.user) {
        const [v, mem, sk] = await Promise.all([
          supabase.from("vault_items").select("id,kind,title,detail").eq("user_id", userData.user.id).limit(100),
          supabase.from("agent_memories").select("id,content").order("created_at",{ascending:false}).limit(100),
          supabase.from("bot_skills").select("id,bot_id,name,description,instructions,enabled").eq("user_id", userData.user.id).limit(200),
        ]);
        vaultItems = (v.data||[]).map((x:any)=>({id:x.id,name:x.title||x.kind,sub:x.detail||x.kind}));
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
      if (alive) send("data", { bots, routines, connected, library: {}, initials, vaultItems, memories, customSkills, devices, ...extra });
    }

    async function loadThread(botId: string) {
      const bot = botsRef.current.find((b) => b.id === botId);
      let sessionId = sessionByBot.current.get(botId);
      if (!sessionId) {
        if (bot?.group) {
          const { sessions } = await agentApi.sessions();
          sessionId = sessions.find((s) => s.agentId === bot.members?.[0])?.id;
          if (!sessionId) return;
        } else {
          sessionId = (await agentApi.openBotThread(botId)).session.id;
        }
        sessionByBot.current.set(botId, sessionId);
      }
      const { events } = await agentApi.events(sessionId, { botIdHint: bot?.group ? undefined : botId });
      const messages = (events as Array<Record<string, unknown>>).flatMap((e) => {
        if (e.type === "user.message") {
          const text = ((e.content as Array<{ text?: string }>) || []).map((c) => c.text || "").join("");
          return text ? [{ id: String(e.id), from: "user", text }] : [];
        }
        if (e.type === "agent.message") {
          const text = ((e.parts as Array<{ type?: string; text?: string }>) || [])
            .filter((p) => p.type === "text").map((p) => p.text || "").join("");
          return text ? [{ id: String(e.id), from: "bot", text }] : [];
        }
        return [];
      });
      if (alive) send("thread", { botId, messages });
    }

    const onMessage = async (e: MessageEvent) => {
      const m = e.data as Record<string, unknown> | null;
      if (!m?.ceyoShell) return;
      try {
        switch (m.action) {
          case "ready": await loadData(); break;
          case "openThread": await loadThread(String(m.botId)); break;
          case "send": {
            const botId = String(m.botId);
            if (!sessionByBot.current.has(botId)) await loadThread(botId).catch(() => {});
            const sessionId = sessionByBot.current.get(botId);
            if (!sessionId) { toast("Couldn't open this chat"); break; }
            
            for (const f of ((m.files as Array<Record<string,unknown>>)||[])) {
              const { data: u } = await supabase.auth.getUser();
              if (u.user) await supabase.from("agent_documents").insert({ user_id: u.user.id, bot_id: botId, name: String(f.name||"file"), mime: String(f.mime||"application/octet-stream"), content: String(f.data||"") });
            }
            await agentApi.send(sessionId, String(m.text || ""), (m.images as string[])||[]);
            // Reply streams server-side and is saved; refresh the thread
            // a few times so the real answer lands in the file's chat.
            for (const wait of [4000, 9000, 18000, 35000]) {
              setTimeout(() => { if (alive) void loadThread(botId).catch(() => {}); }, wait);
            }
            break;
          }
          case "createBot": {
            const { agent } = await agentApi.createAgent({
              name: String(m.name), description: String(m.persona || ""), prompt: String(m.persona || ""),
              color: "aurora" as never, look: { shape: String(m.shape || "circle"), hex: String(m.color || "#ff309b") },
            });
            await loadData(); toast("Bot created");
            void agent; break;
          }
          case "editBot": {
            const cur = botsRef.current.find((b) => b.id === m.botId);
            await agentApi.updateAgent(String(m.botId), {
              name: String(m.name), description: cur?.description || "", prompt: cur?.prompt || "",
              color: "aurora" as never, look: { shape: String(m.shape || "circle"), hex: String(m.color || "#ff309b") },
            });
            await loadData(); toast("Saved"); break;
          }
          case "deleteBot": await agentApi.deleteAgent(String(m.botId)); await loadData(); toast("Bot deleted"); break;
          case "makePrimary": await agentApi.makePrimary(String(m.botId)); await loadData(); toast("Primary Bot updated"); break;
          case "createGroup": {
            const members = (m.memberIds as string[]) || [];
            if (!members.length) { toast("Pick at least one bot"); break; }
            await agentApi.saveGroup({ name: String(m.name || "Group"), coordinatorId: members[0], memberIds: members, category: "" });
            await loadData(); toast("Group created"); break;
          }
          case "voice": {
            // Real LiveKit call via CallHost's invoke event (primary bot).
            localStorage.setItem("ceyo_primary_bot", JSON.stringify({id:String(m.botId),name:botsRef.current.find(b=>b.id===m.botId)?.name||"Ceyo",isDefault:true})); window.dispatchEvent(new CustomEvent("ceyo-voice-invoke", { detail: { invokedAt: Date.now(), botId:String(m.botId) } }));
            break;
          }
          case "library": {
            const { data: docs } = await supabase.from("agent_documents").select("id,name,created_at,bot_id").order("created_at",{ascending:false}).limit(100);
            const lib: Record<string, string[][]> = {};
            for (const d of (docs||[]) as Array<Record<string,unknown>>) {
              const key=String(d.bot_id||m.botId);(lib[key]=lib[key]||[]).push([String(d.name||"file"),new Date(String(d.created_at)).toLocaleDateString()]);
            }
            send("library",lib);
            break;
          }
          case "skills": {
            const { data: skills } = await supabase.from("bot_skills").select("id,name,description,instructions,enabled").eq("bot_id",String(m.botId)).limit(100);
            toast(skills?.length?`${skills.length} custom skill(s) on this bot`:"No custom skills yet");
            break;
          }

          case "refresh": await loadData(); break;
          case "approval": { const botId=String(m.botId||botsRef.current.find(b=>b.primary)?.id||""); if(botId){ if(!sessionByBot.current.has(botId)) await loadThread(botId).catch(()=>{}); const sid=sessionByBot.current.get(botId); if(sid) await agentApi.sendInternal(sid, m.value==="deny"?"I deny this action. Do not proceed.":m.value==="always"?"I approve this and similar actions in future.":"I approve this action once. Proceed."); } toast("Approval sent"); break; }
          case "pin": await agentApi.setMessagePinned(String(m.messageId), true).catch(async()=>agentApi.setMessagePinned(String(m.messageId), false)); toast("Updated"); break;
          case "msgEdit": await agentApi.editMessage(String(m.messageId), String(m.text)); await loadThread(String(m.botId)); break;
          case "msgDelete": await agentApi.deleteMessage(String(m.messageId)); await loadThread(String(m.botId)); break;
          case "groupEdit": { const g=botsRef.current.find(b=>b.id===m.id); const members=(m.memberIds as string[])||[]; await agentApi.saveGroup({id:String(m.id),name:String(m.name||g?.name||"Group"),coordinatorId:members[0],memberIds:members,category:""}); await loadData(); toast("Group saved"); break; }
          case "groupDelete": await agentApi.deleteGroup(String(m.id)); await loadData(); toast("Group deleted"); break;
          case "groupInstructions": { const g=botsRef.current.find(b=>b.id===m.id); if(g?.members?.[0]) await agentApi.updateAgent(g.members[0],{name:botsRef.current.find(b=>b.id===g.members![0])?.name||"Bot",description:"",prompt:String(m.text||""),color:"aurora" as never}); toast("Instructions saved"); break; }
          case "routineCreate": { const {data:u}=await supabase.auth.getUser(); if(u.user){ const {error}=await supabase.from("agent_routines").insert({user_id:u.user.id,bot_id:String(m.botId||botsRef.current.find(b=>b.primary)?.id||""),title:String(m.name),goal:String(m.name),active:true,interval_hours:24,next_run_at:new Date(Date.now()+86400000).toISOString()} as never); if(error) throw error; } await loadData(); toast("Routine added"); break; }
          case "routineRun": { const botId=String(m.botId||botsRef.current.find(b=>b.primary)?.id||""); if(botId){ if(!sessionByBot.current.has(botId)) await loadThread(botId).catch(()=>{}); const sid=sessionByBot.current.get(botId); if(sid) await agentApi.send(sid,`Run this routine now: ${String(m.name||"")}`); } toast("Routine started"); break; }
          case "routineDelete": await supabase.from("agent_routines").delete().eq("id",String(m.id)); await loadData(); toast("Routine deleted"); break;
          case "skillSave": { const {data:u}=await supabase.auth.getUser(); if(u.user) await supabase.from("bot_skills").insert({user_id:u.user.id,bot_id:String(m.botId),name:String(m.name),description:String(m.when||""),instructions:String(m.body||""),enabled:true}); await loadData(); toast("Skill saved"); break; }
          case "skillToggle": { const {data}=await supabase.from("bot_skills").select("enabled").eq("id",String(m.id)).maybeSingle(); await supabase.from("bot_skills").update({enabled:!(data as any)?.enabled}).eq("id",String(m.id)); await loadData(); break; }
          case "skillDelete": await supabase.from("bot_skills").delete().eq("id",String(m.id)); await loadData(); toast("Skill deleted"); break;
          case "skillDesc": await supabase.from("bot_skills").update({description:String(m.text||"")}).eq("id",String(m.id)); await loadData(); break;
          case "fileDelete": await supabase.from("agent_documents").delete().eq("id",String(m.id)); toast("File deleted"); break;
          case "vaultDelete": await supabase.from("vault_items").delete().eq("id",String(m.id)); await loadData(); toast("Vault item deleted"); break;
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
            const { error } = await (supabase as any).from("vault_items").insert({ user_id: u.user.id, kind: "contact", title: String(m.name).slice(0, 100), detail: String(m.detail || "").slice(0, 160) });
            if (error) throw error;
            await loadData(); toast("Saved to vault"); break;
          }
          case "memoryImport": {
            const { error } = await (supabase as any).from("agent_memories").insert({ content: String(m.text).slice(0, 8000) });
            if (error) throw error;
            await loadData(); toast("Memory imported"); break;
          }
          case "feedback": {
            const { data: u } = await supabase.auth.getUser();
            const { error } = await (supabase as any).from("agent_documents").insert({ user_id: u.user?.id, name: "Feedback", mime: "text/plain", content: String(m.text).slice(0, 4000) });
            if (error) throw error;
            toast("Feedback sent. Thank you"); break;
          }
          case "referralLink": {
            const { data: u } = await supabase.auth.getUser();
            const link = `https://ceyo.si/r/${u.user?.id?.slice(0, 8) || ""}`;
            await navigator.clipboard?.writeText(link).catch(() => {});
            toast("Referral link copied"); break;
          }
          case "deleteAccount": window.location.assign("/settings/delete-account?real=1"); break;
          case "deviceSignOutOthers": {
            const { revokeOtherDeviceSessions } = await import("@/pages/ceyo/deviceSessions");
            await revokeOtherDeviceSessions(); await loadData(); toast("Other devices signed out"); break;
          }
          case "deviceSignOut": {
            if (m.current) { await supabase.auth.signOut(); window.location.assign("/auth?mode=signup"); }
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
            const { data: u } = await supabase.auth.getUser();
            const { error } = await supabase.from("profiles").update({ phone_e164: value } as never).eq("id", u.user?.id || "");
            if (error) throw error;
            await loadData(); toast("Phone number saved — your Bots can call you"); break;
          }
          case "textingUnlink": {
            const { data: u } = await supabase.auth.getUser();
            const { error } = await supabase.from("profiles").update({ phone_e164: null } as never).eq("id", u.user?.id || "");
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
          case "openReal": window.location.assign(String(m.path)); break;
          case "signOut": await supabase.auth.signOut(); window.location.assign("/auth?mode=signup"); break;
          default: break;
        }
      } catch (err) {
        toast(err instanceof Error ? err.message : "Something went wrong");
      }
    };
    window.addEventListener("message", onMessage);
    return () => { alive = false; window.removeEventListener("message", onMessage); };
  }, []);

  const html = fullPreviewHtml.includes("</body>")
    ? fullPreviewHtml.replace("</body>", `${previewBridge(initialScreen, measureTopInset())}</body>`)
    : fullPreviewHtml + previewBridge(initialScreen);
  return (
    <iframe ref={frameRef} title="Ceyo" srcDoc={html}
      style={{ display: "block", width: "100%", height: "100dvh", border: 0, background: "#fcfcfc" }} />
  );
}
