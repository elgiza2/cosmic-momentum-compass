/** Real docs catalogue — slugs MUST match DocsPage, the sitemap and the
 *  markdown files in src/content/docs. The previous catalogue listed
 *  API-doc slugs (quick-start, authentication, …) that exist nowhere, so
 *  hostRouting 404'd every real /docs/<slug> in the sitemap (Dec 28). */
import overviewMd from "@/content/docs/overview.md?raw";
import getStartedMd from "@/content/docs/get-started.md?raw";
import botsMd from "@/content/docs/bots.md?raw";
import chatMd from "@/content/docs/chat-and-collaboration.md?raw";
import computerMd from "@/content/docs/computer-and-apps.md?raw";
import skillsMd from "@/content/docs/skills-routines-and-automations.md?raw";
import mobileMd from "@/content/docs/mobile.md?raw";
import sharedMd from "@/content/docs/shared-bots.md?raw";
import teamsMd from "@/content/docs/teams-and-enterprises.md?raw";

export const DOC_CATALOGUE = [
  { slug: "overview", label: "Overview", source: overviewMd },
  { slug: "get-started", label: "Get started", source: getStartedMd },
  { slug: "bots", label: "Bots", source: botsMd },
  { slug: "chat-and-collaboration", label: "Chat", source: chatMd },
  { slug: "computer-and-apps", label: "Computer & apps", source: computerMd },
  { slug: "skills-routines-and-automations", label: "Skills & routines", source: skillsMd },
  { slug: "mobile", label: "Mobile", source: mobileMd },
  { slug: "shared-bots", label: "Shared bots", source: sharedMd },
  { slug: "teams-and-enterprises", label: "Teams", source: teamsMd },
] as const;

const DOC_DESCRIPTIONS: Record<string, string> = {
  overview: "Overview of Ceyo docs: personal AI bots with names, jobs and memory that work across the web and your connected apps, always asking your approval first.",
  "get-started": "Create your Ceyo account with Google or email, free with no card, then message your first bot and give it a task. A short guide to your first bot.",
  bots: "Create and manage Ceyo bots: give each bot a clear job, name it by the work it does, and describe the sources and tools it may use.",
  "chat-and-collaboration": "Chat with Ceyo bots by text, dictation, attachments or voice, and collaborate in groups where bots split projects and report results.",
  "computer-and-apps": "How Ceyo cloud computers and apps work: bots run code, handle files and browse the web, and finished files arrive in chat as downloads.",
  "skills-routines-and-automations": "Skills, routines and automations in Ceyo: playbooks bots load for research, writing, coding and marketing, plus scheduled recurring work.",
  mobile: "Ceyo on mobile: Android APK download and setup, using Ceyo in your phone browser, and what is — and is not — available on iOS today.",
  "shared-bots": "Shared bots and bot groups in Ceyo: give a group a whole project and let members split the work, hand over results and report back.",
  "teams-and-enterprises": "Ceyo for teams and enterprises: built for individuals and small teams today, with one account, a team workspace and shared bots.",
};
export type DocEntry = { slug: string; label: string; title: string; description: string; source: string };
export const DOCS: DocEntry[] = DOC_CATALOGUE.map((doc) => ({
  slug: doc.slug,
  label: doc.label,
  title: `${doc.label} — Ceyo Docs`,
  description: DOC_DESCRIPTIONS[doc.slug] ?? `${doc.label} documentation for Ceyo.`,
  source: doc.source,
}));
export function docPath(slug: string) { return slug === "overview" ? "/docs" : "/docs/" + slug; }
export function findDoc(slug: string | undefined) { return DOCS.find((doc) => doc.slug === (slug ?? "overview")); }
