
import pages from "./pages.json";
import { canonicalOrigin, requestHostOrigin } from "@/config/domains";
import { BOT_DATA_URI } from "./botImage";
import { withMarketingTags } from "@/lib/analytics/marketingTags";
export type GuidePage = (typeof pages)[number];
export const GUIDE_PAGES = pages as GuidePage[];
const esc=(v:string)=>v.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
const cap=(s:string)=>s.charAt(0).toUpperCase()+s.slice(1);
function hash(s:string){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return Math.abs(h)}
/* 8 distinct clean designs. Brand kit: black blob bot, white half-moon eyes,
   red-orange gradient, poster/magazine style — bold solid ground, giant
   condensed type, bot close-up, small letter-spaced caption. The bot is the
   official /brand/ceyo-char.webp asset, never redrawn. */
const THEMES=[
 {name:"poster", bg:"#ff4d1c", bg2:"#ff8a00", ink:"#160a06", paper:"#fff7f0", card:"#ffffff", muted:"#6b4a3a", accent:"#160a06", dark:false},
 {name:"ink", bg:"#101014", bg2:"#2a1608", ink:"#f5f1ea", paper:"#101014", card:"#1a1a20", muted:"#a8a29a", accent:"#ff6a2b", dark:true},
 {name:"paper", bg:"#f4efe6", bg2:"#e8dcc4", ink:"#1c1913", paper:"#fbf8f1", card:"#ffffff", muted:"#6f675a", accent:"#c9340f", dark:false},
 {name:"mint", bg:"#dff2e4", bg2:"#a8dcc0", ink:"#0e2418", paper:"#f4fbf6", card:"#ffffff", muted:"#4d6b58", accent:"#0d7a4a", dark:false},
 {name:"lilac", bg:"#e9e2fb", bg2:"#c4b2f2", ink:"#211543", paper:"#faf8ff", card:"#ffffff", muted:"#665a8a", accent:"#6a3df0", dark:false},
 {name:"sky", bg:"#dceefb", bg2:"#a5cfee", ink:"#0d2438", paper:"#f5faff", card:"#ffffff", muted:"#4d6478", accent:"#0b6bcb", dark:false},
 {name:"sand", bg:"#f7e3c3", bg2:"#eebd7e", ink:"#2e1d08", paper:"#fdf8ee", card:"#ffffff", muted:"#7a6242", accent:"#a85500", dark:false},
 {name:"rose", bg:"#fde3e0", bg2:"#f6b3ac", ink:"#38120e", paper:"#fff8f7", card:"#ffffff", muted:"#7d5550", accent:"#d92c1e", dark:false},
];
/* Distinct design per page (Hamza, Dec 17): 12 layouts x 8 themes x 6 hero
   patterns x step/type styles, assigned by mixed-radix from the page index so
   every one of the first 288 pages gets a unique design fingerprint and no
   two neighbouring pages share a layout. Motion follows the Appllama +
   design-motion-principles skills (no MotionSites skill exists locally and
   its prompts are never copied): CSS-only, transform/opacity, strong
   ease-out cubic-bezier(.23,1,.32,1), interactions <300ms, scroll reveal via
   animation-timeline where supported, prefers-reduced-motion respected.
   Anti-slop: one accent per page, 8px spacing rhythm, continuous corners. */
export interface GuideDesign{layout:number;pattern:number;steps:number;type:number;theme:(typeof THEMES)[number];fingerprint:string}
export function guideDesign(p:GuidePage):GuideDesign{
 const found=GUIDE_PAGES.findIndex(x=>x.slug===p.slug);
 const i=found>=0?found:hash(p.slug)%288;
 const layout=i%12, theme=THEMES[(Math.floor(i/12)+(i%12)*3)%8];
 const pattern=Math.floor(i/6)%6, steps=Math.floor(i/12)%3, type=Math.floor(i/3)%3;
 return {layout,pattern,steps,type,theme,fingerprint:`v${layout}-${theme.name}-p${pattern}-s${steps}-t${type}`};
}
export const guideTheme=(p:GuidePage)=>guideDesign(p).theme;
export const guideImagePath=(p:GuidePage)=>`/guides/${p.slug}.svg`;
function wrap(text:string,max:number){const words=text.split(" ");const lines:string[]=[];let cur="";for(const w of words){if((cur+" "+w).trim().length>max&&cur){lines.push(cur);cur=w}else cur=(cur+" "+w).trim()}if(cur)lines.push(cur);return lines.slice(0,4)}
/* Per-page hero image (1200x630): unique solid ground + giant type + official bot. */
export function guideImageSvg(p:GuidePage,origin:string):string{
 const d=guideDesign(p); const t=d.theme; const lines=wrap(cap(p.useCase),16);
 const centered=d.layout===1||d.layout===10, botLeft=d.layout===4, botBig=d.layout===7||d.layout===2;
 const botX=botLeft?36:botBig?760:790, botY=botBig?96:150, botW=botBig?430:390, textX=centered?600:64, anchor=centered?"middle":"start";
 const fs=lines.length>2?86:104;
 const tspans=lines.map((l,i)=>`<tspan x="${textX}" dy="${i===0?0:fs*0.98}">${esc(l.toUpperCase())}</tspan>`).join("");
 const dots=Array.from({length:24},(_,i)=>{const x=64+(i%8)*34,y=468+Math.floor(i/8)*30;return `<circle cx="${x}" cy="${y}" r="4" fill="${t.ink}" opacity="${0.25+((hash(p.slug+i)%5)*0.12)}"/>`}).join("");
 return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${esc(p.title)}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${t.bg}"/><stop offset="1" stop-color="${t.bg2}"/></linearGradient></defs>
<rect width="1200" height="630" fill="url(#g)"/>
<circle cx="1030" cy="90" r="230" fill="${t.ink}" opacity="0.08"/><circle cx="90" cy="600" r="180" fill="${t.ink}" opacity="0.07"/>
<text x="${centered?600:66}" text-anchor="${anchor}" y="92" font-family="Arial,Helvetica,sans-serif" font-size="25" font-weight="700" letter-spacing="7" fill="${t.ink}">CEYO · ${esc(p.intent.toUpperCase())}</text>
<text x="${textX}" text-anchor="${anchor}" y="${210}" font-family="'Arial Narrow',Arial,sans-serif" font-size="${fs}" font-weight="900" letter-spacing="-1" fill="${t.ink}">${tspans}</text>
<text x="${centered?600:66}" text-anchor="${anchor}" y="${235+lines.length*fs*0.98}" font-family="Arial,Helvetica,sans-serif" font-size="27" fill="${t.ink}" opacity="0.82">${esc(cap(p.job))}.</text>
${dots}
<image href="${BOT_DATA_URI}" x="${botX}" y="${botY}" width="${botW}" height="${Math.round(botW*0.88)}" preserveAspectRatio="xMidYMax meet"/>
<text x="66" y="596" font-family="Arial,Helvetica,sans-serif" font-size="21" letter-spacing="4" fill="${t.ink}" opacity="0.75">FREE TO START · NO CARD</text>
</svg>`;
}
const CSS=(t:typeof THEMES[number])=>`
*{box-sizing:border-box}body{margin:0;font-family:ui-sans-system,system-ui,-apple-system,"Segoe UI",sans-serif;background:${t.paper};color:${t.ink};line-height:1.7;-webkit-font-smoothing:antialiased}
a{color:${t.accent}}img{max-width:100%;height:auto;display:block}
.top{position:sticky;top:0;z-index:5;background:${t.paper}f2;backdrop-filter:blur(10px);border-bottom:1px solid ${t.ink}14}
.top-in{max-width:1120px;margin:0 auto;padding:14px 24px;display:flex;align-items:center;gap:14px}
.logo{display:flex;align-items:center;gap:10px;font-weight:900;letter-spacing:.14em;color:${t.ink};text-decoration:none}
.logo img{width:34px;height:34px;object-fit:contain}
.top nav{margin-left:auto;display:flex;gap:22px;font-size:15px}.top nav a{color:${t.muted};text-decoration:none;font-weight:600;display:inline-flex;align-items:center;min-height:44px}
.hero{background:linear-gradient(135deg,${t.bg},${t.bg2});overflow:hidden}
.hero-in{max-width:1120px;margin:0 auto;padding:72px 24px 0;display:grid;grid-template-columns:1.25fr .75fr;gap:32px;align-items:end}
.kicker{font-size:13px;font-weight:800;letter-spacing:.28em;text-transform:uppercase;opacity:.75;margin:0 0 18px}
h1{font-size:clamp(38px,5.6vw,64px);line-height:1.02;letter-spacing:-.03em;margin:0 0 22px;font-weight:900}
.lead{font-size:20px;line-height:1.55;opacity:.88;max-width:620px;margin:0 0 28px}
.hero-bot{align-self:end;filter:drop-shadow(0 24px 32px rgba(0,0,0,.18))}
.cta{display:flex;gap:12px;flex-wrap:wrap;padding-bottom:56px}
.btn{display:inline-block;background:${t.ink};color:${t.paper};padding:14px 26px;border-radius:999px;font-weight:700;text-decoration:none}
.btn.ghost{background:transparent;color:${t.ink};box-shadow:inset 0 0 0 2px ${t.ink}55}
.meta{max-width:1120px;margin:0 auto;padding:18px 24px;font-size:14px;color:${t.muted};display:flex;gap:18px;flex-wrap:wrap}
.wrap{max-width:1120px;margin:0 auto;padding:24px;display:grid;grid-template-columns:230px 1fr;gap:56px}
.toc{position:sticky;top:92px;align-self:start;font-size:15px}.toc p{font-size:12px;font-weight:800;letter-spacing:.24em;text-transform:uppercase;color:${t.muted}}
.toc a{display:flex;align-items:center;min-height:44px;color:${t.ink};text-decoration:none;padding:10px 0;border-bottom:1px solid ${t.ink}10}
article{min-width:0;font-size:18px}article h2{font-size:32px;letter-spacing:-.02em;line-height:1.15;margin:52px 0 16px}
article h2:first-child{margin-top:8px}article p{margin:0 0 18px}
figure{margin:36px 0}figcaption{font-size:14px;color:${t.muted};margin-top:10px}
figure img{border-radius:24px;width:100%}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin:24px 0}
.card{background:${t.card};border:1px solid ${t.ink}12;border-radius:20px;padding:22px}
.card h3{margin:0 0 8px;font-size:16px;letter-spacing:.06em;text-transform:uppercase;color:${t.accent}}
.card p{margin:0;font-size:16px}
.steps{counter-reset:s;list-style:none;padding:0;margin:24px 0}
.steps li{counter-increment:s;position:relative;padding:20px 22px 20px 76px;background:${t.card};border:1px solid ${t.ink}12;border-radius:20px;margin-bottom:12px}
.steps li::before{content:counter(s);position:absolute;left:20px;top:18px;width:38px;height:38px;border-radius:50%;background:${t.accent};color:#fff;display:grid;place-items:center;font-weight:800}
.brief{background:${t.ink};color:${t.paper};border-radius:24px;padding:30px;margin:28px 0;font-size:19px}
.brief h3{margin:0 0 12px;font-size:13px;letter-spacing:.26em;text-transform:uppercase;opacity:.7}
table{width:100%;border-collapse:collapse;margin:24px 0;font-size:16px;background:${t.card};border-radius:16px;overflow:hidden}
th,td{text-align:left;padding:14px 18px;border-bottom:1px solid ${t.ink}10}th{font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:${t.muted}}
.check{list-style:none;padding:0}.check li{padding:10px 0 10px 34px;position:relative;border-bottom:1px solid ${t.ink}0d}
.check li::before{content:"✓";position:absolute;left:2px;color:${t.accent};font-weight:900}
details{background:${t.card};border:1px solid ${t.ink}12;border-radius:16px;padding:18px 22px;margin-bottom:10px}
summary{cursor:pointer;font-weight:700}details p{margin:12px 0 0;color:${t.muted}}
.band{background:linear-gradient(135deg,${t.bg},${t.bg2});border-radius:28px;padding:40px;margin:52px 0;display:grid;grid-template-columns:1fr 180px;gap:24px;align-items:center}
.band h2{margin:0 0 10px}.band p{margin:0 0 20px}
.rel{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin:24px 0}
.rel a{background:${t.card};border:1px solid ${t.ink}12;border-radius:20px;overflow:hidden;text-decoration:none;color:${t.ink}}
.rel img{aspect-ratio:1200/630;object-fit:cover;width:100%}.rel span{display:block;padding:16px 18px;font-weight:700;line-height:1.35}
footer{border-top:1px solid ${t.ink}14;margin-top:40px}
.foot{max-width:1120px;margin:0 auto;padding:36px 24px 56px;color:${t.muted};font-size:15px;display:flex;gap:22px;flex-wrap:wrap}
.foot a{color:${t.ink};text-decoration:none;font-weight:600;display:inline-flex;align-items:center;min-height:44px;padding:6px 0}
@media(max-width:860px){.hero-in{grid-template-columns:1fr;padding-top:48px}.hero-bot{max-width:260px;margin:0 auto}.wrap{grid-template-columns:1fr;gap:8px}.toc{display:none}.grid,.rel{grid-template-columns:1fr}.band{grid-template-columns:1fr}.top nav a:nth-child(2){display:none}}
/* ---- motion (original, CSS-only) ---- */
@keyframes rise{from{opacity:0;transform:translateY(26px)}to{opacity:1;transform:none}}
@keyframes floaty{from{transform:translateY(0) rotate(-.6deg)}to{transform:translateY(-12px) rotate(.6deg)}}
.hero-in>div>*{animation:rise .65s cubic-bezier(.23,1,.32,1) both}
.hero-in>div>*:nth-child(2){animation-delay:.07s}.hero-in>div>*:nth-child(3){animation-delay:.14s}.hero-in>div>*:nth-child(4){animation-delay:.21s}
.hero-bot{animation:floaty 5.5s ease-in-out infinite alternate;will-change:transform}
.btn{transition:transform .18s cubic-bezier(.23,1,.32,1),opacity .18s}.btn:hover{transform:translateY(-2px)}.btn:active{transform:scale(.97)}
.card,.rel a,.steps li,details{transition:transform .25s cubic-bezier(.23,1,.32,1),box-shadow .25s}
.card:hover,.rel a:hover{transform:translateY(-4px);box-shadow:0 18px 36px ${t.ink}1f}
.toc a{transition:padding-left .2s cubic-bezier(.23,1,.32,1),color .2s}.toc a:hover{padding-left:8px;color:${t.accent}}
@supports(animation-timeline:view()){article h2,article figure,.card,.steps li,.brief,.band,details,.rel a{animation:rise .7s cubic-bezier(.23,1,.32,1) both;animation-timeline:view();animation-range:entry 0% entry 38%}}
a:focus-visible,summary:focus-visible{outline:3px solid ${t.accent};outline-offset:3px}.skip{position:absolute;left:16px;top:-60px;z-index:20;background:${t.ink};color:${t.paper};padding:10px 18px;border-radius:999px;font-weight:700}.skip:focus{top:12px}@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
/* ---- hero patterns ---- */
.hero{position:relative}.hero-in{position:relative;z-index:1}
.hero::before{content:"";position:absolute;inset:0;pointer-events:none}
.pat0 .hero::before{background-image:radial-gradient(${t.ink}30 2.5px,transparent 3px);background-size:34px 34px;mask-image:linear-gradient(105deg,transparent 55%,#000)}
.pat1 .hero::before{background:repeating-radial-gradient(circle at 88% 12%,transparent 0 46px,${t.ink}14 46px 48px)}
.pat2 .hero::before{background-image:linear-gradient(${t.ink}10 1px,transparent 1px),linear-gradient(90deg,${t.ink}10 1px,transparent 1px);background-size:56px 56px;mask-image:linear-gradient(180deg,#000,transparent 85%)}
.pat3 .hero::before{background:repeating-linear-gradient(115deg,transparent 0 26px,${t.ink}0d 26px 28px)}
.pat4 .hero::before{background:radial-gradient(circle at 92% 108%,transparent 0 180px,${t.ink}14 181px 183px,transparent 184px 300px,${t.ink}10 301px 303px,transparent 304px)}
.pat5 .hero::before{background:radial-gradient(60% 90% at 85% 0%,#ffffff38,transparent 70%)}
/* ---- type variants ---- */
.ty1 h1{text-transform:uppercase;font-family:"Arial Narrow",ui-sans-system,system-ui,sans-serif;letter-spacing:-.01em;font-size:clamp(44px,6.4vw,76px)}
.ty2 h1{font-weight:800;letter-spacing:-.045em}.ty2 .lead{font-size:22px}
/* ---- step styles ---- */
.st1 .steps li{padding-left:118px}.st1 .steps li::before{background:none;color:${t.accent};opacity:.22;font-size:62px;width:auto;height:auto;top:6px;left:22px}
.st2 .steps{border-left:2px solid ${t.ink}22;margin-left:18px}.st2 .steps li{background:transparent;border:0;border-radius:0;padding:14px 0 14px 44px;margin:0}
.st2 .steps li::before{left:-13px;top:16px;width:24px;height:24px;font-size:12px;background:${t.paper};color:${t.accent};box-shadow:inset 0 0 0 2px ${t.accent}}
/* ---- 12 layouts ---- */
.v1 .hero-in{grid-template-columns:1fr;text-align:center;padding-top:88px}.v1 .lead{margin-inline:auto}.v1 .cta{justify-content:center;padding-bottom:8px}.v1 .hero-bot{max-width:300px;margin:8px auto 0}
.v2 h1{text-transform:uppercase;font-family:"Arial Narrow",ui-sans-system,system-ui,sans-serif;font-size:clamp(52px,7.4vw,92px);line-height:.94}
.v2 .hero-in{grid-template-columns:1.55fr .45fr}.v2 .hero-bot{transform:translateY(36px)}.v2 article h2{text-transform:uppercase;font-size:24px;letter-spacing:.08em;border-top:3px solid ${t.ink};padding-top:18px}
.v3 .hero{margin:20px;border-radius:36px}.v3 .grid{grid-template-columns:repeat(3,1fr)}.v3 .card:first-child{grid-column:span 2}.v3 .steps{display:grid;grid-template-columns:1fr 1fr;gap:12px}.v3 .steps li{margin:0}
.v4 .hero-in{grid-template-columns:.72fr 1.28fr}.v4 .hero-bot{order:-1;justify-self:start}
.v5 .hero{background:${t.paper}}.v5 .hero-in{padding-top:110px}.v5 .hero-bot{max-width:190px;justify-self:end}.v5 h1{font-weight:800}
.v5 .card{background:transparent;border:0;border-top:2px solid ${t.ink}22;border-radius:0;padding:22px 4px}.v5 .btn{box-shadow:inset 0 0 0 2px ${t.ink}}
.v6 .hero-in{padding-left:11%}.v6 .wrap{grid-template-columns:1fr 230px}.v6 .toc{order:2}.v6 .grid{grid-template-columns:1fr}.v6 .card{display:grid;grid-template-columns:190px 1fr;gap:20px;align-items:baseline}
.v7 .hero-in{grid-template-columns:1fr;min-height:560px;align-content:center;padding-bottom:72px}.v7 .hero-in>div{max-width:58%}.v7 .hero-bot{position:absolute;right:-30px;bottom:0;width:min(46%,520px)}
.v8 .hero{border-top:10px solid ${t.ink}}.v8 h1{font-size:clamp(34px,4.4vw,50px)}.v8 .meta{background:${t.ink};color:${t.paper};max-width:none;justify-content:center}
.v8 article{counter-reset:sec}.v8 article h2{counter-increment:sec}.v8 article h2::before{content:"0" counter(sec) "  ";color:${t.accent}}
.v9 .hero{margin:16px;border-radius:48px}.v9 .card,.v9 .steps li,.v9 details{border-radius:32px}.v9 figure img,.v9 .band,.v9 .brief{border-radius:40px}.v9 .rel a{border-radius:32px}
.v10 .hero-in{grid-template-columns:1fr 170px;padding-top:40px;align-items:center}.v10 h1{font-size:clamp(30px,3.8vw,44px)}.v10 .lead{font-size:17px}.v10 .cta{padding-bottom:40px}
.v10 .wrap{grid-template-columns:minmax(0,820px);justify-content:center}.v10 .toc{display:none}.v10 .hero-bot{width:170px}
.v11 .hero{background:#14100d;color:#fff7f0}.v11 .btn{background:#fff7f0;color:#14100d}.v11 .btn.ghost{background:transparent;color:#fff7f0;box-shadow:inset 0 0 0 2px #fff7f066}
.v11 .hero-bot{filter:drop-shadow(0 0 44px ${t.bg}88)}.v11 .band{background:#14100d;color:#fff7f0}.v11 .band .btn{background:#fff7f0;color:#14100d}
@media(max-width:860px){.v3 .hero,.v9 .hero{margin:10px;border-radius:28px}.v3 .steps{grid-template-columns:1fr}.v3 .card:first-child{grid-column:auto}
.v6 .hero-in{padding-left:24px}.v6 .wrap{grid-template-columns:1fr}.v6 .card{grid-template-columns:1fr}.v7 .hero-in{min-height:0}.v7 .hero-in>div{max-width:100%}
.v7 .hero-bot{position:static;width:260px;margin:0 auto}.v4 .hero-in{grid-template-columns:1fr}.v4 .hero-bot{order:0;margin:0 auto}.v10 .hero-in{grid-template-columns:1fr}.v10 .hero-bot{margin:0 auto}}
`;
function shell(origin:string,path:string,title:string,desc:string,body:string,ld:unknown[],t:typeof THEMES[number],image:string,cls="v0 pat5 st0 ty0",fp=""){
 const url=origin+path;
 return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} | Ceyo</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${esc(url)}"><meta property="og:type" content="article"><meta property="og:site_name" content="Ceyo"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(image)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Ceyo — your personal AI bots"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${esc(image)}"><meta name="twitter:image:alt" content="Ceyo — your personal AI bots"><link rel="icon" href="/favicon.ico?v=ceyo-official-2" sizes="16x16 32x32 48x48 64x64"><link rel="icon" type="image/png" sizes="192x192" href="/app-icon-192.png?v=ceyo-official-2"><link rel="apple-touch-icon" sizes="180x180" href="/app-icon-180.png?v=ceyo-official-2"><style>${CSS(t)}</style>${ld.map(x=>`<script type="application/ld+json">${JSON.stringify(x).replace(/</g,"\\u003c")}</script>`).join("")}</head><body class="${cls}" data-design="${fp}"><a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="top-in"><a class="logo" href="/"><img src="/brand/ceyo-ghost-${t.dark?"light":"dark"}-192.png" alt="Ceyo bot" width="34" height="34">CEYO</a><nav><a href="/guides">Guides</a><a href="/compare">Compare</a><a href="/pricing">Pricing</a></nav></div></header>
<main id="main">${body}</main>
<footer><div class="foot"><a href="/">Ceyo</a><a href="/guides">All guides</a><a href="/pricing">Pricing</a><a href="/compare">Compare AI tools</a><a href="/countries">Ceyo by country</a><span>Free to start, no card. Monthly intro pricing by plan for months one to three — Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36 — then the regular price from month four. Plus $20/month, Pro $60/month, Ultra $120/month; in Egypt from EGP 350/month.</span><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/subscription-terms">Subscription &amp; refunds</a><a href="/cookies">Cookies</a><a href="/contact">Contact</a></div></footer>
</body></html>`;
}
export function guidePage(p:GuidePage,origin:string):string{
 const d=guideDesign(p); const t=d.theme; const img=origin+"/og-image.jpg";
 const related=GUIDE_PAGES.filter(x=>x.slug!==p.slug&&(x.useCase===p.useCase||x.intent===p.intent)).slice(0,6);
 const uc=p.useCase, UC=cap(uc);
 const faqs=[
  [`What is the best way to use an AI agent for ${uc}?`,`Give it a clear outcome, the source material (${p.inputs}), and a review step. Ceyo bots work in a cloud workspace for the task, so the job keeps running after you close the app and the result lands in chat or Telegram.`],
  [`Can I start free?`,`Yes. Ceyo is free to start with one bot and no card. Monthly intro pricing by plan for months one to three — Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36 — then the regular price from month four. Paid plans are Plus $20/month, Pro $60/month and Ultra $120/month (in Egypt from EGP 350/month) for more bots and more browser time; only Ultra raises the daily usage allowance.`],
  [`What do I get back from ${uc} automation?`,`You get ${p.outputs} — with sources where the work is research, so you can check the claims instead of trusting a summary.`],
  [`What goes wrong most often with ${uc}?`,`The classic failure is ${p.pitfall}. The fix is a written brief, real inputs, and approving the output before anything is sent or published.`],
  [`Is Ceyo a chatbot or an agent?`,`An agent. A chatbot answers while you watch; a Ceyo bot plans the steps, browses, writes files or code, follows routines, and reports back when the work is done.`]];
 const words=(p.job+" "+p.inputs+" "+p.outputs).split(" ").length;
 const body=`
<section class="hero"><div class="hero-in"><div>
<p class="kicker">${esc(p.intent)} · ${esc(UC)}</p>
<h1>${esc(p.title)}</h1>
<p class="lead">Most tools answer questions about ${esc(uc)}. An AI agent does the work: it can ${esc(p.job)}, keep going in the background, and hand you ${esc(p.outputs)}. This is the complete setup — the brief to copy, the workflow, the costs, and the mistakes that waste money.</p>
<div class="cta"><a class="btn" href="/pricing">Free to start, no card</a><a class="btn ghost" href="/compare">Compare AI agents</a></div>
</div><img class="hero-bot" src="/brand/ceyo-char.webp" alt="Ceyo bot — your personal AI agent for ${esc(uc)}" width="420" height="370" fetchpriority="high"></div></section>
<div class="meta"><span>Updated ${esc(p.date)}</span><span>By the Ceyo team</span><span>Free to start, no card</span></div>
<div class="wrap">
<aside class="toc"><p>On this page</p>
<a href="#what-good-looks-like">What good looks like</a><a href="#workflow">The workflow</a><a href="#brief">Copy this brief</a><a href="#example">A week with the bot</a><a href="#scorecard">How to judge tools</a><a href="#costs">Costs, honestly</a><a href="#faq">FAQ</a><a href="#keep-reading">Keep reading</a></aside>
<article>
<h2 id="what-good-looks-like">What good ${esc(uc)} looks like</h2>
<p>For ${esc(uc)}, good output is not a wall of text. It is ${esc(p.outputs)}, built from ${esc(p.inputs)}, with the reasoning visible enough that you can spot a wrong assumption in seconds. That is the bar to judge any AI agent against — including Ceyo. If a tool cannot show its sources, cannot keep working after you close the tab, and cannot repeat the job on a schedule, it is a chatbot with better marketing.</p>
<div class="grid">
<div class="card"><h3>You give it</h3><p>${esc(cap(p.inputs))} — the real material, not a summary of it.</p></div>
<div class="card"><h3>It does</h3><p>${esc(cap(p.job))}, step by step, in a cloud workspace for the task.</p></div>
<div class="card"><h3>You get back</h3><p>${esc(cap(p.outputs))}, ready to review and use.</p></div>
</div>
<figure><img src="${guideImagePath(p)}" alt="${esc(p.title)} — Ceyo bot poster" width="1200" height="630" loading="lazy"><figcaption>${esc(UC)} with a Ceyo bot: ${esc(p.job)}, without you watching a chat window.</figcaption></figure>
<h2 id="workflow">The ${esc(uc)} workflow, step by step</h2>
<ol class="steps">
<li><strong>Write the outcome in one sentence.</strong> Not "help with ${esc(uc)}" but the finished thing you want: ${esc(p.outputs)}.</li>
<li><strong>Hand over the real inputs.</strong> Give the bot ${esc(p.inputs)}. Agents fail on missing context far more often than on model quality.</li>
<li><strong>Let it plan, then approve the plan.</strong> A Ceyo bot breaks the job into steps across a cloud workspace, browser and connected apps. Check the plan before it spends effort in the wrong direction.</li>
<li><strong>Review against sources.</strong> Ask for links and evidence next to every claim that matters. Reject ${esc(p.pitfall)} on sight.</li>
<li><strong>Turn it into a routine.</strong> Once the output is right, schedule it — daily, weekly, or on a trigger — so ${esc(uc)} happens without you remembering.</li>
</ol>
<div class="brief" id="brief"><h3>Copy this brief</h3><p>"You are my agent for ${esc(uc)}. Your job: ${esc(p.job)}. Use ${esc(p.inputs)}. Deliver ${esc(p.outputs)}. Show sources for factual claims, flag anything you could not verify, and stop for my approval before sending or publishing anything. Avoid ${esc(p.pitfall)}."</p></div>
<h2 id="example">A week of ${esc(uc)} with the bot running</h2>
<p><strong>Monday.</strong> You paste the brief above into a new Ceyo bot and attach ${esc(p.inputs)}. The bot replies with a plan, not a paragraph: what it will check, in what order, and what it needs from you. You approve it from your phone in under a minute.</p>
<p><strong>Midweek.</strong> While you are in meetings — or asleep — the bot is working in its cloud workspace. It browses, reads, drafts and files things away. When it hits a judgement call, it asks; when it finishes a chunk, it reports in chat or Telegram with sources attached, so ${esc(p.outputs)} arrives as something you can verify, not something you have to trust.</p>
<p><strong>Friday.</strong> You review the finished work, correct one assumption, and tell the bot to remember it. Then you set the routine: same job, same standard, every week. That is the difference between an agent and a chatbot — the second week costs you almost no attention at all, and ${esc(p.pitfall)} gets caught by the checklist you built together instead of by a customer.</p>
<h2 id="scorecard">How to judge any ${esc(uc)} tool</h2>
<table><caption style="text-align:left;padding:14px 18px 0;color:${t.muted}">How to judge tools for ${esc(uc)}</caption><tr><th scope="col">Question</th><th scope="col">Why it matters</th><th scope="col">Ceyo</th></tr>
<tr><td>Does it keep working after you close the app?</td><td>${esc(UC)} is background work, not a chat.</td><td>Yes — background work in a cloud workspace</td></tr>
<tr><td>Does it show sources?</td><td>Unverifiable output is a liability.</td><td>Sources next to factual claims</td></tr>
<tr><td>Can it repeat on a schedule?</td><td>One-off answers do not compound.</td><td>Routines: daily, weekly, triggers</td></tr>
<tr><td>Can a team split the work?</td><td>Research, production and checking differ.</td><td>Specialist bots, one chat</td></tr>
<tr><td>Can you start without a card?</td><td>Proof before payment.</td><td>Free to start, no card</td></tr></table>
<ul class="check">
<li>Start with one bot and one real job — not a tour of features.</li>
<li>Judge the first output against ${esc(p.outputs)}, nothing vaguer.</li>
<li>Keep approval on anything that leaves the building: sends, posts, payments.</li>
<li>Write corrections back into the bot's memory so week two is better than week one.</li>
</ul>
<h2 id="costs">Costs, honestly</h2>
<p>Start free with one bot, no card; monthly intro pricing by plan for months one to three — Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36 — then the regular price from month four. When ${esc(uc)} becomes daily work, Plus is $20/month, Pro $60/month and Ultra $120/month. Compare that with the hours ${esc(uc)} eats every week, or with hiring it out — and compare Ceyo against other agents on the <a href="/compare">comparison pages</a> before you pay anyone.</p>
<div class="band"><div><h2>Put a bot on ${esc(uc)} today</h2><p>Free to start, no card. Your first bot is working in minutes — in chat, Telegram, or by voice in the app, in your own language.</p><a class="btn" href="/pricing">Start free</a></div><img src="/brand/ceyo-char.webp" alt="Ceyo bot" width="180" height="159" loading="lazy"></div>
<h2 id="faq">FAQ</h2>
${faqs.map(([q,a])=>`<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}
<h2 id="keep-reading">Keep reading</h2>
<div class="rel">${related.map(r=>`<a href="/guides/${r.slug}"><img src="${guideImagePath(r)}" alt="${esc(r.title)}" width="1200" height="630" loading="lazy"><span>${esc(r.title)}</span></a>`).join("")}</div>
</article></div>`;
 const ld=[{"@context":"https://schema.org","@type":"Article",headline:p.title,description:p.desc,image:[img],datePublished:p.date,dateModified:p.date,author:{"@type":"Organization",name:"Ceyo",url:origin},publisher:{"@type":"Organization",name:"Ceyo",url:origin,logo:{"@type":"ImageObject",url:origin+"/brand/ceyo-ghost-dark-512.png"}},mainEntityOfPage:origin+"/guides/"+p.slug},
 {"@context":"https://schema.org","@type":"FAQPage",mainEntity:faqs.map(([q,a])=>({"@type":"Question",name:q,acceptedAnswer:{"@type":"Answer",text:a}}))},
 {"@context":"https://schema.org","@type":"BreadcrumbList",itemListElement:[{"@type":"ListItem",position:1,name:"Ceyo",item:origin},{"@type":"ListItem",position:2,name:"Guides",item:origin+"/guides"},{"@type":"ListItem",position:3,name:p.title,item:origin+"/guides/"+p.slug}]}];
 return shell(origin,"/guides/"+p.slug,p.title,p.desc,body,ld,t,img,`v${d.layout} pat${d.pattern} st${d.steps} ty${d.type}`,d.fingerprint);
}
export function guidesIndex(origin:string):string{
 const t=THEMES[0];
 const items=GUIDE_PAGES.slice(-300).reverse().map(p=>`<a href="/guides/${p.slug}"><img src="${guideImagePath(p)}" alt="${esc(p.title)}" width="1200" height="630" loading="lazy"><span>${esc(p.title)}</span></a>`).join("");
 const shown=GUIDE_PAGES.slice(-300).reverse();
 const body=`<section class="hero"><div class="hero-in"><div><p class="kicker">Guides</p><h1>AI agent guides</h1><p class="lead">Agentic AI, autonomous AI agents and personal AI assistants — complete, practical pages for real work. Each guide stands on its own: workflow, brief, costs and FAQ. Free to start, no card.</p><div class="cta"><a class="btn" href="/pricing">Free to start, no card</a><a class="btn ghost" href="/compare">Compare AI agents</a></div></div><img class="hero-bot" src="/brand/ceyo-char.webp" alt="Ceyo bot — personal AI agent" width="420" height="370"></div></section>
<div class="wrap" style="grid-template-columns:1fr"><article>
<h2>What these guides cover</h2>
<p>People search for the best AI agent, a free AI agent, a personal AI assistant or an autonomous agent for a specific job — market research, SEO audits, coding, lead generation, support, content and more. Every Ceyo guide answers that search directly: what good output looks like, the exact workflow, a brief you can copy, what it costs (free to start, no card; Plus $20, Pro $60, Ultra $120 a month), and the mistakes that waste money. Guides are updated as the product changes.</p>
<p>Start with the job you actually have, judge the first output against the guide's checklist, then turn the work into a routine so it repeats without you. Comparing tools first? See <a href="/compare">Ceyo vs ChatGPT, Claude, Manus and 30 more</a>, or find <a href="/countries">Ceyo in your country and language</a>.</p>
<h2>Latest guides (${shown.length} shown)</h2>
<div class="rel">${items}</div></article></div>`;
 const ld=[{"@context":"https://schema.org","@type":"CollectionPage",name:"Ceyo AI agent guides",url:origin+"/guides",description:"Practical guides to AI agents, agentic AI and personal AI assistants: workflows, examples and costs. Free to start, no card."},
 {"@context":"https://schema.org","@type":"ItemList",itemListElement:shown.slice(0,100).map((g,i)=>({"@type":"ListItem",position:i+1,name:g.title,url:origin+"/guides/"+g.slug}))},
 {"@context":"https://schema.org","@type":"BreadcrumbList",itemListElement:[{"@type":"ListItem",position:1,name:"Ceyo",item:origin},{"@type":"ListItem",position:2,name:"Guides",item:origin+"/guides"}]}];
 return shell(origin,"/guides","AI Agent Guides: Personal AI Assistants That Do Whole Projects","Practical guides to AI agents, agentic AI and personal AI assistants: workflows, examples and costs. Free to start, no card.",body,ld,t,origin+"/og-image.jpg");
}
export function guideResponse(request:Request,slug?:string):Response{
 /* /guides/$slug also matches "<slug>.svg" segments, so the page route can
    receive image requests before the $slug.svg route. Serve the image here
    too, otherwise every hero/og:image 404s. */
 if(slug?.endsWith(".svg")) return guideImageResponse(request,slug.slice(0,-4));
 const {host,origin}=requestHostOrigin(request); const base=canonicalOrigin(host,origin);
 if(!slug) return new Response(withMarketingTags(guidesIndex(base)),{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"public, max-age=3600"}});
 const p=GUIDE_PAGES.find(x=>x.slug===slug);
 if(!p) return new Response("<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"robots\" content=\"noindex,nofollow\"><title>Not found — Ceyo</title></head><body><h1>Page not found</h1><p><a href=\"/guides\">All guides</a> · <a href=\"/\">Ceyo home</a></p></body></html>",{status:404,headers:{"Content-Type":"text/html; charset=utf-8","X-Robots-Tag":"noindex, nofollow"}});
 return new Response(withMarketingTags(guidePage(p,base)),{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"public, max-age=3600"}});
}
export function guideImageResponse(request:Request,slug:string):Response{
 const {host,origin}=requestHostOrigin(request); const base=canonicalOrigin(host,origin);
 const clean=slug.endsWith(".svg")?slug.slice(0,-4):slug;
 const p=GUIDE_PAGES.find(x=>x.slug===clean);
 if(!p) return new Response("Not found",{status:404,headers:{"X-Robots-Tag":"noindex, nofollow"}});
 return new Response(guideImageSvg(p,base),{headers:{"Content-Type":"image/svg+xml; charset=utf-8","Cache-Control":"public, max-age=86400"}});
}
