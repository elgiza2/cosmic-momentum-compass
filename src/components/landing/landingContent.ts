/** Browser-safe bilingual copy for the main Ceyo landing page. */
export type LandingLang = "ar" | "en";

type Row = { title: string; body: string; color: string };
type Faq = { q: string; a: string };

export interface LandingCopy {
  text: Record<string, string>;
  rows: Row[];
  faqs: Faq[];
}

const en: LandingCopy = {
  text: {
    language: "العربية",
    menuBots: "Bots", menuGroups: "Groups", menuWork: "Routines", menuFaq: "Questions",
    startCta: "Start with Ceyo",
    heroEyebrow: "Much more than an AI agent",
    heroBody: "Build a whole team of bots. They work on their own jobs in a cloud workspace — from marketing and coding to making and editing images and videos — so complete projects get done while you get on with your day.",
    heroSecondary: "Meet the bots",
    chatTitle: "Launch team", chatMembers: "3 bots · you",
    chatUser: "Plan a launch post for our new product.",
    bot1: "Ceyo", bot2: "Researcher", bot3: "Writer",
    chatBot1: "On it. I'll split this between the team.",
    chatBot2: "I looked at three similar launches, here is what worked.",
    chatBot3: "Draft is ready, two versions for you to pick from.",
    triLabel: "What Ceyo bots do",
    tri0Small: "Your main bot", tri0Role: "Always by your side",
    tri0Title: "One bot that knows you",
    tri0Body: "It remembers what matters and talks with you by voice.",
    tri1Question: "Which name should we pick for the shop?",
    tri1Reply0: "Short names are easier to remember.",
    tri1Reply1: "I checked: two of them are already taken.",
    tri1Reply2: "My vote goes to the third one.",
    tri1Cta: "Create a group",
    tri1Title: "Bots in groups",
    tri1Body: "Every bot replies on its own, no mention needed.",
    tri2Small: "Works on a schedule", tri2Value: "While you sleep",
    tri2Tag0: "Every few minutes", tri2Tag1: "Daily", tri2Tag2: "Weekly",
    tri2Title: "Works on its own",
    tri2Body: "Bots repeat tasks and bring you the result.",
    storyTitle: "Everything a bot can do",
    storyIntro: "Ceyo isn't a simple chatbot. It's a full workspace where every bot has its own skills and its own job, and they work side by side on entire projects in a cloud workspace. You decide what each one is allowed to do.",
    faqTitle: "Questions",
    ctaTitle: "Your bots are waiting",
    ctaBody: "Start free and build your first team of bots in a minute.",
    fPower: "Toggle the lights", fTagline: "Personal bots and group chats in one calm place.",
    fCopyright: "© 2026 Ceyo",
    fColProduct: "Product", fWebApp: "Open the web app",
    fColCompany: "Ceyo", fAbout: "About", fContact: "Contact",
    fColLegal: "Legal", fPrivacy: "Privacy", fTerms: "Terms",
  },
  rows: [
    { color: "ocean", title: "A cloud workspace for real work", body: "Bots write and run code, build files and process media in a cloud workspace, so tasks keep moving without waiting for your phone." },
    { color: "aurora", title: "Whole projects, not single answers", body: "Hand over a full project. Bots plan it, split the work, check their own results and keep going until it's finished." },
    { color: "mint", title: "Specialists working in parallel", body: "One bot handles marketing, another codes, another creates and edits images and videos. They work at the same time and share what they find." },
    { color: "ember", title: "Talk by voice in the app", body: "Chat by text or talk to any bot by voice in the app — each bot has its own voice." },
    { color: "sun", title: "Sensitive actions need your approval", body: "You decide what each bot is allowed to do. Sensitive actions wait for your approval before they run." },
    { color: "ocean", title: "Connects to your apps", body: "Link apps like Gmail, Slack, Shopify, Notion and GitHub where a connection is available, and bots work inside them after you approve each account. Some apps need your own API key." },
    { color: "ember", title: "Browses the web", body: "Bots open websites, look at the page and click through. When a site needs your login, you sign in yourself." },
    { color: "aurora", title: "Works around the clock", body: "Routines let bots repeat tasks every few minutes, daily or weekly, and report back in your chat." },
    { color: "mint", title: "Remembers and reads", body: "Bots keep notes about you and read the files you share, across every chat." },
  ],
  faqs: [
    { q: "What is Ceyo?", a: "Ceyo is a place to create personal bots, chat with them alone or in groups, and give them tasks." },
    { q: "Do I need to mention a bot for it to reply in a group?", a: "No. Every bot in the group replies on its own. Mentioning a bot only narrows the reply to that bot." },
    { q: "Can a bot work when I'm not in the app?", a: "Yes. Routines let a bot repeat a task every few minutes, daily or weekly and send the result to your chat." },
    { q: "Does Ceyo know my passwords?", a: "No. When a website needs a login, you sign in yourself on a secure screen, the bot never asks for your password." },
    { q: "Is there a phone app?", a: "Yes for Android — download the Android app (APK) from the Android app button at the top of this page. Ceyo is not on Google Play yet, so Android may ask you to allow the install from your browser. There is no iOS app today; on iPhone, open web.ceyo.si in your browser. Ceyo is also available for Windows." },
    { q: "Is it free?", a: "Yes — free to start with one bot, no card needed. Paid plans remove the one-bot limit: Plus $20, Pro $60, Ultra $120 a month, and only Ultra raises the daily usage allowance. Monthly intro pricing by plan for months one to three — Plus $1, $2, $6; Pro $5, $10, $18; Ultra $10, $20, $36 — then the regular price from month four. Cancel anytime. Every paid plan also includes Shodi Plus free." },
    { q: "Does my subscription include Shodi?", a: "Yes. One account works in both apps: any paid Ceyo plan unlocks Shodi Plus free, and a Shodi Plus subscription unlocks Ceyo Plus free for the same period." },
    { q: "Can it handle a whole project?", a: "Yes. Split a project between bots: one does the research and marketing, one writes the code, one makes the images and videos. They work in a shared cloud workspace at the same time." },
    { q: "Can I talk to my bot by voice?", a: "Yes — talk to any bot by voice in the app, or chat by text in the app or Telegram." },
    { q: "Can Ceyo run a whole project on its own, or do I have to watch it?", a: "You hand it the whole project and its bots plan it, split the work between specialists, check their own results and keep going — then report back in your chat. You check in when you want instead of watching every step, and if a step needs your decision, the bot asks you." },
    { q: "How is Ceyo different from chatting with ChatGPT or Claude?", a: "A chatbot answers while you are talking to it. Ceyo gives you personal bots with a cloud workspace: they keep working after you close the app, open websites themselves, run code and repeat tasks on a schedule. You talk to them in the app or in Telegram, by text or voice." },
    { q: "What happens when I use up my daily usage?", a: "Your allowance renews the next day, so you can keep working tomorrow. Plus and Pro mainly unlock more bots and more browser time; only Ultra raises the daily usage allowance." },
    { q: "Do my bots keep working while my phone is off?", a: "Yes. Bots run in the cloud, not on your phone, so routines and tasks keep running around the clock. Results arrive in your chat or in Telegram, and you check them whenever you open the app." },
  ],
};

const ar: LandingCopy = {
  text: {
    language: "English",
    menuBots: "الروبوتات", menuGroups: "المجموعات", menuWork: "المهام المتكررة", menuFaq: "الأسئلة",
    startCta: "ابدأ مع Ceyo",
    heroEyebrow: "روبوتات شخصية بتشتغل معاك",
    heroBody: "اعمل روبوتاتك الخاصة، جمّعهم في مجموعات، وخليهم يفكروا ويتكلموا ويتصفحوا ويخلّصوا الشغل وانت مكمل يومك.",
    heroSecondary: "اتعرف على الروبوتات",
    chatTitle: "فريق الإطلاق", chatMembers: "٣ روبوتات · انت",
    chatUser: "جهزوا لي بوست إطلاق للمنتج الجديد.",
    bot1: "Ceyo", bot2: "الباحث", bot3: "الكاتب",
    chatBot1: "حاضر، هقسم الشغل على الفريق.",
    chatBot2: "بصيت على ٣ إطلاقات شبهنا، ودي الحاجات اللي نجحت.",
    chatBot3: "المسودة جاهزة، نسختين تختار منهم.",
    triLabel: "روبوتات Ceyo بتعمل إيه",
    tri0Small: "الروبوت الأساسي", tri0Role: "معاك على طول",
    tri0Title: "روبوت واحد فاهمك",
    tri0Body: "بيفتكر الحاجات المهمة وتقدر تكلمه بالصوت.",
    tri1Question: "نختار أنهي اسم للمتجر؟",
    tri1Reply0: "الأسامي القصيرة أسهل في الحفظ.",
    tri1Reply1: "اتأكدت: اتنين منهم محجوزين.",
    tri1Reply2: "صوتي للاسم التالت.",
    tri1Cta: "اعمل مجموعة",
    tri1Title: "روبوتات في مجموعة",
    tri1Body: "كل روبوت بيرد لوحده من غير منشن.",
    tri2Small: "بيشتغل بمواعيد", tri2Value: "وانت نايم",
    tri2Tag0: "كل كام دقيقة", tri2Tag1: "كل يوم", tri2Tag2: "كل أسبوع",
    tri2Title: "بيشتغل لوحده",
    tri2Body: "الروبوت بيكرر المهمة ويجيبلك النتيجة.",
    storyTitle: "كل اللي الروبوت يقدر يعمله",
    storyIntro: "كل روبوت ليه أدواته. انت اللي بتحدد مسموح له بإيه، وحساباتك تفضل في إيدك.",
    faqTitle: "أسئلة",
    ctaTitle: "روبوتاتك مستنياك",
    ctaBody: "اعمل أول روبوت ليك في دقيقة — مجانًا، من غير بطاقة.",
    fPower: "تشغيل وإطفاء النور", fTagline: "روبوتات شخصية ومجموعات في مكان واحد هادي.",
    fCopyright: "© 2026 Ceyo",
    fColProduct: "المنتج", fWebApp: "افتح التطبيق على الويب",
    fColCompany: "Ceyo", fAbout: "عننا", fContact: "تواصل معانا",
    fColLegal: "قانوني", fPrivacy: "الخصوصية", fTerms: "الشروط",
  },
  rows: [
    { color: "aurora", title: "كلام بالصوت", body: "اكتب للروبوت أو كلمه بالصوت جوه التطبيق، وكل روبوت ليه صوته." },
    { color: "ocean", title: "مساحة شغل سحابية", body: "الروبوت يقدر يشغل كود، يشتغل على ملفات، ويعمل فيديوهات ومستندات تنزلها في مساحة شغل سحابية." },
    { color: "mint", title: "يتصفح النت", body: "الروبوت يفتح المواقع ويشوف الصفحة ويضغط فيها. ولو الموقع محتاج تسجيل دخول، انت اللي بتسجل بنفسك." },
    { color: "ember", title: "يربط تطبيقاتك", body: "اربط التطبيقات اللي بتستخدمها عشان الروبوتات تشتغل عليها، بعد موافقتك على كل حساب." },
    { color: "sun", title: "يفتكر ويقرا", body: "الروبوتات بتحتفظ بملاحظات عنك وبتقرا الملفات اللي بتبعتها، في كل الشاتات." },
  ],
  faqs: [
    { q: "يعني إيه Ceyo؟", a: "Ceyo مكان تعمل فيه روبوتات شخصية، تكلمهم لوحدهم أو في مجموعات، وتديهم مهام." },
    { q: "لازم أعمل منشن للروبوت عشان يرد في المجموعة؟", a: "لأ. كل روبوت في المجموعة بيرد لوحده. المنشن بس بيخلي الرد من الروبوت اللي ذكرته." },
    { q: "الروبوت يقدر يشتغل وانا مش فاتح التطبيق؟", a: "أيوه. المهام المتكررة بتخلي الروبوت يكرر مهمة كل كام دقيقة أو كل يوم أو كل أسبوع ويبعتلك النتيجة في الشات." },
    { q: "Ceyo بيعرف كلمات السر بتاعتي؟", a: "لأ. لما موقع يحتاج تسجيل دخول، انت بتسجل بنفسك من شاشة آمنة، والروبوت عمره ما يطلب كلمة السر." },
    { q: "فيه تطبيق للموبايل؟", a: "أيوه للأندرويد — نزّل تطبيق الأندرويد (APK) من زرار الأندرويد فوق في الصفحة دي. Ceyo مش على Google Play لسه، فالأندرويد ممكن يطلب منك تسمح بالتثبيت من المتصفح. مفيش تطبيق iOS دلوقتي؛ على الآيفون افتح web.ceyo.si من المتصفح." },
    { q: "هو مجاني؟", a: "أيوه — ابدأ مجانًا بروبوت واحد من غير بطاقة. الباقات المدفوعة بتشيل حد الروبوت الواحد: Plus بـ 20 دولار، وPro بـ 60 دولار، وUltra بـ 120 دولار في الشهر، وUltra بس هي اللي بترفع حد الاستخدام اليومي. أسعار البداية الشهرية حسب الباقة في أول 3 شهور — Plus بـ1، 2، 6 دولار؛ وPro بـ5، 10، 18 دولار؛ وUltra بـ10، 20، 36 دولار — وبعدها السعر المعتاد من الشهر الرابع. الغِ في أي وقت، وكل باقة مدفوعة تشمل شودى Plus مجانًا كمان." },
    { q: "اشتراكي يشمل شودى؟", a: "أيوه. حساب واحد بيشتغل في التطبيقين: أي باقة Ceyo مدفوعة تفتح شودى Plus مجانًا، واشتراك شودى Plus يفتح Ceyo Plus مجانًا لنفس المدة." },
    { q: "Ceyo يقدر يخلّص مشروع كامل لوحده ولا لازم أتابعه خطوة بخطوة؟", a: "بتديله المشروع كامل والروبوتات بتخطط وتقسم الشغل بين المتخصصين وتراجع نتائجها وتكمل، وبعدين بتبعتلك النتيجة في الشات. بتتابع وقت ما تحب بدل ما تراقب كل خطوة، ولو خطوة محتاجة قرارك الروبوت بيسألك." },
    { q: "إيه الفرق بين Ceyo وبين إني أكلم ChatGPT أو Claude؟", a: "الشات بوت بيرد وانت بتكلمه. Ceyo بيديك روبوتات شخصية ليها مساحة شغل سحابية: بتكمل شغلها بعد ما تقفل التطبيق، بتفتح المواقع بنفسها، بتشغّل كود، وبتكرر المهام بمواعيد. بتكلمهم من التطبيق أو تيليجرام، كتابة أو صوت." },
    { q: "إيه اللي بيحصل لما أخلص استخدام اليوم؟", a: "الحد بيتجدد تاني يوم، فتقدر تكمل شغلك بكرة. Plus وPro بيفتحوا بوتات أكتر ووقت تصفح أطول أساسًا، وUltra بس هي اللي بترفع حد الاستخدام اليومي." },
    { q: "الروبوتات بتكمل شغلها وموبايلي مقفول؟", a: "أيوه. الروبوتات شغالة في السحابة، مش على موبايلك، فالمهام والمهام المتكررة بتكمل على مدار الساعة. النتائج بتوصلك في الشات أو تيليجرام، وبتشوفها وقت ما تفتح التطبيق." },
  ],
};

export const LANDING_COPY: Record<LandingLang, LandingCopy> = { en, ar };

/** Language precedence: ?lang= query, then a saved choice, then English.
 *  English is the site default: the device/browser language must never
 *  auto-switch a first visit to Arabic RTL. */
function pickLang(value: string | null | undefined): LandingLang | null {
  if (!value) return null;
  const q = value.trim().toLowerCase();
  const m = q.match(/(?:^|[?&])lang=([a-z]{2})/) || q.match(/^([a-z]{2})$/);
  const code = m?.[1];
  return code === "ar" ? "ar" : code === "en" ? "en" : null;
}

export function detectLandingLang(saved: string | null, query: string | null, device: string | undefined): LandingLang {
  void device; // kept for call-site compatibility; never auto-switches language
  return pickLang(query) ?? pickLang(saved) ?? "en";
}
