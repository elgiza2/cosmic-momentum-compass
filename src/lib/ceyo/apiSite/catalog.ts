export const API_HOST="api.ceyo.si";
import { PLAN_PRICES } from "@/lib/payments/plans";
export const PLANS=([{id:"plus",name:"Plus"},{id:"pro",name:"Pro"},{id:"ultra",name:"Ultra"}] as const).map((p)=>({...p,price:PLAN_PRICES[p.id].monthly ?? 0}));
export const MODELS=[
 {id:"ceyo-text",kind:"text",name:"Ceyo Text",desc:"Chat and reasoning, OpenAI-compatible"},
 {id:"ceyo-voice",kind:"voice",name:"Ceyo Voice",desc:"Speech to text and text to speech"},
 {id:"ceyo-image",kind:"image",name:"Ceyo Image",desc:"Image generation and editing"},
 {id:"ceyo-video",kind:"video",name:"Ceyo Video",desc:"Video generation jobs"},
] as const;
export const isApiHost=(h:string)=>h.split(":")[0].toLowerCase()===API_HOST;
export const hashKey=async(k:string)=>{const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(k));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("")};
export const newApiKey=()=> "ceyo_live_"+[...crypto.getRandomValues(new Uint8Array(24))].map(x=>x.toString(16).padStart(2,"0")).join("");
export const STARTUP={credits:150000,subscription:"Annual Ceyo subscription included",terms:["For early-stage startups building with Ceyo API","Credits are API usage credit, not cash, non-transferable","One grant per company; Ceyo may verify company details","Unused credits expire 12 months after approval","Abuse, resale or spam ends the grant immediately"]};
