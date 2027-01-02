/** 20 SEO landing pages (12 package + 8 trend, 31 Dec 2026) x 10 site
 *  languages, rendered with the real main landing template (buildLanding).
 *  Copy rules: prices verbatim, "Free to start, no card", no token numbers,
 *  no trial wording, no invented customers/stats/ratings. */
import ar from "./i18n/ar.json"; import es from "./i18n/es.json"; import fr from "./i18n/fr.json";
import de from "./i18n/de.json"; import pt from "./i18n/pt.json"; import ru from "./i18n/ru.json";
import tr from "./i18n/tr.json"; import hi from "./i18n/hi.json"; import zh from "./i18n/zh.json";

export const SEO_PRICING =
  "Free to start, no card. Plus $20/month, Pro $60/month, Ultra $120/month. In Egypt, plans start from EGP 350/month.";

export type SeoPage = {
  slug: string; title: string; description: string; h1: string; kicker: string;
  lede: string; sections: Array<[string, string]>;
  faq: Array<[string, string]>; links: string[];
};

const ENTITY = "Ceyo at ceyo.si is a personal AI bot team for whole projects. It is not ceyo.ai.";

export const SEO_PAGES: SeoPage[] = [
  { slug: "personal-ai-assistant", title: "Personal AI Assistant That Does Whole Projects | Ceyo",
    description: "Ceyo is a personal AI assistant team that researches, writes, codes, and designs whole projects in a cloud workspace. Free to start, no card.",
    h1: "A personal AI assistant that finishes projects, not just answers", kicker: "PERSONAL AI ASSISTANT",
    lede: "Not a chat window: a small team of bots, each with its own computer, working in parallel on one project until it is done.",
    sections: [
      ["What “personal” means here", "Your bots, your projects, your workspace. The team is organized around your work and your instructions, not a shared queue of strangers' prompts."],
      ["Delegate a whole outcome", "Hand over a report, a site, a launch plan, or a content batch as one brief. The team splits it, works the parts in parallel, and brings back finished work to review."],
      ["How a project runs", "Brief, then plan, then parallel work, then review, then delivery. You approve direction and final output; the execution in between is the team's job."],
      ["What you can hand over today", "Research, writing, code, design, video, and admin work — the recurring project load that normally waits for a free afternoon that never comes."],
    ],
    faq: [
      ["What is a personal AI assistant?", "Software that takes on tasks for one person. Ceyo goes further: a team of AI bots that carries a whole project from brief to finished work."],
      ["Is Ceyo free to start?", "Yes. Free to start, no card required."],
      ["How is Ceyo different from a chatbot?", "A chatbot answers in a chat. Ceyo bots work in a cloud workspace, in parallel, and deliver finished project files and results."],
      ["Is ceyo.si the same as ceyo.ai?", `No. ${ENTITY}`],
    ],
    links: ["/ai-bot-team", "/ai-project-assistant", "/pricing", "/about"] },
  { slug: "ai-research-assistant", title: "AI Research Assistant for Deep, Cited Work | Ceyo",
    description: "Give Ceyo a research question and get a structured, source-backed report from a team of AI bots working in parallel. Free to start, no card.",
    h1: "An AI research assistant that reads widely and reports clearly", kicker: "AI RESEARCH ASSISTANT",
    lede: "Parallel research: different bots cover different angles at once, then one report reconciles agreements and conflicts instead of stacking summaries.",
    sections: [
      ["The problem with one-search answers", "A single search returns a single angle. Important questions deserve wider coverage, and contradictions between sources are exactly what a summary hides."],
      ["How Ceyo researches", "The question is split, sources are gathered from several angles at once, claims are cross-checked, and the result is synthesized into one structured report."],
      ["What you receive", "A report, a comparison table where it helps, the source list behind the claims, and the open questions that still need a human decision."],
      ["Example briefs", "A market scan, a competitor teardown, a literature overview, or a vendor shortlist — briefed in plain language, delivered as finished work."],
    ],
    faq: [
      ["What can an AI research assistant do?", "Gather sources, compare claims, and produce a structured report. Ceyo does this with several bots in parallel so coverage is wider and contradictions surface early."],
      ["Does Ceyo cite sources?", "Yes — research deliverables include the sources used so you can verify claims yourself."],
      ["Can I start free?", "Yes. Free to start, no card required."],
    ],
    links: ["/personal-ai-assistant", "/ai-agents-for-founders", "/pricing", "/guides"] },
  { slug: "autonomous-ai-agents-for-projects", title: "Autonomous AI Agents That Run Whole Projects | Ceyo",
    description: "Ceyo's autonomous AI agents plan, execute, and deliver whole projects in a cloud workspace while you review the results. Free to start, no card.",
    h1: "Autonomous AI agents, pointed at a finished project", kicker: "AUTONOMOUS AI AGENTS",
    lede: "Autonomy with a finish line: agents are organized as a team around one deliverable, with human review before anything ships.",
    sections: [
      ["What autonomy should mean", "Plan, act, check, deliver — not loop forever. The work is scoped to a finished project, so progress is measured by what lands, not by activity."],
      ["Team structure", "Specialist bots work in parallel in one shared workspace, coordinated around the same brief instead of drifting into separate threads."],
      ["Guardrails", "You approve direction and final output. Nothing publishes itself, and sensitive steps wait for your say-so."],
      ["Good first projects", "A research report, a landing page, a content system, or a data cleanup — one clear deliverable to judge the team by."],
    ],
    faq: [
      ["What are autonomous AI agents?", "AI systems that can plan and carry out multi-step work with limited prompting. In Ceyo they work as a bot team on a whole project."],
      ["Do I stay in control?", "Yes. You set the brief and review the delivery; agents do the execution in between."],
      ["How much does Ceyo cost?", "Free to start, no card. Plus $20/month, Pro $60/month, Ultra $120/month."],
    ],
    links: ["/ai-bot-team", "/ai-agents-for-business", "/pricing", "/about"] },
  { slug: "ai-agents-for-business", title: "AI Agents for Business: A Bot Team for Whole Projects | Ceyo",
    description: "Give your business a team of AI agents for research, content, code, and operations projects — without hiring first. Free to start, no card.",
    h1: "AI agents for business, without the hiring cycle", kicker: "AI AGENTS FOR BUSINESS",
    lede: "One subscription behaves like a small cross-functional team — research, writing, code, and design — instead of five separate point tools.",
    sections: [
      ["Where businesses lose weeks", "Research, content, sites, reports, and follow-ups queue behind the same few people. The work is not hard; it is parallel, and headcount is serial."],
      ["One team, many functions", "A brief becomes finished work: the team splits it across specialists and delivers one reviewed result instead of fragments to assemble."],
      ["Use cases by function", "Marketing research and content, operations reports, product pages, and support content — project-shaped work across the business."],
      ["Start with one project", "Pick one real project, measure the output, then expand. No hiring cycle, no long rollout before the first result."],
    ],
    faq: [
      ["What can AI agents do for a business?", "Run whole projects — market research, content production, landing pages, reports — in parallel, with your team reviewing results."],
      ["Do I need technical staff to use Ceyo?", "No. You brief in plain language and review deliverables."],
      ["Is there a free start?", "Yes. Free to start, no card required."],
    ],
    links: ["/ai-agents-for-founders", "/ai-automation-assistant", "/pricing", "/about"] },
  { slug: "telegram-ai-bot-team", title: "Telegram AI Bot Team for Whole Projects | Ceyo",
    description: "Run a team of AI bots from Telegram: brief a project in chat and get finished research, writing, code, and design back. Free to start, no card.",
    h1: "Your AI bot team, inside Telegram", kicker: "TELEGRAM AI BOT TEAM",
    lede: "Not a single-purpose Telegram bot: a full bot team behind one chat, doing project work in a cloud workspace.",
    sections: [
      ["Why Telegram", "Brief from your phone and get progress and files back in chat, where you already are. No new dashboard to learn before the first project."],
      ["Behind the chat", "Research, writing, code, design, and video specialists work in parallel in a cloud workspace; the chat is how you brief and review them."],
      ["Example flows", "“Research these competitors”, “draft this launch”, “build this page” — each becomes a project the team carries to a finished deliverable."],
      ["When work gets bigger", "Larger deliverables are reviewed in the web workspace, with the same team and the same project history."],
    ],
    faq: [
      ["Can I use Ceyo from Telegram?", "Yes — you can brief and follow your bot team from Telegram, and review larger work in the web workspace."],
      ["Is it one bot or a team?", "A team. Different bots handle research, writing, code, and design in parallel."],
      ["Is ceyo.si the same as ceyo.ai?", `No. ${ENTITY}`],
    ],
    links: ["/ai-bot-team", "/personal-ai-assistant", "/pricing"] },
  { slug: "ai-bot-team", title: "AI Bot Team: Specialists Working in Parallel | Ceyo",
    description: "Ceyo is an AI bot team — research, writing, code, design, and video bots working in parallel on your whole project. Free to start, no card.",
    h1: "One brief. A whole AI bot team.", kicker: "AI BOT TEAM",
    lede: "The team is the product: parallel specialists with their own computers, coordinated around one deliverable.",
    sections: [
      ["Why one bot is a bottleneck", "One thread does one thing at a time and you assemble the pieces. Real projects have parallel parts that should not wait for each other."],
      ["Meet the model", "Specialists work in parallel in a shared workspace and deliver as one team, cross-checking each other's work along the way."],
      ["A project end to end", "You brief the outcome, the team plans and splits it, specialists execute in parallel, and you review the finished delivery."],
      ["What teams are good at", "Launches, reports, sites, and content systems — broad projects where research, writing, code, and design all matter at once."],
    ],
    faq: [
      ["What is an AI bot team?", "Several specialized AI bots working in parallel on one project, each handling the part it is best at."],
      ["How is this different from one AI assistant?", "Parallel specialists finish broader projects faster and cross-check each other's work."],
      ["Can I start free?", "Yes. Free to start, no card required."],
    ],
    links: ["/autonomous-ai-agents-for-projects", "/personal-ai-assistant", "/pricing", "/about"] },
  { slug: "ai-agents-for-freelancers", title: "AI Agents for Freelancers: Deliver Bigger Projects | Ceyo",
    description: "Freelancers use Ceyo's AI bot team to research, draft, code, and design in parallel — and take on projects bigger than one person. Free to start, no card.",
    h1: "AI agents for freelancers who want bigger projects", kicker: "AI AGENTS FOR FREELANCERS",
    lede: "A back-office team on subscription: research, first drafts, code, and design in parallel while you own client relationships and final quality.",
    sections: [
      ["The freelancer ceiling", "The limit is hours, not skill. Bigger projects need parallel hands, and subcontractors add management work of their own."],
      ["Delegate the parallel work", "Research, drafts, variants, and builds run at the same time, so your hours go to judgment, taste, and the client."],
      ["Keep your voice", "You brief, review, and deliver under your name. The team is your back office, not your replacement."],
      ["Project ideas", "Client research packs, site builds, content batches, and proposals — work that normally needs a small team."],
    ],
    faq: [
      ["How do AI agents help freelancers?", "They run research, drafting, code, and design in parallel so one freelancer can deliver work that normally needs a small team."],
      ["Will clients know?", "You review and deliver everything yourself; Ceyo is your back office."],
      ["What does it cost?", "Free to start, no card. Plus $20/month, Pro $60/month, Ultra $120/month."],
    ],
    links: ["/ai-agents-for-business", "/ai-project-assistant", "/pricing"] },
  { slug: "ai-agents-for-founders", title: "AI Agents for Founders: A Team Before You Hire | Ceyo",
    description: "Founders use Ceyo's AI bot team for market research, landing pages, content, and product work — a team before the first hire. Free to start, no card.",
    h1: "AI agents for founders, before the first hire", kicker: "AI AGENTS FOR FOUNDERS",
    lede: "Founder-shaped work: validation research, positioning, landing pages, launch content, and investor materials from one brief each.",
    sections: [
      ["The founder bottleneck", "Everything, in sequence, through one person. Research waits for the page, the page waits for content, and the launch waits for all of it."],
      ["Parallelize", "Research runs while the page is built while content is drafted. The same week produces what used to take a month of evenings."],
      ["Founder use cases", "A market scan, a competitor teardown, an MVP site, a launch kit — each briefed once and delivered finished."],
      ["You decide", "The team executes and you review. Direction, taste, and final calls stay with the founder."],
    ],
    faq: [
      ["What can AI agents do for a founder?", "Run whole projects — research, sites, content, reports — in parallel, so a solo founder moves like a small team."],
      ["Do I need to be technical?", "No. Brief in plain language; review finished work."],
      ["Is there a free start?", "Yes. Free to start, no card required."],
    ],
    links: ["/ai-research-assistant", "/ai-agents-for-business", "/pricing", "/about"] },
  { slug: "ai-project-assistant", title: "AI Project Assistant That Carries Work to Done | Ceyo",
    description: "Ceyo is an AI project assistant team that plans and executes whole projects — research, writing, code, design — until delivery. Free to start, no card.",
    h1: "An AI project assistant that carries work to done", kicker: "AI PROJECT ASSISTANT",
    lede: "Not project-management software: the assistant does the project work itself, with status you can follow and deliverables you can review.",
    sections: [
      ["Managing tasks is not finishing them", "Boards and lists organize work; they do not do it. Ceyo's team executes the research, writing, code, and design behind the tasks."],
      ["Brief to delivery", "Brief, plan, parallel execution, review, delivery — one flow from outcome described to outcome in hand."],
      ["Follow without micromanaging", "Progress is visible in your workspace, so you check in on results instead of steering every prompt."],
      ["Project types", "Reports, launches, sites, content systems, and cleanups — whole projects with a clear finish line."],
    ],
    faq: [
      ["What is an AI project assistant?", "An assistant that helps run a project. Ceyo's bot team also does the underlying research, writing, code, and design work."],
      ["How do I track progress?", "You follow the project in your workspace and review deliverables as they land."],
      ["Can I start free?", "Yes. Free to start, no card required."],
    ],
    links: ["/personal-ai-assistant", "/ai-bot-team", "/pricing"] },
  { slug: "ai-automation-assistant", title: "AI Automation Assistant for Recurring Work | Ceyo",
    description: "Turn recurring research, content, and reporting work into projects your Ceyo bot team runs for you. Free to start, no card.",
    h1: "An AI automation assistant for the work that repeats", kicker: "AI AUTOMATION ASSISTANT",
    lede: "Automation by brief, not by flowchart: describe the recurring outcome once; the bot team runs it as a project each cycle, with human review.",
    sections: [
      ["Why workflow builders stall", "Setup, maintenance, and edge cases eat the time automation was supposed to save, especially for knowledge work that changes shape each cycle."],
      ["Brief-based automation", "Outcome, sources, format, cadence — described once in plain language. The team handles execution each time it runs."],
      ["Recurring examples", "A competitor watch, a content batch, a weekly report, lead research — the work that repeats and quietly eats the week."],
      ["Review before it goes out", "Nothing ships itself. You review each cycle's delivery before it reaches anyone else."],
    ],
    faq: [
      ["What can an AI automation assistant automate?", "Recurring knowledge work — research updates, content production, reports — run as projects by Ceyo's bot team."],
      ["Do I need to build workflows?", "No. You describe the outcome; the team handles execution."],
      ["Is ceyo.si the same as ceyo.ai?", `No. ${ENTITY}`],
    ],
    links: ["/ai-agents-for-business", "/ai-project-assistant", "/pricing"] },
  { slug: "chatgpt-alternative-for-whole-projects", title: "ChatGPT Alternative for Whole Projects | Ceyo",
    description: "Looking for a ChatGPT alternative that finishes whole projects? Ceyo's bot team researches, writes, codes, and designs in parallel. Free to start, no card.",
    h1: "A ChatGPT alternative built for whole projects", kicker: "CHATGPT ALTERNATIVE",
    lede: "Chat answers vs. project delivery: parallel specialists, a cloud workspace, and finished files instead of copy-pasting from a chat.",
    sections: [
      ["Where chat hits its limit", "One thread, one pair of hands, and you assemble everything yourself. That is fine for answers and painful for projects."],
      ["The team model", "Parallel bots in a shared workspace, coordinated around one delivery — research, writing, code, and design at the same time."],
      ["Same brief, two outcomes", "An answer to read, or a finished project to review. Ceyo is built for the second."],
      ["When chat is enough", "Quick questions and single drafts belong in chat. When the work has parallel parts and a finish line, a team fits better."],
    ],
    faq: [
      ["What is a good ChatGPT alternative for projects?", "If you need finished work rather than answers, Ceyo's AI bot team runs whole projects in parallel and delivers completed results."],
      ["Can I try Ceyo free?", "Yes. Free to start, no card required."],
      ["How much does Ceyo cost after that?", "Free to start, no card. Plus $20/month, Pro $60/month, Ultra $120/month."],
    ],
    links: ["/ai-bot-team", "/personal-ai-assistant", "/pricing", "/compare"] },
  { slug: "manus-alternative-for-ongoing-projects", title: "Manus Alternative for Ongoing Projects | Ceyo",
    description: "A Manus alternative built as an ongoing bot team: brief whole projects, follow progress, and review finished work. Free to start, no card.",
    h1: "A Manus alternative that works like your ongoing team", kicker: "MANUS ALTERNATIVE",
    lede: "Ongoing team vs. one-off tasks: persistent bots, a shared workspace, and project after project with the same team — reachable on web and Telegram.",
    sections: [
      ["One-off tasks vs. an ongoing team", "Task agents start cold each time. A persistent team keeps your workspace, your project history, and how you like work delivered."],
      ["Continuity", "Your bots, your workspace, your history — the next project starts from context, not from a blank prompt."],
      ["Parallel specialists", "Instead of a single agent thread, specialists run research, writing, code, and design at the same time."],
      ["Brief from anywhere", "Brief from web or Telegram and review finished deliverables when they land."],
    ],
    faq: [
      ["What is a Manus alternative?", "Ceyo is an alternative built as a persistent AI bot team for whole, ongoing projects rather than single tasks."],
      ["Can I start free?", "Yes. Free to start, no card required."],
      ["Is ceyo.si the same as ceyo.ai?", `No. ${ENTITY}`],
    ],
    links: ["/autonomous-ai-agents-for-projects", "/telegram-ai-bot-team", "/pricing", "/compare"] },
  { slug: "openclaw-alternative", title: "OpenClaw Alternative: A Bot Team Without the Server | Ceyo",
    description: "An OpenClaw alternative that is ready in the cloud: Ceyo's bot team runs whole projects with no server to set up or maintain. Free to start, no card.",
    h1: "An OpenClaw alternative with no server to run", kicker: "OPENCLAW ALTERNATIVE",
    lede: "A ready cloud bot team instead of a self-hosted setup: brief a whole project and review finished work, with nothing to install or maintain.",
    sections: [
      ["No server, no setup", "Ceyo runs in a cloud workspace that is already on. There is no machine to provision, patch, or keep awake for your agents."],
      ["A team, not one agent", "Specialist bots work in parallel on research, writing, code, and design, coordinated around one deliverable."],
      ["You stay in control", "Sensitive actions wait for your approval, and nothing publishes itself. You review the finished work before it goes anywhere."],
      ["Reachable where you are", "Brief and follow your team from the web or Telegram, and review larger deliverables in the workspace."],
    ],
    faq: [
      ["What is an OpenClaw alternative?", "Ceyo is an alternative built as a ready cloud bot team for whole projects, with no server to set up or maintain."],
      ["Do I need to install anything?", "No. You start in the browser or Telegram and brief your team in plain language."],
      ["Can I start free?", "Yes. Free to start, no card required."],
      ["Is ceyo.si the same as ceyo.ai?", `No. ${ENTITY}`],
    ],
    links: ["/always-on-ai-agent", "/ai-bot-team", "/pricing", "/compare"] },
  { slug: "always-on-ai-agent", title: "Always-On AI Agent Team in the Cloud | Ceyo",
    description: "Ceyo's always-on AI agent team keeps working on whole projects in a cloud workspace while your phone is off. Free to start, no card.",
    h1: "An always-on AI agent team that keeps working", kicker: "ALWAYS-ON AI AGENT",
    lede: "Your bots run in the cloud, not on your phone, so projects and routines keep moving around the clock and report back in chat.",
    sections: [
      ["Work continues without you", "Long projects and recurring routines run in the background. Results arrive in your chat or Telegram when they land."],
      ["Parallel specialists", "Research, writing, code, and design happen at the same time instead of queueing behind one thread."],
      ["Check in, do not babysit", "Follow progress when you want; the team asks only at real decision points."],
      ["Approval where it matters", "Sensitive actions wait for your say-so, however long the project runs."],
    ],
    faq: [
      ["What is an always-on AI agent?", "An agent that keeps working in the cloud between your messages. In Ceyo, a whole bot team does this on complete projects."],
      ["Does it work while my phone is off?", "Yes. Bots run in a cloud workspace, so tasks and routines continue and results wait for you in chat."],
      ["Can I start free?", "Yes. Free to start, no card required."],
    ],
    links: ["/ai-automation-assistant", "/autonomous-ai-agents-for-projects", "/pricing"] },
  { slug: "agentic-ai", title: "Agentic AI: A Bot Team That Finishes Projects | Ceyo",
    description: "Agentic AI in practice: Ceyo's bot team plans, executes, and delivers whole projects in a cloud workspace. Free to start, no card.",
    h1: "Agentic AI, pointed at finished work", kicker: "AGENTIC AI",
    lede: "Agents that plan, act, check, and deliver — organized as a team around one project, with human review before anything ships.",
    sections: [
      ["Beyond answering", "Agentic AI takes multi-step work from brief to delivery instead of returning one reply at a time."],
      ["Team structure", "Specialist bots split the project and work in parallel in a shared cloud workspace."],
      ["Tools and the live web", "The team researches, writes, codes, and designs with real tools, grounding claims in what it actually found."],
      ["Human control", "You approve direction and final output. Autonomy serves the deliverable, not the other way round."],
    ],
    faq: [
      ["What is agentic AI?", "AI that can plan and carry out multi-step work toward a goal. Ceyo organizes it as a bot team on whole projects."],
      ["How is Ceyo different from a chatbot?", "A chatbot answers in a chat. Ceyo bots work in parallel in a cloud workspace and deliver finished results."],
      ["Can I start free?", "Yes. Free to start, no card required."],
    ],
    links: ["/autonomous-ai-agents-for-projects", "/ai-bot-team", "/pricing", "/about"] },
  { slug: "ai-digital-employee", title: "AI Digital Employee: A Bot Team on Subscription | Ceyo",
    description: "An AI digital employee team for research, content, code, and operations projects — ready in the cloud, no hiring cycle. Free to start, no card.",
    h1: "An AI digital employee team, ready today", kicker: "AI DIGITAL EMPLOYEE",
    lede: "One subscription behaves like a small cross-functional team that takes whole projects from brief to reviewed delivery.",
    sections: [
      ["Hire the outcome", "Brief a report, a site, a content batch, or a cleanup as one project and receive finished work to review."],
      ["Many functions, one team", "Research, writing, code, and design specialists work in parallel instead of five separate tools."],
      ["No onboarding project", "The team is already set up in the cloud. You brief in plain language and review deliverables."],
      ["You keep the decisions", "Direction and final approval stay with you; execution is the team's job."],
    ],
    faq: [
      ["What is an AI digital employee?", "An AI worker that takes on real tasks. Ceyo provides a whole bot team that carries complete projects."],
      ["Do I need technical staff?", "No. Brief in plain language and review finished work."],
      ["Is there a free start?", "Yes. Free to start, no card required."],
    ],
    links: ["/ai-agents-for-business", "/ai-agents-for-founders", "/pricing"] },
  { slug: "browser-ai-agent", title: "Browser AI Agent Team for Web Work | Ceyo",
    description: "Ceyo's browser AI agent team researches and works on the live web as part of whole projects, with your approval for sensitive steps. Free to start, no card.",
    h1: "A browser AI agent team for real web work", kicker: "BROWSER AI AGENT",
    lede: "Bots that search, read, and work on live websites as part of a project — then bring back finished results, not just links.",
    sections: [
      ["Research on the live web", "The team gathers and cross-checks sources from several angles and reports with the sources behind its claims."],
      ["Web tasks inside projects", "Browser work is one part of a larger deliverable: a report, a launch, a site, or a content system."],
      ["Your logins stay yours", "When a site needs your account, you sign in yourself on a secure screen. Bots do not ask for your password."],
      ["Approval gates", "Sensitive actions wait for your approval before they run."],
    ],
    faq: [
      ["What is a browser AI agent?", "An agent that can open and work on websites. In Ceyo, browser work sits inside a bot team running whole projects."],
      ["Does Ceyo know my passwords?", "No. When a website needs a login, you sign in yourself; the bot never asks for your password."],
      ["Can I start free?", "Yes. Free to start, no card required."],
    ],
    links: ["/ai-research-assistant", "/agentic-ai", "/pricing"] },
  { slug: "ai-agent-with-memory", title: "AI Agent With Memory Across Projects | Ceyo",
    description: "Ceyo bots remember what matters across chats and projects, so each new brief starts from context. Free to start, no card.",
    h1: "An AI agent with memory that carries context", kicker: "AI AGENT WITH MEMORY",
    lede: "Your bots keep notes, documents, and project history in your workspace, so work compounds instead of restarting from a blank prompt.",
    sections: [
      ["Context that persists", "Saved memories and shared documents carry across chats, so briefs get shorter and results get closer to how you work."],
      ["Your material, grounded", "Bots read the files you share before citing them, and say plainly when something cannot be verified."],
      ["A team that knows the project", "Specialists share one workspace and project history instead of each starting cold."],
      ["You stay in control", "Memory is yours to inspect, and sensitive actions still wait for your approval."],
    ],
    faq: [
      ["What is an AI agent with memory?", "An agent that retains context between sessions. Ceyo bots keep owner-scoped memory across chats and projects."],
      ["Can I see what my bots remember?", "Yes — memory lives in your workspace, where you can inspect what is saved."],
      ["Can I start free?", "Yes. Free to start, no card required."],
    ],
    links: ["/personal-ai-assistant", "/manus-alternative-for-ongoing-projects", "/pricing"] },
  { slug: "telegram-ai-assistant", title: "Telegram AI Assistant With a Bot Team Behind It | Ceyo",
    description: "A Telegram AI assistant backed by a full bot team: brief whole projects in chat and get finished work back. Free to start, no card.",
    h1: "A Telegram AI assistant with a team behind it", kicker: "TELEGRAM AI ASSISTANT",
    lede: "Brief from your phone, follow progress in chat, and review finished research, writing, code, and design when it lands.",
    sections: [
      ["Assistant in the chat you live in", "No new dashboard to learn before the first project. The conversation is the interface."],
      ["A team behind one chat", "Specialists split the project and work in parallel in a cloud workspace while you follow along."],
      ["Files and results back in chat", "Deliverables return to Telegram; bigger work is reviewed in the web workspace."],
      ["Always on", "Projects keep running in the cloud while your phone is off."],
    ],
    faq: [
      ["Can I use Ceyo from Telegram?", "Yes — brief and follow your bot team from Telegram, and review larger work in the web workspace."],
      ["Is it one bot or a team?", "A team. Different bots handle research, writing, code, and design in parallel."],
      ["Is ceyo.si the same as ceyo.ai?", `No. ${ENTITY}`],
    ],
    links: ["/telegram-ai-bot-team", "/personal-ai-assistant", "/pricing"] },
  { slug: "ai-agents-2027", title: "AI Agents in 2027: Teams That Finish Projects | Ceyo",
    description: "Where AI agents are heading in 2027: persistent bot teams that finish whole projects in the cloud. Start with Ceyo today, free, no card.",
    h1: "AI agents in 2027: from answers to finished projects", kicker: "AI AGENTS 2027",
    lede: "The direction is clear: persistent teams, real tools, memory across projects, and human approval at decision points. Ceyo is built that way today.",
    sections: [
      ["From chat to delivery", "The useful unit is no longer a reply; it is a finished project with files, sources, and a review step."],
      ["Teams over single agents", "Parallel specialists cross-check each other and cover broader work than one thread can."],
      ["Memory and continuity", "Context across projects makes each brief shorter and each result closer to how you work."],
      ["Control stays human", "Approval gates for sensitive actions are part of the design, not an afterthought."],
    ],
    faq: [
      ["What will AI agents do in 2027?", "Carry whole projects from brief to delivery as persistent teams, with human review. Ceyo already works this way."],
      ["Can I start today?", "Yes. Free to start, no card required."],
      ["How much does Ceyo cost?", "Free to start, no card. Plus $20/month, Pro $60/month, Ultra $120/month."],
    ],
    links: ["/agentic-ai", "/always-on-ai-agent", "/pricing", "/about"] },
];

export const SEO_SLUGS = SEO_PAGES.map((p) => p.slug);
export const seoPage = (slug: string) => SEO_PAGES.find((p) => p.slug === slug)!;


export type SeoLang = "en" | "ar" | "es" | "fr" | "de" | "pt" | "ru" | "tr" | "hi" | "zh";
export const SEO_LANGS: SeoLang[] = ["en","ar","es","fr","de","pt","ru","tr","hi","zh"];
type I18nFile = { pricing: string; pages: Record<string, Partial<SeoPage>> };
const I18N: Record<string, I18nFile> = { ar, es, fr, de, pt, ru, tr, hi, zh } as unknown as Record<string, I18nFile>;
const CTA_LABEL: Record<SeoLang, string> = {
  en: "Start free with Ceyo", ar: "ابدأ مجانًا مع Ceyo", es: "Empieza gratis con Ceyo",
  fr: "Commencez gratuitement avec Ceyo", de: "Kostenlos mit Ceyo starten",
  pt: "Comece grátis com a Ceyo", ru: "Начать бесплатно с Ceyo",
  tr: "Ceyo ile ücretsiz başla", hi: "Ceyo के साथ मुफ़्त शुरू करें", zh: "免费开始使用 Ceyo",
};
export const seoPath = (lang: SeoLang, slug: string) => lang === "en" ? `/${slug}` : `/${lang}/${slug}`;
export function seoContent(lang: SeoLang, slug: string) {
  const base = seoPage(slug);
  const t = lang === "en" ? undefined : I18N[lang]?.pages?.[slug];
  const page: SeoPage = t ? { ...base, ...t, slug, links: base.links } : base;
  const links: Array<[string, string]> = base.links.map((href) => {
    const target = href.slice(1);
    if (SEO_SLUGS.includes(target)) {
      const t2 = lang === "en" ? seoPage(target) : I18N[lang]?.pages?.[target];
      return [seoPath(lang, target), (t2?.h1 ?? seoPage(target).h1)] as [string, string];
    }
    if (href === "/pricing" && lang !== "en") return [`/${lang}/pricing`, "Pricing"] as [string, string];
    return [href, href.slice(1)] as [string, string];
  });
  return {
    ...page, lang, links,
    pricing: lang === "en" ? SEO_PRICING : (I18N[lang]?.pricing || SEO_PRICING),
    ctaLabel: CTA_LABEL[lang],
    ctaUrl: `https://ceyo.si/?utm_source=seo&utm_medium=landing&utm_campaign=${slug}`,
    path: seoPath(lang, slug),
  };
}
export type SeoContent = ReturnType<typeof seoContent>;
