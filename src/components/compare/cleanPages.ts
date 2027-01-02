/** The six rebuilt /compare pages (approved batch, 1 Jan 2027).
 *  Copy is the fixed draft text from "Drafts: Six Clean Comparison Pages
 *  for ceyo.si" (spot re-check PASS). English only, no intro-price copy.
 *  Competitor figures were re-checked on official pages at build time
 *  against the 1 Jan 2027 snapshot; worked examples are labelled
 *  illustrative workflows, not customer results. */

export type CleanPage = {
  slug: string;
  name: string;
  metaTitle: string;
  metaDescription: string;
  shortAnswer: string;
  rows: Array<[string, string, string]>;
  workflowJob: string;
  workflowCompetitor: string;
  workflowCeyo: string;
  pricingCompetitor: string;
  whenBetter: string;
  faqs: Array<[string, string]>;
  alternatives: string;
};

/** Visible Ceyo pricing box, identical on all six pages. */
export const CEYO_PRICING_BOX =
  "Ceyo: Free \u2014 1 bot, no card required, 30 browser minutes; Plus $20/mo; Pro $60/mo; Ultra $120/mo.";

/** Page CTA label (draft copy). */
export const CLEAN_CTA = "Start free with 1 bot \u2014 no card.";

export const CLEAN_PAGES: Record<string, CleanPage> = {
  chatgpt: {
    slug: "chatgpt",
    name: "ChatGPT",
    metaTitle: "Ceyo vs ChatGPT (2027): Crew That Finishes Projects vs One Chat",
    metaDescription:
      "ChatGPT is a one-to-one AI assistant. Ceyo is a crew of bots that finishes whole projects on a schedule. Compare workflows, pricing, and when each wins.",
    shortAnswer:
      "Choose ChatGPT if you want fast answers, writing help, and back-and-forth thinking in a single conversation. Choose Ceyo if you want a defined project finished by a small crew working in the background \u2014 researched, assembled, and delivered to you on schedule, without you babysitting a chat.",
    rows: [
      ["Best for", "Questions, drafting, brainstorming, one-off documents", "Whole multi-step projects with a deliverable"],
      [
        "How work happens",
        "In a live session you drive each step (Plus and Pro also add scheduled tasks \u2014 still one assistant, not a standing crew)",
        "Bots work from a brief, including on a schedule, and deliver the result",
      ],
      ["Entry price (checked 1 Jan 2027)", "Free; Go $8/mo; Plus $20/mo", "Free (1 bot, no card); Plus $20/mo"],
      ["Built for solo founders", "No \u2014 one assistant, you drive every step", "Yes \u2014 role bots (research, writing, building) share one brief"],
    ],
    workflowJob: "a weekday competitor watch for a solo founder.",
    workflowCompetitor:
      "each morning you open a chat, ask what changed, paste or upload what you found yesterday, and assemble today's summary yourself; if you skip a day, the thread loses the habit.",
    workflowCeyo:
      "a researcher bot checks your named competitors on schedule and keeps yesterday's digest in the shared workspace; a writer bot turns changes into a one-page brief delivered in chat; you only get pinged when something materially changed. Your input drops from daily prompting and assembling to reviewing a finished brief.",
    pricingCompetitor:
      "ChatGPT (official pricing page, checked 1 Jan 2027): Free $0 with limits; Go $8/mo; Plus $20/mo; Pro from $100/mo.",
    whenBetter:
      "You need a quick answer or a rewrite right now; you're exploring an idea and want a thinking partner; most of your work is one-off writing or questions inside a single sitting.",
    faqs: [
      ["Can Ceyo replace ChatGPT?", "For quick questions, keep ChatGPT. Ceyo replaces the project-mode work: scheduled, multi-step jobs that end in a delivered file or page."],
      ["Do I need to prompt Ceyo all day?", "No \u2014 you approve a brief once; the crew works to it, and sensitive actions wait for your approval before they run."],
      ["Is there a free way to try Ceyo?", "Yes: Free includes 1 bot with no card required."],
      ["What does Ceyo cost after a trial?", "Plus is $20/mo if you stay on the monthly plan shown in the pricing box."],
      ["Can I use both?", "Yes \u2014 many founders ask ChatGPT during the day and let Ceyo run scheduled project work in the background."],
    ],
    alternatives:
      "Looking for a ChatGPT alternative for project work? The deciding question is whether you want answers in a chat or a finished deliverable on a schedule \u2014 that's the split this page compares.",
  },
  manus: {
    slug: "manus",
    name: "Manus",
    metaTitle: "Ceyo vs Manus (2027): Standing Crew vs One-Off Agent Tasks",
    metaDescription:
      "Manus runs credit-based agent tasks. Ceyo is a standing bot crew with shared memory for ongoing projects. Compare pricing, scheduling, and fit.",
    shortAnswer:
      "Choose Manus if you have a one-off job \u2014 a research report, a slide deck, a website draft \u2014 and want an agent to power through it now. Choose Ceyo if the work repeats: a standing crew that keeps the project's context, files, and history, and picks up the next job where the last one ended.",
    rows: [
      ["Best for", "Single, well-defined agent tasks (research, slides, reports, sites)", "Ongoing projects run by a crew over days and weeks"],
      ["How work happens", "You launch a task; credits are consumed by task complexity", "Bots work from a shared brief and workspace, on demand or on schedule"],
      ["Scheduling", "Free plan includes up to 2 scheduled automations (official help center)", "Scheduled crew work is part of the documented workflow"],
      ["Entry price (checked 1 Jan 2027)", "Free $0 (300 daily-refresh credits, 1 concurrent task); Pro from $20/mo", "Free (1 bot, no card); Plus $20/mo"],
    ],
    workflowJob: "launch research first, then the deck and page built on it.",
    workflowCompetitor:
      "you run the research task now and get a report; next week, for the slides, a new task starts from what you give it in that task and spends fresh credits on that task's work.",
    workflowCeyo:
      "the crew's workspace keeps the research brief, sources, and prior outputs; the slide bot and writer bot start from that shared context, so project two begins where project one ended instead of from an empty prompt.",
    pricingCompetitor:
      "Manus (official help center, checked 1 Jan 2027): Free $0; Pro from $20/mo (a higher Pro tier from $40/mo); Team from $20/seat/mo. Credits depend on task complexity.",
    whenBetter:
      "The job is genuinely one-off and self-contained; you want a polished report, deck, or site draft from a single task run now; you prefer paying per task/credits over a standing crew.",
    faqs: [
      ["Is Ceyo cheaper than Manus?", "They price differently: Manus sells credits consumed per task, Ceyo sells crew plans \u2014 compare your monthly task volume, and start on Ceyo Free (1 bot, no card) to gauge yourself."],
      ["Can Ceyo follow a schedule?", "Yes \u2014 scheduled crew work is a documented part of the workflow; the crew delivers to chat, and sensitive actions wait for your approval before they run."],
      ["What happens to project context between jobs?", "In Ceyo it lives in the shared workspace and brief, so follow-on bots reuse it."],
      ["Which should a solo founder pick for repeating work?", "If the same kind of project recurs weekly, a standing crew usually beats re-briefing a task agent each time."],
    ],
    alternatives:
      "Looking for a Manus alternative for ongoing projects? Judge by repetition: one-off task, Manus shines; a project that continues next week, a crew with memory is built for that.",
  },
  crewai: {
    slug: "crewai",
    name: "CrewAI",
    metaTitle: "Ceyo vs CrewAI (2027): Hire a Ready Crew vs Build Your Own Agents",
    metaDescription:
      "CrewAI lets you build and deploy your own agent workflows. Ceyo gives solo founders a ready crew from a plain brief. Compare setup, control, and pricing.",
    shortAnswer:
      "Choose CrewAI if you want to design, code or visually assemble your own agents and run them as workflows under your own control. Choose Ceyo if you want the finished crew without building it: describe the project once, approve the brief, and get the deliverable.",
    rows: [
      ["Best for", "Builders/developers creating custom agent systems", "Founders who need project output, not an agent-building exercise"],
      ["Who builds the workflow", "You \u2014 in CrewAI Studio (visual editor) or code, then deploy/run it", "Ceyo \u2014 role bots are ready; you supply the brief"],
      [
        "Entry price (checked 1 Jan 2027)",
        'Free (50 workflow executions/month); paid "Custom" tier, no public price on the pricing page',
        "Free (1 bot, no card); Plus $20/mo",
      ],
      ["Control", "Full: your agents, your tools, your deployment", "Bounded by design: sensitive actions wait for your approval before they run"],
    ],
    workflowJob: "support-inbox triage every morning.",
    workflowCompetitor:
      "you design the agents and workflow (classifier, drafter, escalation rules), wire the tools and triggers, test, and deploy; the 50 free monthly executions are your starting budget, and you own maintaining it when your inbox changes.",
    workflowCeyo:
      "you brief a support crew once \u2014 triage rules, tone, what must never be sent without approval \u2014 then each scheduled run drafts replies and flags escalations for your sign-off. Same destination (a triaged inbox), but one path builds the machine and the other hires the crew.",
    pricingCompetitor:
      'CrewAI (official pricing page, checked 1 Jan 2027): Free tier with visual editor, GitHub integration, and 50 workflow executions/month; the paid tier shown is "Custom" with no public monthly price on that page.',
    whenBetter:
      "You are a developer (or have one) and want custom agents in code or a visual studio; you need agents deployed in your own cloud/VPC under your governance; building reusable agent infrastructure is the actual goal.",
    faqs: [
      ["Is Ceyo a framework like CrewAI?", "No. CrewAI is a platform for building agents; Ceyo is a finished crew you brief in plain language."],
      ["I can't code \u2014 CrewAI or Ceyo?", "CrewAI's visual editor lowers the bar, but you still design and maintain the workflow; Ceyo starts from your brief and deliverable."],
      ["Can I cap what Ceyo's bots send?", "Yes \u2014 sensitive actions wait for your approval before they run; that approval gate is part of the documented workflow."],
      ["What does CrewAI cost?", "Its pricing page shows a Free tier (50 executions/month) and a Custom tier without a public monthly price \u2014 check their page before budgeting."],
    ],
    alternatives:
      "Looking for a CrewAI alternative without building? If you don't want to assemble and maintain agents, a ready crew briefed in plain language is the alternative this page describes.",
  },
  zapier: {
    slug: "zapier",
    name: "Zapier",
    metaTitle: "Ceyo vs Zapier (2027): Goal-Driven Bots vs Fixed Automation Rules",
    metaDescription:
      "Zapier moves data between apps with trigger-action rules. Ceyo bots pursue a goal \u2014 browsing, judging, delivering work. Compare cost, flexibility, and fit.",
    shortAnswer:
      "Choose Zapier if your process is stable: this trigger in this app should always do that exact action in that app. Choose Ceyo if the work needs judgment \u2014 reading pages, filling gaps, deciding what matters \u2014 and should end in a finished deliverable, not just data moved from A to B.",
    rows: [
      ["Best for", 'Deterministic app-to-app automations ("zaps")', "Project work needing research, judgment, and assembled output"],
      ["How it decides", "Classic zaps: fixed trigger-action rules you draw once; units are tasks", "Bots work toward a brief and can stop to ask you"],
      ["Entry price (checked 1 Jan 2027)", "Free $0 (100 tasks); Professional from $19.99/mo billed annually (750 tasks)", "Free (1 bot, no card); Plus $20/mo"],
    ],
    workflowJob: "enrich and qualify new leads from a web form.",
    workflowCompetitor:
      "form submission triggers a zap that looks the company up in a fixed app, copies fields into your sheet/CRM, and routes by fixed rules. It runs exactly as drawn \u2014 and when a site changes its layout or a lead has no website, the rule has no judgment to fall back on; you rebuild the zap.",
    workflowCeyo:
      'you brief the goal ("enrich these leads from their own websites, flag missing data, draft \u2014 don\'t send \u2014 first-touch notes"); the bot browses, fills and qualifies what it can, marks unknowns honestly, and holds drafts for your approval.',
    pricingCompetitor:
      "Zapier (official pricing page, checked 1 Jan 2027): Free $0 with 100 tasks; Professional from $19.99/mo billed annually with 750 tasks; Team from $69/mo billed annually with 2,000 tasks.",
    whenBetter:
      "The workflow is truly fixed and repeated \u2014 same fields, same apps, no judgment calls; you need hundreds of reliable app-to-app handoffs and task-based pricing fits your volume.",
    faqs: [
      ["Can Ceyo connect my apps?", "Ceyo connects apps after you approve the account connection, and bots work within the limits you set \u2014 but the centre of Ceyo is goal-driven project work, not fixed zaps."],
      ["What breaks first in each?", "Zapier breaks when fields, apps, or pages change because rules are fixed. Ceyo's risk is different: a vague brief produces vague work, which is why briefs are approved before bots run."],
      ["How is pricing counted?", "Zapier counts tasks per automation run; Ceyo is a flat monthly crew plan in the box above \u2014 run the numbers on your real volume."],
      ["Can I use both?", "Yes: let Zapier move data on fixed rails and let Ceyo do the judgment-and-assembly work around it."],
    ],
    alternatives:
      "Looking for a Zapier alternative that handles messy, human-shaped work? Fixed rules win when the process never changes; a brief-driven bot wins when each record needs a decision.",
  },
  lovable: {
    slug: "lovable",
    name: "Lovable",
    metaTitle: "Ceyo vs Lovable (2027): Build the App vs Launch the Whole Project",
    metaDescription:
      "Lovable turns a prompt into a website or web app. Ceyo crews finish the project around it \u2014 research, copy, build, launch. Compare scope and pricing.",
    shortAnswer:
      "Choose Lovable if the deliverable is the app or website itself and you want to prompt it into existence and iterate. Choose Ceyo if you need the project around the app finished too: audience research, positioning and copy, the build coordinated, launch assets, and scheduled follow-up after launch day.",
    rows: [
      ["Best for", "Prompt-to-app: websites and web apps from chat", "Whole launch projects ending in delivered assets and follow-through"],
      ["Main output", "The generated app/site itself", "The project pack: research, copy, build output, launch assets"],
      ["How you pay", "Credits (Free daily grants; Pro 100 monthly credits)", "Flat monthly crew plans"],
      ["Entry price (checked 1 Jan 2027)", "Free $0, no card; Pro $25/mo; Business $50/mo", "Free (1 bot, no card); Plus $20/mo"],
    ],
    workflowJob: "launch a waitlist page for a new micro-product this week.",
    workflowCompetitor:
      "you describe the page, iterate in chat as credits allow, and publish \u2014 you still write the positioning, headlines, and launch posts yourself, and the Lovable workflow ends at the built artefact, with no follow-up step after it is live.",
    workflowCeyo:
      "a research bot maps the audience and rivals first, a writer bot drafts positioning, page copy, and launch posts from that research, a build bot produces the page (code/browsing are documented Ceyo capabilities), and a scheduled follow-up bot reports signups-gaps and drafts the reminder sequence for your approval. One tool builds the artefact; the crew finishes the launch around it.",
    pricingCompetitor:
      "Lovable (official pricing page, checked 1 Jan 2027): Free $0 with no credit card needed (daily grant of 5 build credits, up to 30/month); Pro $25/mo with 100 monthly credits; Business $50/mo.",
    whenBetter:
      "You want a working prototype or app fast and will drive it yourself; design-and-build iteration in chat is exactly the workflow you enjoy; starting free with build credits is enough for the experiment.",
    faqs: [
      ["Can Ceyo build my app for me?", "Ceyo bots browse and write/run code as part of project work, and the crew coordinates the build to a brief \u2014 but if you want to personally prompt-iterate an app in a builder, Lovable is the sharper tool."],
      ['What does "credits" mean on Lovable?', "Builds and cloud/AI features consume credits from your plan's grants \u2014 heavy iteration consumes them faster."],
      ["Do I need a card to start either?", "Both offer free starts with no card: Lovable Free and Ceyo Free (1 bot)."],
      ["After launch day?", "The Lovable workflow ends at the artefact; Ceyo crews can keep working to a schedule \u2014 monitoring, drafting follow-ups, and reporting back for your approval."],
    ],
    alternatives:
      "Looking for a Lovable alternative that also does the non-building 80% of a launch? That's the gap this comparison is about: app vs the project around the app.",
  },
  claude: {
    slug: "claude",
    name: "Claude",
    metaTitle: "Ceyo vs Claude (2027): Deep Session Thinking vs Crew-Delivered Projects",
    metaDescription:
      "Claude handles deep analysis, writing, and coding in a session. Ceyo turns a brief into scheduled crew work with delivered files. Compare fit and pricing.",
    shortAnswer:
      "Choose Claude if you want to think, write, or code alongside a top-tier assistant in a long session. Choose Ceyo if you want to hand over a project: a crew works it on schedule in the background and delivers finished files, while you review instead of driving every step.",
    rows: [
      ["Best for", "Deep analysis, long-form writing, coding help \u2014 live, with you", "Multi-step projects delivered as files/assets, on schedule"],
      [
        "How work happens",
        "In a live session you prompt, Claude responds, you steer (Pro also adds hand-off and scheduled tasks \u2014 still one assistant, not a standing crew)",
        "Brief-based: bots execute and deliver, and sensitive actions wait for your approval",
      ],
      ["Entry price (checked 1 Jan 2027)", "Free $0 (limited usage); Pro $17/mo annual ($20 monthly)", "Free (1 bot, no card); Plus $20/mo"],
    ],
    workflowJob: "turn a rough product spec into a launchable pack.",
    workflowCompetitor:
      "you work through the spec in a long session \u2014 analysis, drafts, rewrites \u2014 and leave with strong text that you then have to turn into tomorrow's tasks, files, and follow-ups yourself.",
    workflowCeyo:
      "the same spec becomes a crew brief \u2014 a strategist bot breaks it into workstreams, writer and build bots produce the pack to schedule, and you receive finished files to approve or redirect. Claude maximises the quality of thinking-with-you; Ceyo maximises work finished without you.",
    pricingCompetitor:
      "Claude (official pricing page, checked 1 Jan 2027): Free $0 with limited usage; Pro $17/mo with annual billing ($20/mo monthly); Max $100/mo; Ultra $200/mo; Team from $20/seat/mo annually.",
    whenBetter:
      "The value is in the conversation itself \u2014 deep analysis, careful writing, or coding pair-work; you want to stay in the loop step by step.",
    faqs: [
      ["Can Ceyo think as deeply as Claude?", "That's the wrong axis: Claude is built for session depth with you present; Ceyo is built for projects finished by a crew while you're elsewhere. Use Claude for the thinking you want to do yourself."],
      ["Does Ceyo need me present?", "No \u2014 briefs are approved up front, bots work on schedule, and sensitive actions wait for your approval before they run."],
      ["Is Ceyo free to try?", "Yes: Free includes 1 bot, no card, 30 browser minutes."],
      ["Can I use Claude and Ceyo together?", "Yes \u2014 think with Claude in session, then hand the resulting spec to a Ceyo crew to execute and deliver."],
    ],
    alternatives:
      "Looking for a Claude alternative for getting work finished \u2014 not just thought through? Compare by where the work ends: a chat transcript, or files delivered on schedule. That's the Ceyo side of this page.",
  },
};
