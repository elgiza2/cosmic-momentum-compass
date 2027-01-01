import {describe,it,expect} from "vitest";import {readFileSync} from "fs";const read=(p:string)=>readFileSync(p,"utf8");
describe("p13",()=>{
 it("drawer beats display none aligned 860",()=>{const c=read("src/styles/agent-hub.css");expect(c).toContain("@media (max-width:860px)");expect(c).toContain(".agent-hub.drawer-open .hub-home{display:flex");expect(c).not.toContain("@media (max-width:820px)")});
 it("homepage trial: no drawer scrim",()=>{const t=read("src/pages/agent/AgentHubPage.tsx");expect(t).not.toContain("hub-drawer-scrim");expect(t).toContain('id="hub-homepage"');expect(t).not.toContain('aria-controls="hub-drawer"')});
 it("static seo same bg font",()=>{const t=read("src/routes/index.tsx");expect(t).toContain('background: "#0a0a0a"');expect(t).not.toContain('background: "#ffffff"');expect(t).toContain("Readex Pro")});
 it("fonts once",()=>{const t=read("src/routes/__root.tsx");expect(t.match(/family=Cairo/g)).toHaveLength(1);expect(t.match(/family=Readex/g)).toHaveLength(1)});
});
